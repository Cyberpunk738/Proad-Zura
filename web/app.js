"use strict";
const example = "Design a two-layer, 3.3 V I²C temperature sensor board no larger than 30 × 25 mm. Put a four-pin connector on the right edge and add two mounting holes.";
const circuitLabels = {temperature: "DS1621 temperature sensor", eeprom: "24LC256 EEPROM"};
const eepromExample = example.replace("temperature sensor", "EEPROM");
const get = id => document.getElementById(id);
const form = get("brief-form");
const brief = get("brief");
const statusText = get("status");
const trace = get("trace");
const viewer = get("run-model");

function updateModelAvailability(available, hint) {
  get("show-model").disabled = !available;
  const message = get("model-hint");
  message.textContent = hint;
  message.hidden = !hint;
}

function setBoardView(useModel) {
  get("preview").hidden = useModel;
  viewer.hidden = !useModel;
  get("show-layout").setAttribute("aria-pressed", String(!useModel));
  get("show-model").setAttribute("aria-pressed", String(useModel));
}

get("show-layout").addEventListener("click", () => {
  if (!get("run-result").hidden) setBoardView(false);
});
get("show-model").addEventListener("click", async () => {
  setBoardView(true);
  try {
    await import("/board-viewer.js");
    if (!viewer.hasAttribute("src") && viewer.dataset.url) viewer.setAttribute("src", viewer.dataset.url);
  } catch {
    viewer.textContent = "The 3D viewer could not load. The verified layout and download are still available.";
  }
});
const state = { id: null, timer: null, sequence: 0, active: false };
const coordinates = values => values.map(value => Number(value.toFixed(2))).join(", ");

function repairText(repair, measured) {
  const action = measured ? `${repair.ref} moved` : `Move ${repair.ref}`;
  return `${action} from (${coordinates(repair.from_mm)}) to (${coordinates(measured || repair.to_mm)}) mm to clear ${repair.obstacle}.`;
}

function showError(message) {
  get("error").textContent = message;
  get("error").hidden = !message;
}

async function json(url, options) {
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The request failed.");
  return result;
}

function setControls(active) {
  state.active = active;
  get("start").disabled = active;
  get("revision-controls").disabled = active || !baseline;
  get("stop").hidden = !active;
}

let attemptShown = 0;
let stepsShown = 0;
let drawingTimer;

function clearDrawing() {
  clearTimeout(drawingTimer);
  attemptShown = 0;
  stepsShown = 0;
  get("empty-canvas").hidden = true;
  get("drawing-caption").hidden = false;
  get("drawing").removeAttribute("hidden");
  get("drawing").replaceChildren();
  get("drawing-caption").textContent = "Waiting for board geometry…";
}

function drawElement(tag, attributes) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  get("drawing").append(element);
  return element;
}

function updateDrawing(run) {
  clearTimeout(drawingTimer);
  if (run.status === "passed") return;
  if (attemptShown !== run.drawing_attempt) {
    clearDrawing();
    attemptShown = run.drawing_attempt;
  }
  const steps = run.drawing || [];
  const caption = get("drawing-caption");
  function advance() {
    const step = steps[stepsShown];
    if (!step) return;
    stepsShown++;
    if (step.kind === "outline") {
      get("drawing").setAttribute("viewBox", [-2,-2,step.width+4,step.height+4].join(" "));
      drawElement("rect", {width:step.width,height:step.height,rx:0.25,class:"outline"});
      caption.textContent = "Board outline · " + step.width + " × " + step.height + " mm";
    } else if (step.kind === "part") {
      for (const pad of step.pads) {
        drawElement("ellipse", {cx:pad.at[0],cy:pad.at[1],rx:pad.size[0]/2,ry:pad.size[1]/2,class:"pad"});
      }
      drawElement("text", {x:step.at[0],y:step.at[1]-1.4}).textContent = step.ref;
      caption.textContent = "Placed " + step.ref;
    } else if (step.kind === "trace") {
      const path = drawElement("polyline", {points:step.points.map(pair => pair.join(",")).join(" "),class:step.front ? "front" : "back"});
      get("drawing").querySelector(".outline")?.after(path);
      caption.textContent = "Connected " + step.net + " · " + (step.front ? "front" : "back") + " copper";
    }
    caption.textContent = "Attempt " + attemptShown + " · " + caption.textContent;
    if (stepsShown < steps.length) drawingTimer = setTimeout(advance, 80);
  }
  advance();
}

