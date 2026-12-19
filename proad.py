"""Command line, run coordinator, and local web server for Proad."""
import argparse
import datetime as dt
import hashlib
import json
import math
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parent
CAD_PYTHON = os.environ.get("PROAD_CAD_PYTHON", "/usr/bin/python3")
KICAD = os.environ.get("PROAD_KICAD_CLI", "kicad-cli")
LIB = Path(os.environ.get("PROAD_KICAD_LIBRARY", "/usr/share/kicad"))
EXAMPLE = "Design a two-layer, 3.3 V I²C temperature sensor board no larger than 30 × 25 mm. Put a four-pin connector on the right edge and add two mounting holes."
SECOND = "Design a two-layer, 3.3 V I²C temperature sensor board no larger than 29 × 24 mm. Put a four-pin connector on the left edge and add two mounting holes on the opposite diagonal."
EEPROM = EXAMPLE.replace("temperature sensor", "EEPROM")
EXAMPLES = {"right": EXAMPLE, "left": SECOND, "eeprom": EEPROM}
REQUIRED_NETS = {
    "/+3V3": {"C1:1","J1:1","R1:1","R2:1","U1:8"},
    "/GND": {"C1:2","J1:2","U1:4","U1:5","U1:6","U1:7"},
    "/SDA": {"J1:3","R1:2","U1:1"},
    "/SCL": {"J1:4","R2:2","U1:2"},
    "unconnected-(U1-T_{OUT}-Pad3)": {"U1:3"},
}

EEPROM_NETS = {
    "/+3V3": REQUIRED_NETS["/+3V3"],
    "/GND": {"C1:2","J1:2","U1:1","U1:2","U1:3","U1:4","U1:7"},
    "/SDA": {"J1:3","R1:2","U1:5"},
    "/SCL": {"J1:4","R2:2","U1:6"},
}


class Failed(Exception):
    pass


class Cancelled(Exception):
    pass


class LayoutRejected(Failed):
    def __init__(self, violations):
        super().__init__(f"KiCad DRC found {len(violations)} violation(s).")
        self.violations = violations


def preview_command(output):
    return [KICAD,"pcb","export","svg","--page-size-mode","2","--mode-single",
            "--layers","F.Cu,B.Cu,F.Silkscreen,Edge.Cuts","-o",output,"proad.kicad_pcb"]


def brief_spec(brief):
    if not isinstance(brief, str) or not 1 <= len(brief) <= 1500:
        raise Failed("Enter a board brief between 1 and 1,500 characters.")
    normalized = re.sub(r"\s+", " ", brief.lower().replace("²","2").replace("×","x").replace("‑","-")).strip()
    patterns = (
        r"\b(?:please )?(?:design|build|create|make) (?:me )?(?:a |an )?",
        r"\b(?:two|2)[ -]layers?\b",
        r"3\.3\s*(?:v|volts?)\b",
        r"(?:i2c (?:temperature sensor|eeprom) (?:board|pcb)|(?:board|pcb) for (?:an? )?i2c (?:temperature sensor|eeprom))",
        r"(?:no larger than|at most|measuring|sized|up to|limit (?:the )?(?:board|outline) to) ",
        r"(\d+(?:\.\d+)?)(?:\s*mm)?\s*(?:x|by)\s*(\d+(?:\.\d+)?)\s*mm\b",
        r"(?:put|place|use|add|with|a|the|on|and|of)\b",
        r"(?:four|4)[ -]pin (?:i2c )?(?:connector|header)",
        r"\b(left|right) edge\b",
        r"(?:two|2) mounting holes",
        r"(?:opposite diagonal|standard diagonal)",
    )
    found = [list(re.finditer(pattern,normalized)) for pattern in patterns]
    for index, description in ((1,"two copper layers"),(2,"3.3 V"),(3,"an I²C temperature sensor or EEPROM"),
                               (5,"one board size in mm"),(7,"one four-pin connector"),(8,"one connector edge"),
                               (9,"two mounting holes")):
        if len(found[index]) != 1:
            raise Failed(f"Include exactly one instruction for {description}.")
    if len(found[10]) > 1:
        raise Failed("Choose one mounting-hole pattern.")
    consumed = list(normalized)
    for matches in found:
        for match in matches:
            consumed[match.start():match.end()] = " " * (match.end()-match.start())
    if re.sub(r"[\s,.!?;:()-]","", "".join(consumed)):
        raise Failed("The brief contains an unsupported instruction. Use the example as a starting point.")
    width,height = map(float,found[5][0].groups())
    if not 28 <= width <= 30 or not 23 <= height <= 25:
        raise Failed(f"The requested {width:g} × {height:g} mm outline is outside the supported "
                     "range of 28–30 mm wide and 23–25 mm tall.")
    return {"width":width,"height":height,"edge":found[8][0][1],
            "circuit":"eeprom" if "eeprom" in found[3][0][0] else "temperature",
            "holes":"opposite" if found[10] and found[10][0][0]=="opposite diagonal" else "diagonal"}


