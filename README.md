# Proad

**A browser workspace for PCB design, verification, and manufacturing handoff.**

Configure a board using structured requirements or a plain-English brief. Proad generates the schematic and routes the PCB, then runs KiCad checks. Inspect the schematic, layout, and findings before exporting an editable KiCad project or a fabrication package.

Proad supports two 3.3 V I²C designs today, a **DS1621 temperature sensor** and a **24LC256 EEPROM breakout**. Successful runs also export Gerbers, a drill file, a bill of materials, verification evidence, and a 3D GLB when the preview is available.

[Build your first board](https://proad-demo.onrender.com/workspace) · [Watch the demo](https://proad-demo.onrender.com/#demo) · [Explore the walkthrough](https://proad-demo.onrender.com/#workflow) · [Run locally](#run-it-locally) · [Sensor sample](example-output/) · [EEPROM package](example-output/eeprom.zip)

## Design workspace

1. Choose the circuit, board dimensions, connector edge, and mounting pattern in **Board setup**. Apply the requirements and run the design.
2. Open **Schematic** for the current verified board. Select a reference in **Inspect components** to highlight it in the schematic and PCB.
3. Open a verification finding to inspect the exact attempt where KiCad reported it. For passing runs, review the measured dimensions and any repair.
4. Change the outline in **Revise a verified board** and enable **Keep J1 at its verified position** if the connector must stay fixed. Proad reroutes and checks the revised board before export.
5. Save the brief and verified revision summaries under **Projects**. Download the board package, fabrication ZIP, BOM, or schematic individually.

Project briefs and revision summaries are stored in the current browser. Run artifacts remain downloadable while the server retains the run. The product roadmap tracks broader circuit support, layout editing, simulation, and hosted projects. [View the roadmap](docs/saas-roadmap.md).

![Proad workspace displaying a verified circuit board](docs/workspace-3d.png)

## From an idea to a board

Start with a brief like this:

> Design a two-layer, 3.3 V I²C temperature sensor board no larger than 30 × 25 mm. Put a four-pin connector on the right edge and add two mounting holes.

| Step | What Proad does | What that means |
| --- | --- | --- |
| **Design** | Creates a schematic and places the parts. | Draws which parts connect to each other, then arranges them on the board. |
| **Route** | Routes the copper connections. | Finds paths for the electrical connections between the parts. |
| **Verify** | Runs KiCad checks and checks the requested geometry and circuit connections. | Looks for electrical and layout problems and confirms the board matches the supported brief. |
| **Export** | Publishes the design package after the checks pass. | Gives you editable files, a parts list, a preview, and manufacturing files. |

In the browser workspace, you can follow progress, inspect the preview and check results, stop a run, and download a successful design.

## See a real repair

In the included example, KiCad found that a resistor's reserved placement area overlapped a mounting hole's reserved area. Proad used that report to move the resistor, reconnect the board, and check it again.

| Before repair | After repair |
| --- | --- |
| ![Initial layout, rejected because resistor R1's placement area overlapped mounting hole H1's placement area.](example-output/before.svg) | ![Repaired layout after Proad moved resistor R1 away from mounting hole H1 and rerouted the connections.](example-output/board.svg) |
| First attempt: overlap detected near R1 and H1. | Second attempt: repaired layout passed the checks. |

The [sample verification report](example-output/verification.json) records **zero electrical violations and zero layout violations**, with the outline, two copper layers, connector position, mounting holes, and circuit connections all passing. The [audit trail](example-output/audit.jsonl) records the tool calls and repair.

The samples passed software checks in KiCad and are awaiting fabrication and bench testing.

## What can it design?

Proad supports two validated circuit templates. Both use through-hole parts, a four-pin I²C header, pull-up resistors, and a 100 nF decoupling capacitor.

| Feature | Supported options |
| --- | --- |
| Circuit | DS1621 temperature sensor or 24LC256 EEPROM |
| Power | 3.3 V |
| Connection | Four-pin I²C header |
| Connector position | Left or right edge |
| Board size | 28–30 mm wide and 23–25 mm tall |
| Copper layers | Two |
| Mounting holes | Two 2.7 mm holes, on either diagonal |

Use the example brief as a starting point and change the supported dimensions, connector edge, or mounting-hole diagonal. The brief parser accepts a limited set of wording and rejects unsupported instructions. Other circuits require additional validated part catalogs and circuit-generation logic.

The EEPROM template ties A0–A2 and WP to ground, so it uses address `0x50` and permits writes. See the [DS1621 datasheet](https://www.analog.com/media/en/technical-documentation/data-sheets/DS1621.pdf) and [24LC256 datasheet](https://www.microchip.com/en-us/product/24lc256).

## What do you get?

Download the [verified EEPROM package](example-output/eeprom.zip) or open the [temperature sensor sample](example-output/). Each includes editable KiCad files, fabrication exports, and verification evidence.

| Output | What it is for | Sample |
| --- | --- | --- |
| Board and schematic previews | Inspect the verified layout and schematic in the browser. | [Board SVG](example-output/board.svg) · [Schematic SVG](web/example-schematic.svg) |
| Assembled 3D preview | Inspect the board, parts, and copper in the browser or in a GLB-compatible viewer. | [Sensor GLB](web/example-sensor.glb) |
| Editable KiCad files | Open and change the circuit diagram and board layout in KiCad. | [Project](example-output/proad.kicad_pro), [schematic](example-output/proad.kicad_sch), [board](example-output/proad.kicad_pcb) |
| Bill of materials (BOM) | See the list of electronic parts. | [bom.csv](example-output/bom.csv) |
| Gerbers and drill file | Describe the board layers and holes for a board manufacturer. | [fabrication/](example-output/fabrication/) |
| Verification reports | Inspect the checks and measured board dimensions. | [Summary](example-output/verification.json), [electrical checks](example-output/erc.json), [layout checks](example-output/drc.json) |
| Audit trail | Follow what happened during the run, including rejected attempts. | [audit.jsonl](example-output/audit.jsonl) |

Failed or stopped runs retain their logs without publishing a fabrication package.

## Run it locally

The setup below is for someone comfortable installing software and running terminal commands. Once it is running, you use Proad through a browser.

### 1. Install the requirements

Use **Linux or Windows Subsystem for Linux (WSL)** with **Python 3.10+** and **KiCad 9**, including its Python PCB bindings and libraries. The project was tested on Debian 13 with KiCad 9.0.2.

On Debian 13:

```sh
sudo apt install python3 kicad kicad-symbols kicad-footprints kicad-templates
```

Confirm that both KiCad interfaces are available:

```sh
/usr/bin/python3 -c 'import pcbnew; print(pcbnew.GetBuildVersion())'
kicad-cli version
```

### 2. Start Proad

Download or clone this project, open a terminal in its directory, and run:

```sh
python3 proad.py serve
```

### 3. Open the workspace

Open **[http://127.0.0.1:8080](http://127.0.0.1:8080)** in your browser.

1. Select **Open workspace**, then choose a circuit from **Load example** to fill in a supported brief.
2. Select **Run design** and follow the Design, Route, and Verify stages.
3. Inspect the board preview and check results. When a targeted repair succeeds, the workspace shows the before and after layouts.
4. Open **3D View** after verification to inspect the generated assembly. Select **Download board package** to save the ZIP, or download the audit trail on its own.

The default mode needs no model credentials or internet connection once KiCad is installed. The four component models used by the templates and the browser viewer ship with Proad. Interactive 3D requires WebGL. If the preview is unavailable, the verified layout and KiCad files remain accessible.

## For developers

### Run from the command line

Use a new output directory for each run:

```sh
python3 proad.py run --example right --output runs/right
python3 proad.py run --example left --output runs/left
python3 proad.py run --example eeprom --output runs/eeprom
```

To submit your own supported brief:

```sh
python3 proad.py run --brief "Design a two-layer, 3.3 V I2C temperature sensor board no larger than 29 x 24 mm. Put a four-pin connector on the left edge and add two mounting holes on the opposite diagonal." --output runs/custom
```

Proad uses `/usr/bin/python3` for KiCad's PCB bindings by default. For a different compatible installation, set:

| Environment variable | Purpose |
| --- | --- |
| `PROAD_CAD_PYTHON` | Python interpreter with KiCad's `pcbnew` bindings |
| `PROAD_KICAD_CLI` | Path to the `kicad-cli` executable |
| `PROAD_KICAD_LIBRARY` | KiCad library root; defaults to `/usr/share/kicad` |

### Optional local model

Install [Ollama](https://ollama.com/) and a model on the same machine. Keep its default listener on loopback, then run:

```sh
python3 proad.py --model YOUR_LOCAL_MODEL serve
```

The model has a narrow role: when KiCad reports a supported footprint conflict, it can choose from bounded resistor moves derived from the reported positions. Proad validates that choice and falls back to its built-in repair rule if the model is unavailable. Brief validation, routing, and acceptance checks are deterministic.

### How the design loop works

Proad generates the schematic and placements from its circuit description, then uses a two-layer grid search to route copper paths. KiCad performs electrical, layout, and schematic-to-board checks. Proad also measures the board geometry and compares exported schematic connectivity with the selected circuit’s expected device and pin connections.

Each run allows up to four attempts, including one targeted repair. For supported layout findings, Proad moves the affected resistor away from the reported obstruction while keeping the connector and mounting holes in place. Other routing failures can trigger alternate placement profiles. Stop terminates the active tool or model request worker. The local model service may continue its own work after the client disconnects.

### Tests and validation status

Run the automated tests in the configured Linux or WSL environment:

```sh
python3 -m unittest discover -s tests -v
```

The redesign release passed all 13 Python tests. Desktop and mobile browser checks exercised real board runs, result restoration, and an EEPROM revision. [Run traces and test results](traces/README.md) · [Agent behavior](AGENT.md) · [Release checks](SAFETY.md)


### Host a browser demo on Render

Deploy this directory as a **Render Docker Web Service** using the included `Dockerfile` and its default command. The existing demo configuration targets the Free compute plan.

1. Set the service root to this project directory.
2. Set the health check path to `/health`.
3. Open the HTTPS URL supplied by Render. The public demo has no sign-in. Run and download links use unlisted IDs, so use sample briefs you are comfortable sharing.

Render supplies the external URL and port. The demo allows one board generation at a time, at least 10 seconds between starts, and up to 40 runs per process. Save your board ZIP and audit trail before the instance sleeps or restarts. The demo uses the built-in repair logic and requires no model API key.

## License

Proad source is [MIT licensed](LICENSE). KiCad libraries are host dependencies, and the sample contains symbols and footprints embedded by the tools. The bundled KiCad STEP models come from the 9.0.2 library and retain their license. The browser viewer uses Three.js 0.160.1 under MIT. [KiCad model license](models/LICENSE.md) · [KiCad 9.0.2 model source](https://gitlab.com/kicad/libraries/kicad-packages3D/-/tree/9.0.2) · [Three.js license](web/vendor/three-LICENSE.txt)