function render(run) {
  const labels = {
    queued: "Queued", running: `${run.stage} in progress`, passed: "All checks passed",
    failed: "Run failed", cancelled: "Run cancelled"
  };
  statusText.textContent = labels[run.status];
  statusText.dataset.state = run.status;
  get("elapsed").textContent = `${run.elapsed.toFixed(1)} s`;
  document.querySelectorAll(".stages li").forEach(item => {
    const active = item.textContent === run.stage;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
  const atEnd = trace.scrollTop + trace.clientHeight >= trace.scrollHeight - 10;
  for (const event of run.events.slice(state.sequence)) {
    const row = document.createElement("li");
    let detail = event.reason || event.issues?.join(" · ") || "";
    if (event.repair) detail = repairText(event.repair);
    if (event.requirements) {
      const { width, height, edge, holes, circuit } = event.requirements;
      get("circuit-name").hidden = false;
      get("circuit-name").textContent = circuitLabels[circuit] || circuitLabels.temperature;
      detail = `${circuitLabels[circuit] || circuitLabels.temperature} · ${width} × ${height} mm · ${edge} connector · ${holes === "opposite" ? "opposite" : "standard"} mounting diagonal`;
    }
    if (event.tool) detail = [event.tool, event.exit_code !== undefined ? `exit ${event.exit_code}` : "", detail].filter(Boolean).join(" · ");
    row.textContent = `${event.stage} · ${event.message}${detail && ` · ${detail}`}`;
    trace.append(row);
  }
  state.sequence = run.events.length;
  if (atEnd) trace.scrollTop = trace.scrollHeight;
  const path = `/api/runs/${run.id}`;
  get("audit").hidden = !state.sequence;
  get("audit").href = path + "/trace";
  updateDrawing(run);
  if (run.status === "failed") {
    showError(run.events.at(-1)?.message || "The run failed.");
  }
  if (run.status === "passed" && run.report) {
    get("drawing-stage").hidden = true;
    get("run-result").hidden = false;
    setBoardView(false);
    updateModelAvailability(Boolean(run.report.preview_3d),
      run.report.preview_3d ? "" : "No 3D export for this run. Try a new design.");
    viewer.dataset.url = path + "/model";
    viewer.dataset.parts = JSON.stringify(run.report.parts || {});
    get("board").src = path + "/board";
    get("preview").classList.toggle("comparison", !!run.report.before_preview);
    get("before-panel").hidden = !run.report.before_preview;
    if (run.report.before_preview) get("before-board").src = path + "/before";
    get("summary").hidden = false;
    get("summary").textContent = `${run.report.width_mm} × ${run.report.height_mm} mm · Electrical and layout checks passed · ${run.report.attempt} attempt(s)`;
    showEvidence(run.report, path);
    if (parentBoard) compareBoards(parentBoard, {id: run.id, report: run.report});
    useBaseline({id: run.id, report: run.report});
    get("download").hidden = false;
    get("download").href = path + "/download";
  }
  const active = ["queued", "running"].includes(run.status);
  setControls(active);
  if (!active) get("stop").disabled = false;
  return active;
}

async function poll(id) {
  try {
    const run = await json(`/api/runs/${id}`);
    if (id !== state.id) return;
    showError("");
    if (render(run)) state.timer = setTimeout(() => poll(id), 260);
  } catch (error) {
    if (id !== state.id) return;
    setControls(false);
    showError(error.message);
  }
}

get("example").addEventListener("change", event => {
  loadExample(event.target.value);
  event.target.value = "";
  brief.focus();
});
form.addEventListener("submit", event => {
  event.preventDefault();
  startRun(brief.value.trim(), null);
});

async function startRun(text, parent) {
  if (state.active) return;
  setControls(true);
  showError("");
  get("revision-error").textContent = "";
  try {
    const run = await json("/api/runs", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({brief: text})
    });
    clearTimeout(state.timer);
    parentBoard = parent;
    sessionStorage.setItem("proad-parent", parent?.id || "");
    state.id = run.id;
    sessionStorage.setItem("proad-run", run.id);
    state.sequence = 0;
    trace.replaceChildren();
    clearDrawing();
    get("drawing-stage").hidden = false;
    updateModelAvailability(false, "Available after a board passes verification.");
    get("show-layout").setAttribute("aria-pressed", "true");
    get("show-model").setAttribute("aria-pressed", "false");
    delete viewer.dataset.url;
    viewer.removeAttribute("src");
    for (const id of ["audit", "preview", "comparison", "run-result", "run-model"]) get(id).hidden = true;
    if (parent) {
      brief.value = text;
      get("workspace").scrollIntoView();
    }
    poll(run.id);
  } catch (error) {
    setControls(false);
    showError(error.message);
    if (parent) get("revision-error").textContent = error.message;
  }
}
get("stop").addEventListener("click", async () => {
  if (!state.id || !state.active) return;
  get("stop").disabled = true;
  try {
    await json(`/api/runs/${state.id}/stop`, {method: "POST"});
  } catch (error) {
    showError(error.message);
    get("stop").disabled = false;
  }
});
function loadExample(name) {
  const circuit = name === "eeprom" ? "eeprom" : "temperature";
  brief.value = circuit === "eeprom" ? eepromExample : example;
}
loadExample(new URLSearchParams(window.location.search).get("example"));
let baseline = null;
let parentBoard = null;
const imageFor = id => "/api/runs/" + id + "/board";
const sizeOf = report => coordinates([report.width_mm, report.height_mm]).replace(", ", " × ") + " mm";
const edgeOf = report => report.connector_x_mm < report.width_mm / 2 ? "left" : "right";
const holesOf = report => report.hole_centers_mm.map(pair => "(" + coordinates(pair) + ")").join(" / ") + " mm";

function useBaseline(board) {
  baseline = board;
  sessionStorage.setItem("proad-baseline", board.id);
  const spec = board.report.requirements;
  get("revision").hidden = false;
  get("revision-source").textContent = "Last verified design" +
    " · " + sizeOf(board.report) + " · connector on the " + edgeOf(board.report) +
    ". Choose a new size or connector edge. The mounting pattern carries forward.";
  get("revision-edge").value = spec.edge === "right" ? "left" : "right";
  get("revision-width").value = spec.width;
  get("revision-height").value = spec.height;
  get("revision-controls").disabled = state.active;
}

get("revision-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!baseline || state.active) return;
  const spec = baseline.report.requirements;
  const width = get("revision-width").valueAsNumber;
  const height = get("revision-height").valueAsNumber;
  const edge = get("revision-edge").value;
  if (width === spec.width && height === spec.height && edge === spec.edge) {
    get("revision-error").textContent = "Choose a different size or connector edge to make a revision.";
    return;
  }
  const diagonal = spec.holes === "opposite" ? "opposite" : "standard";
  const circuit = spec.circuit === "eeprom" ? "EEPROM" : "temperature sensor";
  const text = `Design a two-layer, 3.3 V I2C ${circuit} board measuring ` + width + " x " + height +
    " mm. Put a four-pin connector on the " + edge + " edge and add two mounting holes on the " + diagonal + " diagonal.";
  startRun(text, baseline);
});