def repair_options(violations, spec):
    """Derive bounded resistor moves from KiCad footprint references and coordinates."""
    for violation in violations:
        if violation.get("type") not in {"courtyards_overlap", "clearance", "hole_clearance"}:
            continue
        footprints = {}
        items = violation.get("items")
        for item in items if isinstance(items,list) else ():
            if not isinstance(item, dict):
                continue
            description = item.get("description")
            match = re.fullmatch(r"Footprint (R[12]|H[12]|U1|J1|C1)", description) if isinstance(description,str) else None
            position = item.get("pos")
            if not match or not isinstance(position, dict):
                continue
            x, y = position.get("x"), position.get("y")
            if all(type(value) in (float, int) and math.isfinite(value) for value in (x, y)):
                footprints[match[1]] = (x, y)
        if len(footprints) != 2:
            continue
        for ref, (x, y) in sorted(footprints.items()):
            if ref not in {"R1", "R2"}:
                continue
            obstacle, (ox, oy) = next((key, point) for key, point in footprints.items() if key != ref)
            # Move along the axis away from the obstruction. Prefer the shortest
            # horizontal move first because the resistor is a horizontal footprint.
            options = []
            for distance in (1.524, 2.54, 3.048):
                nx = round(x + (distance if x >= ox else -distance), 6)
                if 2 <= nx <= spec["width"] - 9.62 and 2 <= y <= spec["height"] - 2:
                    options.append({"ref":ref, "obstacle":obstacle, "from_mm":[x,y],
                                    "to_mm":[nx,y], "violation":violation["type"]})
            if options:
                return options
    return []


def model_repair(spec, options, model, timeout):
    request = {
        "model":model, "stream":False, "format":"json", "options":{"temperature":0, "num_predict":120},
        "prompt":(
            'Choose one of the bounded PCB component moves derived from the failed KiCad layout check. '
            'Prefer a small movement that clears the named obstruction while preserving board requirements. '
            'Return only a JSON object with an integer "choice" using the zero-based index. '
            'Requirements: ' + json.dumps(spec) + ' Candidate moves: ' + json.dumps(options)
        ),
    }
    # This endpoint is intentionally local and never supplied by the board brief.
    req = urllib.request.Request("http://127.0.0.1:11434/api/generate",
                                 data=json.dumps(request).encode(),headers={"Content-Type":"application/json"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    with opener.open(req,timeout=timeout) as response:
        payload = json.loads(response.read(65536))
    result = json.loads(payload["response"])["choice"]
    if type(result) is not int or not 0 <= result < len(options):
        raise ValueError("Model returned an invalid repair choice")
    return result


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def run_config(directory):
    if not Path(CAD_PYTHON).is_file() or shutil.which(KICAD) is None:
        raise Failed("Install KiCad 9 and its system Python bindings. See README.md.")
    template = LIB/"template"
    config = directory/"config"/"kicad"/"9.0"
    config.mkdir(parents=True,exist_ok=True)
    for filename in ("sym-lib-table","fp-lib-table"):
        source = template/filename
        if not source.is_file():
            raise Failed(f"Missing KiCad library table: {source}")
        shutil.copyfile(source,config/filename)
    return {**os.environ,"XDG_CONFIG_HOME":str(config.parent.parent),
            "KICAD9_SYMBOL_DIR":str(LIB/"symbols"),"KICAD9_FOOTPRINT_DIR":str(LIB/"footprints")}


def topology(path, circuit="temperature"):
    root = ET.parse(path).getroot()
    actual = {}
    for net in root.findall("./nets/net"):
        actual[net.attrib["name"]] = {f"{node.attrib['ref']}:{node.attrib['pin']}" for node in net}
    expected_nets, expected_value = {
        "temperature": (REQUIRED_NETS, "DS1621"),
        "eeprom": (EEPROM_NETS, "24LC256"),
    }[circuit]
    if actual != expected_nets or root.findtext("./components/comp[@ref='U1']/value") != expected_value:
        raise Failed(f"Schematic connectivity or device does not match the {expected_value} circuit.")
    return root.findall("./components/comp")


def check_report(path, report_type):
    data = json.loads(path.read_text())
    try:
        if report_type == "erc":
            rows = [sheet["violations"] for sheet in data["sheets"]]
            if not rows:
                raise ValueError("No sheets")
        else:
            rows = [data[key] for key in ("violations","unconnected_items","schematic_parity")]
        if any(not isinstance(row,list) or any(not isinstance(item,dict) for item in row) for row in rows):
            raise ValueError("Incorrect row types")
        return [item for row in rows for item in row]
    except (TypeError,KeyError,ValueError) as exc:
        raise Failed(f"{report_type.upper()} report is incomplete.") from exc


def stop_process(process):
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(process.pid,sig)
        except ProcessLookupError:
            return
        try:
            process.wait(timeout=0.75)
            if sig == signal.SIGTERM:
                continue
        except subprocess.TimeoutExpired:
            continue
    process.poll()


MODEL_EXPORT_TIMEOUT = 30
DEFAULT_RUN_TIMEOUT = 85 + MODEL_EXPORT_TIMEOUT


class Run:
    def __init__(self, directory, brief, model=None, timeout=DEFAULT_RUN_TIMEOUT, connector_lock=None):
        self.directory = directory.resolve()
        self.directory.mkdir(parents=True,exist_ok=False)
        self.brief, self.model, self.timeout = brief, model, timeout
        self.connector_lock = connector_lock
        self.id = self.directory.name
        self.events, self.status, self.stage = [], "queued", "Design"
        self.cancelled, self.lock = threading.Event(), threading.RLock()
        self.started, self.finished = None, None
        self.drawing_attempt = 0
        self.report = None
        self.audit = self.directory/"audit.jsonl"

    def event(self, message, **details):
        with self.lock:
            entry = {"sequence":len(self.events)+1,
                     "time":dt.datetime.now(dt.timezone.utc).isoformat(),
                     "stage":self.stage,"message":message,**details}
            with self.audit.open("a",encoding="utf-8") as stream:
                stream.write(json.dumps(entry)+"\n")
            self.events.append(entry)
        return entry

    def stop(self):
        with self.lock:
            if self.status in ("queued","running"):
                self.cancelled.set()
                self.event("Stop requested")
                return True
            return False

    def snapshot(self):
        with self.lock:
            elapsed = (self.finished or time.monotonic()) - self.started if self.started else 0
            drawing = self.drawing(self.drawing_attempt)
            return {"drawing":drawing,"drawing_attempt":self.drawing_attempt,"id":self.id,"status":self.status,"stage":self.stage,
                    "elapsed":round(elapsed,1),"events":self.events.copy(),"report":self.report}

    def drawing(self, attempt):
        source = self.directory/f"attempt-{attempt}"/"drawing.jsonl"
        if not source.is_file():
            return []
        with source.open(encoding="utf-8") as stream:
            return [json.loads(line) for line in stream if line.endswith("\n")]

    def guard(self):
        if self.cancelled.is_set():
            raise Cancelled()
        if time.monotonic() >= self.started + self.timeout:
            raise Failed("Run exceeded its time limit.")

    def command(self, args, room, env, attempt, name, tool_timeout=22):
        self.guard()
        log = room/f"{name}.log"
        event = self.event("Tool started",tool=name,attempt=attempt,command=args)
        deadline = min(self.started+self.timeout,time.monotonic()+tool_timeout)
        with log.open("w") as output:
            process = subprocess.Popen(args,cwd=room,env=env,stdout=output,stderr=subprocess.STDOUT,
                                       start_new_session=True)
            try:
                while process.poll() is None:
                    self.guard()
                    if time.monotonic() >= deadline:
                        raise Failed(f"{name} timed out.")
                    self.cancelled.wait(0.045)
            except BaseException:
                stop_process(process)
                self.event("Tool terminated",tool=name,attempt=attempt,start_sequence=event["sequence"])
                raise
        tail = log.read_text(errors="replace")[-1000:].strip()
        self.event("Tool finished",tool=name,attempt=attempt,exit_code=process.returncode,
                   output=tail,start_sequence=event["sequence"])
        return process.returncode

    def require(self, args, room, env, attempt, name):
        if self.command(args,room,env,attempt,name) != 0:
            raise Failed(f"{name} returned an error. See the run trace.")

    def choose_model_repair(self, spec, options, room, env, attempt):
        self.guard()
        request = room/"model-request.json"
        timeout = max(0.01, min(8, self.started + self.timeout - time.monotonic()))
        request.write_text(json.dumps({
            "spec": spec, "options": options, "model": self.model, "timeout": timeout,
        }))
        code = self.command(
            [sys.executable, str(ROOT/"proad.py"), "_model-repair", str(request)],
            room, env, attempt, "model-repair",
        )
        if code:
            raise ValueError("Local model did not return a repair choice")
        choice = json.loads((room/"model-repair.log").read_text())
        if type(choice) is not int or not 0 <= choice < len(options):
            raise ValueError("Model returned an invalid repair choice")
        return choice

    def execute(self):
        self.started = time.monotonic()
        self.status = "running"
        try:
            self.event("Run started")
            self.guard()
            spec = brief_spec(self.brief)
            if self.connector_lock is not None:
                spec["connector_lock"] = self.connector_lock
            self.event("Board requirements validated",requirements=spec)
            env = run_config(self.directory)
            profile, *fallbacks = [0,1,2] if spec["edge"] == "right" else [2,1,0]
            moves, repairs = {}, []
            tried_repair = False
            for attempt in range(1, 5):
                self.stage = "Design"
                room = self.directory/f"attempt-{attempt}"
                room.mkdir()
                with self.lock:
                    self.drawing_attempt = attempt
                (room/"brief.json").write_text(json.dumps(spec))
                (room/"placement-overrides.json").write_text(json.dumps(moves))
                self.event("Generating schematic and component placement",attempt=attempt,profile=profile)
                try:
                    report = self.attempt(room,env,attempt,profile,spec)
                    if repairs:
                        report["repairs"] = repairs
                        latest = repairs[-1]["after_attempt"] - 1
                        previous = self.directory/f"attempt-{latest}"
                        shutil.copyfile(previous/"drc.json",room/"release"/"repair-source-drc.json")
                        if (previous/"before.svg").is_file():
                            shutil.copyfile(previous/"before.svg",room/"release"/"before.svg")
                            report["before_preview"] = True
                        measured = report["component_positions_mm"][repairs[-1]["ref"]]
                        if any(abs(a-b)>0.01 for a,b in zip(measured,repairs[-1]["to_mm"])):
                            raise Failed("The saved component position does not match the planned repair.")
                    report["requirements"] = spec
                    (room/"release"/"verification.json").write_text(json.dumps(report,indent=2))
                    with self.lock:
                        self.guard()
                        (room/"release").rename(self.directory/"release")
                        self.report = report
                        self.event("Verified design package ready",attempt=attempt)
                        self.status = "passed"
                    break
                except (Failed,OSError,ValueError,ET.ParseError) as exc:
                    self.event("Attempt rejected",attempt=attempt,reason=str(exc))
                    options = (repair_options(exc.violations,spec)
                               if isinstance(exc,LayoutRejected) and not tried_repair else [])
                    if options:
                        tried_repair = True
                        choice, planner = 0, "rules"
                        if self.model:
                            self.guard()
                            try:
                                choice = self.choose_model_repair(spec, options, room, env, attempt)
                                planner = "local-model"
                            except (Failed, OSError, ValueError, TypeError, KeyError) as model_error:
                                self.event("Local model unavailable; using the rule-based repair",
                                           reason=type(model_error).__name__)
                        self.guard()
                        selected = options[choice]
                        move = {
                            **selected,
                            "planner": planner,
                            "after_attempt": attempt + 1,
                            "violations_before": len(exc.violations),
                        }
                        moves[move["ref"]] = move["to_mm"]
                        repairs.append(move)
                        self.event("Repair selected from KiCad finding",attempt=attempt+1,repair=move)
                        if self.command(preview_command("before.svg"),room,env,attempt,"repair-preview") != 0:
                            (room/"before.svg").unlink(missing_ok=True)
                    elif isinstance(exc,LayoutRejected) or (isinstance(exc,Failed) and self.stage == "Route"):
                        if not fallbacks:
                            raise Failed(f"No layout passed after {attempt} attempts. {exc} "
                                         "Try a different supported outline or connector edge.") from exc
                        profile = fallbacks.pop(0)
                        moves, repairs = {}, []
                        self.event("Trying alternate layout",attempt=attempt+1,profile=profile,reason=str(exc))
                    else:
                        raise Failed(f"Run stopped at {self.stage.lower()}. {exc}") from exc
                finally:
                    shutil.rmtree(room/"release",ignore_errors=True)
        except Cancelled:
            with self.lock:
                self.event("Run cancelled")
                self.status = "cancelled"
        except (Failed, OSError, ValueError) as exc:
            with self.lock:
                self.event(str(exc))
                self.status = "failed"
        except Exception:
            self.status = "failed"
            self.event("Unexpected runner error")
            raise
        finally:
            self.finished = time.monotonic()

    def attempt(self, room, env, attempt, profile, spec):
        def cad(stage):
            return [CAD_PYTHON,str(ROOT/"cad.py"),stage,str(room),"--attempt",str(profile)]

        self.require(cad("design"),room,env,attempt,"generate")
        self.require([KICAD,"sch","export","svg","--exclude-drawing-sheet","--no-background-color",
                      "-o",str(room),"proad.kicad_sch"],room,env,attempt,"schematic-preview")
        self.stage = "Route"
        self.require(cad("route"),room,env,attempt,"route")
        self.stage = "Verify"
        settings = ["--format","json","--severity-all","--exit-code-violations"]
        results = {}
        for kind, args, source in (
            ("erc",["sch","erc"],"proad.kicad_sch"),
            ("drc",["pcb","drc","--schematic-parity"],"proad.kicad_pcb"),
        ):
            code = self.command([KICAD,*args,*settings,"-o",f"{kind}.json",source],
                                room,env,attempt,kind)
            if code not in (0,5):
                raise Failed(f"KiCad {kind.upper()} failed to run (exit {code}).")
            violations = check_report(room/f"{kind}.json",kind)
            self.event(f"{kind.upper()} report read",attempt=attempt,violations=len(violations),
                       issues=[item.get("description","") for item in violations[:12]],
                       findings=[{
                           "description": item.get("description", ""),
                           "positions": [[pos["x"], pos["y"]] for subject in item.get("items", [])
                                         if isinstance(subject, dict) and isinstance(pos := subject.get("pos"), dict)
                                         and all(type(pos.get(axis)) in (int, float) and math.isfinite(pos[axis])
                                                 for axis in ("x", "y"))],
                       } for item in violations[:12] if isinstance(item.get("items", []), list)],
                       view="schematic" if kind == "erc" else "pcb")
            if kind == "drc" and violations:
                raise LayoutRejected(violations)
            if code or violations:
                raise Failed(f"KiCad {kind.upper()} found {len(violations)} violation(s).")
            results[kind] = {"violations":len(violations),"passed":True}
        self.require(cad("verify"),room,env,attempt,"geometry")
        geometry = json.loads((room/"geometry.json").read_text())
        self.require([KICAD,"sch","export","netlist","--format","kicadxml","-o","net.xml","proad.kicad_sch"],
                     room,env,attempt,"netlist")
        components = topology(room/"net.xml", spec["circuit"])
        self.event("Board dimensions, layout requirements and circuit pin connections verified",attempt=attempt)
        results.update(geometry)
        results["attempt"] = attempt
        results["schematic_topology"] = True
        results["board_sha256"] = hashlib.sha256((room/"proad.kicad_pcb").read_bytes()).hexdigest()
        release = room/"release"
        release.mkdir()
        for key in ("proad.kicad_sch","proad.kicad_pcb","proad.kicad_pro","erc.json","drc.json","brief.json","net.xml","proad.svg"):
            shutil.copyfile(room/key,release/key)
        commands = (
            ("bom",["sch","export","bom","-o","release/bom.csv","proad.kicad_sch"]),
            ("gerbers",["pcb","export","gerbers","--no-protel-ext","--layers","F.Cu,B.Cu,F.Mask,B.Mask,F.Silkscreen,Edge.Cuts",
                        "-o","release/fabrication/","proad.kicad_pcb"]),
            ("drill",["pcb","export","drill","-o","release/fabrication/","proad.kicad_pcb"]),
        )
        for name,args in commands:
            self.require([KICAD,*args],room,env,attempt,name)
        self.require(preview_command("release/board.svg"),room,env,attempt,"preview")
        if not all((release/f).is_file() and (release/f).stat().st_size > 0 for f in ("bom.csv","board.svg")):
            raise Failed("Expected board preview or bill of materials is missing.")
        fabrication = list((release/"fabrication").glob("*"))
        if sum(item.suffix == ".gbr" and item.stat().st_size > 0 for item in fabrication) < 6 or not any(
                item.suffix == ".drl" and item.stat().st_size > 0 for item in fabrication):
            raise Failed("Fabrication package is incomplete.")
        model_path = release / "board.glb"
        results["preview_3d"] = False
        model_error = ""
        try:
            code = self.command(
                [KICAD, "pcb", "export", "glb", "-D", f"KICAD9_3DMODEL_DIR={ROOT / 'models'}",
                 "--include-tracks", "--include-pads", "--include-silkscreen", "--include-soldermask",
                 "-o", "release/board.glb", "proad.kicad_pcb"],
                room, env, attempt, "model-3d", tool_timeout=MODEL_EXPORT_TIMEOUT,
            )
            model_log = (room / "model-3d.log").read_text(errors="replace")
            results["preview_3d"] = (
                code == 0 and model_path.is_file() and model_path.stat().st_size > 20
                and "Could not add 3D model" not in model_log
            )
        except (Failed, OSError) as error:
            self.guard()
            model_error = str(error)
        if not results["preview_3d"]:
            model_path.unlink(missing_ok=True)
            self.event("3D preview unavailable; verified design files are ready", attempt=attempt,
                       reason=model_error or "KiCad could not export the complete assembled board.")
        results["parts"] = {
            part.attrib["ref"]: {
                "value": part.findtext("value", ""),
                "footprint": part.findtext("footprint", ""),
            }
            for part in components if part.findtext("footprint")
        }
        (release/"verification.json").write_text(json.dumps(results,indent=2))
        return results


def serve(port, output, model, public_url=None):
    runs = {}
    lock = threading.Lock()
    origin = public_url or f"http://127.0.0.1:{port}"
    host = urlsplit(origin).netloc
    bind = "0.0.0.0" if public_url else "127.0.0.1"
    if public_url and not re.fullmatch(r"https://[a-zA-Z0-9-]+\.onrender\.com", public_url):
        raise SystemExit("Hosted mode requires the Render HTTPS URL.")
    if public_url:
        output.mkdir(parents=True, exist_ok=True)
    last_start = float("-inf")

    class Handler(BaseHTTPRequestHandler):
        timeout = 10

        def reply(self, code, data, mime="application/json", filename=None, headers=None):
            if isinstance(data,dict):
                data = json.dumps(data).encode()
            self.send_response(code)
            self.send_header("Content-Type",mime)
            self.send_header("Content-Length",str(len(data)))
            self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Security-Policy","default-src 'self'; object-src 'none'; frame-ancestors 'none'")
            if filename:
                self.send_header("Content-Disposition",f'attachment; filename="{filename}"')
            for key, value in (headers or {}).items():
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(data)

        def demo_video(self):
            data = (ROOT/"web"/"proad-demo.mp4").read_bytes()
            size = len(data)
            headers = {"Accept-Ranges":"bytes"}
            requested = self.headers.get("Range")
            if not requested:
                return self.reply(200,data,"video/mp4",headers=headers)
            match = re.fullmatch(r"bytes=([0-9]{0,12})-([0-9]{0,12})",requested)
            if match and any(match.groups()):
                first, last = match.groups()
                start = int(first) if first else max(0,size-int(last))
                end = min(size-1,int(last)) if first and last else size-1
                if 0 <= start <= end < size:
                    headers["Content-Range"] = f"bytes {start}-{end}/{size}"
                    return self.reply(206,data[start:end+1],"video/mp4",headers=headers)
            headers["Content-Range"] = f"bytes */{size}"
            return self.reply(416,b"","video/mp4",headers=headers)

        def do_GET(self):
            if self.path == "/health":
                return self.reply(200,{"status":"ok"})
            if self.path == "/proad-demo.mp4":
                return self.demo_video()
            if self.path == "/proad-sample.zip":
                return self.reply(200,(ROOT/"web"/"proad-sample.zip").read_bytes(),"application/zip","proad-sample.zip")
            path = urlsplit(self.path).path
            marketing = {"/":"index.html","/product":"product.html",
                         "/examples":"examples.html","/docs":"guide.html"}
            if path in marketing:
                web = ROOT/"web"
                content = (web/marketing[path]).read_text(encoding="utf-8")
                for name in ("header","footer"):
                    partial = (web/f"site-{name}.html").read_text(encoding="utf-8")
                    content = content.replace(f"<!-- site-{name} -->",partial)
                if path == "/":
                    reel = (web/"product-reel.html").read_text(encoding="utf-8")
                    content = content.replace("<!-- product-reel -->",reel)
                return self.reply(200,content.encode("utf-8"),"text/html; charset=utf-8")
            pages = {"/workspace":("workspace.html","text/html; charset=utf-8"),
                     "/landing.js":("landing.js","text/javascript"),
                     "/site.js":("site.js","text/javascript"),
                     "/landing.css":("landing.css","text/css"),
                     "/manrope-latin.woff2":("manrope-latin.woff2","font/woff2"),
                     "/style.css":("style.css","text/css"),"/app.js":("app.js","text/javascript"),
                     "/board-viewer.js":("board-viewer.js","text/javascript"),
                     "/board-viewer.css":("board-viewer.css","text/css"),
                     "/example-sensor.glb":("example-sensor.glb","model/gltf-binary"),
                     "/sample-verification.json":("sample-verification.json","application/json"),
                     "/example-board.svg":("example-board.svg","image/svg+xml"),
                     "/example-schematic.svg":("example-schematic.svg","image/svg+xml"),
                     "/example-routing.svg":("example-routing.svg","image/svg+xml"),
                     "/hero-landscape.webp":("hero-landscape.webp","image/webp"),
                     "/workspace-hero.webp":("workspace-hero.webp","image/webp"),
                     "/workspace-hero-mobile.webp":("workspace-hero-mobile.webp","image/webp"),
                     "/example-eeprom.svg":("example-eeprom.svg","image/svg+xml"),
                     "/example-before.svg":("example-before.svg","image/svg+xml"),
                     "/demo-poster.jpg":("demo-poster.jpg","image/jpeg")}
            for name in ("three.module.min.js", "OrbitControls.js", "GLTFLoader.js", "BufferGeometryUtils.js"):
                pages["/vendor/" + name] = ("vendor/" + name, "text/javascript")
            if path in pages:
                filename, mime = pages[path]
                return self.reply(200,(ROOT/"web"/filename).read_bytes(),mime)
            attempt = re.fullmatch(r"/api/runs/([0-9a-f]{32})/attempts/([1-4])(?:/(schematic))?", self.path)
            if attempt:
                run = runs.get(attempt[1])
                if run and int(attempt[2]) <= run.drawing_attempt:
                    number = int(attempt[2])
                    if not attempt[3]:
                        return self.reply(200, {"drawing": run.drawing(number)})
                    schematic = run.directory/f"attempt-{number}"/"proad.svg"
                    if schematic.is_file():
                        return self.reply(200, schematic.read_bytes(), "image/svg+xml")
                return self.reply(404, {"error": "Design attempt unavailable."})
            match = re.fullmatch(r"/api/runs/([0-9a-f]{32})(?:/(board|before|download|trace|report|model|bom|schematic|schematic-preview|fabrication))?",self.path)
            if not match or match[1] not in runs:
                return self.reply(404,{"error":"Run not found."})
            run, resource = runs[match[1]], match[2]
            if not resource:
                return self.reply(200,run.snapshot())
            if resource == "trace" and run.audit.is_file():
                with run.lock:
                    return self.reply(200,run.audit.read_bytes(),"application/x-ndjson","proad-audit.jsonl")
            if run.status != "passed":
                return self.reply(409,{"error":"The verified package is unavailable."})
            directory = run.directory/"release"
            if resource == "report":
                return self.reply(200,(directory/"verification.json").read_bytes(),"application/json")
            if resource == "board":
                return self.reply(200,(directory/"board.svg").read_bytes(),"image/svg+xml")
            if resource == "bom":
                return self.reply(200,(directory/"bom.csv").read_bytes(),"text/csv; charset=utf-8","proad-bom.csv")
            if resource == "schematic-preview":
                return self.reply(200,(directory/"proad.svg").read_bytes(),"image/svg+xml")
            if resource == "schematic":
                return self.reply(200,(directory/"proad.kicad_sch").read_bytes(),"application/octet-stream","proad.kicad_sch")
            if resource == "model":
                if not run.report.get("preview_3d"):
                    return self.reply(404, {"error": "No 3D preview is available."})
                return self.reply(200, (directory / "board.glb").read_bytes(), "model/gltf-binary")
            if resource == "before":
                if not run.report.get("before_preview"):
                    return self.reply(404,{"error":"No repair preview is available."})
                return self.reply(200,(directory/"before.svg").read_bytes(),"image/svg+xml")
            from io import BytesIO
            from zipfile import ZIP_DEFLATED, ZipFile
            package = BytesIO()
            with ZipFile(package,"w",ZIP_DEFLATED) as archive:
                if resource == "fabrication":
                    for path in sorted((directory/"fabrication").iterdir()):
                        if path.is_file():
                            archive.write(path,path.relative_to(directory))
                    for filename in ("bom.csv","verification.json"):
                        archive.write(directory/filename,filename)
                else:
                    for path in sorted(directory.rglob("*")):
                        if path.is_file():
                            archive.write(path,path.relative_to(directory))
                    archive.write(run.audit,"audit.jsonl")
            filename = "proad-fabrication.zip" if resource == "fabrication" else "proad-board.zip"
            return self.reply(200,package.getvalue(),"application/zip",filename)

        def do_POST(self):
            nonlocal last_start
            if self.headers.get("Host") != host or self.headers.get("Origin",origin if not public_url else "") != origin:
                return self.reply(403,{"error":"Use the Proad workspace on its configured address."})
            if match := re.fullmatch(r"/api/runs/([0-9a-f]{32})/stop",self.path):
                run = runs.get(match[1])
                if run and run.stop():
                    return self.reply(202,{"status":"stopping"})
                return self.reply(409,{"error":"This run is not active."})
            if self.path != "/api/runs":
                return self.reply(404,{"error":"Unknown action."})
            try:
                length = int(self.headers.get("Content-Length",0))
                if not 0 < length <= 6000:
                    raise ValueError()
                body = json.loads(self.rfile.read(length))
                brief = body["brief"]
                lock_source = body.get("connector_lock")
                if lock_source is not None and (not isinstance(lock_source,str) or
                                                not re.fullmatch(r"[0-9a-f]{32}",lock_source)):
                    return self.reply(400,{"error":"Choose a verified board for the connector lock."})
                if not isinstance(brief,str) or not 1 <= len(brief) <= 1500:
                    raise ValueError()
            except (KeyError,ValueError,TypeError,TimeoutError):
                return self.reply(400,{"error":"Enter a brief between 1 and 1,500 characters."})
            with lock:
                if any(run.status in ("queued","running") for run in runs.values()):
                    return self.reply(409,{"error":"A run is already active."})
                if public_url and time.monotonic()-last_start < 10:
                    return self.reply(429,{"error":"Wait 10 seconds between starting runs."})
                if public_url and len(runs) >= 40:
                    return self.reply(429,{"error":"This demo instance reached its run limit. Contact the host for more runs."})
                locked_position = None
                if lock_source:
                    source = runs.get(lock_source)
                    if not source or source.status != "passed":
                        return self.reply(409,{"error":"The original verified board is unavailable."})
                    try:
                        target = brief_spec(brief)
                    except Failed as exc:
                        return self.reply(400,{"error":str(exc)})
                    current = source.report["requirements"]
                    x, y = source.report["component_positions_mm"]["J1"]
                    if target["edge"] != current["edge"] or target["circuit"] != current["circuit"]:
                        return self.reply(400,{"error":"Keep the original circuit and connector edge, or unlock J1."})
                    if not (1.8 <= x <= target["width"] - 1.8 and 1.8 <= y <= target["height"] - 9.42):
                        return self.reply(400,{"error":"The locked connector needs more clearance. Increase the board size or unlock J1."})
                    locked_position = (x, y)
                run = Run(output/secrets.token_hex(16),brief,model,connector_lock=locked_position)
                runs[run.id] = run
                last_start = time.monotonic()
                threading.Thread(target=run.execute,daemon=True).start()
            self.reply(202,{"id":run.id})

        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer((bind,port),Handler)
    def terminate(signum, frame):
        raise KeyboardInterrupt

    previous = signal.signal(signal.SIGTERM,terminate)
    print(f"Proad workspace: {origin}",flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        for run in list(runs.values()):
            if run.stop():
                deadline = time.monotonic()+3
                while run.status in ("queued","running") and time.monotonic()<deadline:
                    time.sleep(0.05)
    finally:
        server.server_close()
        signal.signal(signal.SIGTERM,previous)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--model",help="Optional locally installed Ollama model for selecting a bounded layout repair")
    options = cli.add_subparsers(dest="action",required=True)
    run = options.add_parser("run")
    source = run.add_mutually_exclusive_group(required=True)
    source.add_argument("--brief")
    source.add_argument("--example",choices=EXAMPLES)
    run.add_argument("--output",type=Path,required=True)
    ui = options.add_parser("serve")
    ui.add_argument("--port",type=int,default=os.environ.get("PORT",8080))
    ui.add_argument("--output",type=Path,default=ROOT/"runs")
    args = cli.parse_args()
    if args.action == "serve":
        public_url = os.environ.get("RENDER_EXTERNAL_URL")
        if os.environ.get("RENDER") == "true" and not public_url:
            cli.error("Render did not supply RENDER_EXTERNAL_URL.")
        os.environ.pop("PROAD_DEMO_PASSWORD",None)
        serve(args.port,args.output.resolve(),args.model,public_url)
    else:
        brief = args.brief if args.brief is not None else EXAMPLES[args.example]
        job = Run(args.output,brief,args.model)
        previous = signal.signal(signal.SIGINT,lambda *_: job.stop())
        try:
            job.execute()
        finally:
            signal.signal(signal.SIGINT,previous)
        for event in job.events:
            print(f"{event['stage']:6}  {event['message']}" + (f" — {event['reason']}" if "reason" in event else ""))
        print(f"{job.status.upper()}: {job.directory}")
        raise SystemExit({"passed":0,"cancelled":130}.get(job.status,1))


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "_model-repair":
        try:
            print(model_repair(**json.loads(Path(sys.argv[2]).read_text())))
        except (OSError, ValueError, TypeError, KeyError) as exc:
            sys.exit(type(exc).__name__)
    else:
        main()