function table(title, headings, rows) {
  const element = document.createElement("table");
  element.className = "measurements";
  element.createCaption().textContent = title;
  const head = element.createTHead().insertRow();
  for (const label of headings) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    head.append(th);
  }
  const body = element.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
  return element;
}

function showEvidence(report, path) {
  const spec = report.requirements;
  const holePattern = report.hole_centers_mm[0][1] < report.hole_centers_mm[1][1] ? "standard" : "opposite";
  const circuit = circuitLabels[spec.circuit] || circuitLabels.temperature;
  const rows = [
    ["Circuit", circuit, circuit],
    ["Board size", spec.width + " × " + spec.height + " mm", sizeOf(report)],
    ["Connector", spec.edge + " edge", edgeOf(report) + " edge, x = " + report.connector_x_mm + " mm"],
    ["Mounting holes", (spec.holes === "opposite" ? "opposite" : "standard") + " diagonal", holePattern + " diagonal · " + holesOf(report)],
    ["Electrical issues", "0", report.erc.violations],
    ["Layout issues", "0", report.drc.violations]
  ];
  get("evidence").replaceChildren(table("Design checks", ["Feature","Requested","Measured"], rows));
  get("evidence").hidden = false;
  get("report-link").href = path + "/report";
  get("report-link").hidden = false;
  const repair = report.repairs?.at(-1);
  get("repair-summary").hidden = !repair;
  if (repair) {
    const planner = repair.planner === "local-model" ? "Local model" : "Built-in rule";
    const measured = report.component_positions_mm[repair.ref];
    const distance = Math.hypot(measured[0] - repair.from_mm[0], measured[1] - repair.from_mm[1]);
    const before = repair.violations_before;
    const after = report.drc.violations;
    const checks = Number.isInteger(before)
      ? `KiCad layout violations went from ${before} to ${after}.`
      : "KiCad passed the corrected layout.";
    get("repair-summary").textContent =
      `${planner} selected a ${distance.toFixed(2)} mm move for ${repair.violation.replaceAll("_", " ")}. ` +
      repairText(repair, measured) + " " + checks;
  }
}

function compareBoards(previous, current) {
  const pictures = document.createElement("div");
  pictures.className = "landing-boards";
  for (const [board, label] of [[previous,"Previous board"],[current,"Revised board"]]) {
    const figure = document.createElement("figure");
    const caption = document.createElement("figcaption");
    caption.textContent = label;
    const frame = document.createElement("div");
    frame.className = "landing-board-image";
    const img = document.createElement("img");
    img.src = imageFor(board.id);
    img.alt = label + ", connector on the " + edgeOf(board.report);
    frame.append(img);
    figure.append(caption, frame);
    pictures.append(figure);
  }
  const rows = [["Connector edge",edgeOf],["Board size",sizeOf],["Hole centers",holesOf]].map(([name,measure]) => {
    const before = measure(previous.report);
    const after = measure(current.report);
    return [name,before,after,before === after ? "Unchanged" : "Changed"];
  });
  const downloads = document.createElement("div");
  downloads.className = "controls";
  for (const [label, resource] of [["Download revised board", "download"], ["Open verification report", "report"]]) {
    const link = document.createElement("a");
    link.className = resource === "download" ? "button primary" : "button quiet";
    link.textContent = label;
    link.href = "/api/runs/" + current.id + "/" + resource;
    downloads.append(link);
  }
  get("comparison").replaceChildren(pictures, table("Measured changes",["Feature","Previous","Revised","Result"],rows), downloads);
  get("comparison").hidden = false;
  get("comparison").focus();
}

async function restoreWorkspace() {
  setControls(true);
  get("stop").hidden = true;
  const last = sessionStorage.getItem("proad-run");
  const source = sessionStorage.getItem("proad-baseline");
  const parent = sessionStorage.getItem("proad-parent");
  async function loadBoard(id) {
    if (!/^[a-f0-9]{32}$/.test(id)) throw new Error("Unknown board.");
    return {id, report:await json("/api/runs/" + id + "/report")};
  }
  try {
    const previous = source && await loadBoard(source).catch(() => null);
    if (previous) useBaseline(previous);
    if (parent) parentBoard = await loadBoard(parent).catch(() => null);
    if (last && /^[a-f0-9]{32}$/.test(last)) {
      const run = await json("/api/runs/" + last).catch(() => null);
      if (run) {
        state.id = last;
        trace.replaceChildren();
        if (run.status !== "passed") clearDrawing();
        if (render(run)) state.timer = setTimeout(() => poll(last), 260);
        return;
      }
    }
  } catch (error) {
    get("revision-error").textContent = error.message;
  }
  setControls(false);
}
restoreWorkspace();
