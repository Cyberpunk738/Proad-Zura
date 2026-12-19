# Proad SaaS roadmap

Proad is building a browser workspace for PCB design, review, and manufacturing handoff. Release each workflow with a documented board, an editable project, and evidence that the workflow produced the expected result.

| Release | Scope | Release check |
| --- | --- | --- |
| Website and workspace | Product-led homepage, interactive examples, supported-circuit documentation, browser-saved briefs | Open a sample from the homepage, run it in the workspace, save the brief, reload, and reopen it. |
| Editable PCB workspace | Linked schematic and board views, reviewed parts library and sourcing, component movement and locks, selective rerouting, clickable check findings, revision compare and restore, KiCad import and export | Import an existing KiCad board, lock the connector, move a supported part, reroute only the affected connections, and compare verified revisions. |
| Broader design | Additional reviewed circuit families, power and microcontroller blocks, constraint-aware routing, stackups and multilayer designs | Build and validate a customer-relevant microcontroller board against independently reviewed requirements. |
| Manufacturing handoff | Revision-bound BOM, Gerbers, drills and placement files, manufacturer profiles, and local revision comparison | A reviewer can identify the exact checked revision and a shop can quote the complete package. |
| Simulation, mechanical and firmware | SPICE, power and thermal analyses, STEP enclosure import and clearance checks, firmware from the approved pin map | Compare simulations against measurements, find a deliberate enclosure collision, and compile and bench-test firmware on the matching board. |
| Integrations and advanced workflows | Additional EDA formats, APIs, multi-board and harness checks, reusable team rules and enterprise controls | Demonstrate a supported cross-tool round trip and release a reviewed multi-board example. |
| Accounts and hosted collaboration | Sign-in, organizations, roles, durable cloud projects and artifacts, private runs, review approvals, quotas, billing, and usage | Two teams can return to their projects after restart. Authorization tests cover project and artifact access, and owners can manage their plans. |

## Current increment

- Browser-saved projects can retain a brief and verified revision summaries. A saved revision can be reopened while the server retains that run.
- Verified boards show components, footprints, and available measured positions in the workspace.
- Each verified run has separate manufacturing, BOM, and schematic downloads alongside the full KiCad package.

## Board design and inspection

| Change | Release check |
| --- | --- |
| Structured board setup | Choose the circuit, width, height, connector edge, and mounting pattern. The form produces a brief accepted by the current runner and surfaces unsupported dimensions before starting. |
| Schematic view | Inspect the schematic for the exact verified revision inside the workspace. The viewer and KiCad download agree on the component references. |
| Component selection | Select a component in the parts table and highlight its footprint in the PCB view. Use the same reference to locate it in the schematic. |
| Clickable check findings | Select a finding and center the canvas on the affected part or area. Keep the findings attached to the layout attempt that produced them. |
| Connector position lock | Lock the verified connector location and try a supported dimension change. Check the measured connector location after routing and show an actionable conflict if the board change cannot preserve it. |

These changes support a single workflow: configure a board, inspect its schematic, identify the part affected by a check, and revise the layout while preserving a chosen constraint. Add selective rerouting, another reviewed circuit family, and portable projects in later workspace increments. Sign-in and hosted collaboration come last.

The landing page should show features with their actual outputs as each release ships. Track generation success, time to engineer approval, and completion of design revisions on a public set of reproducible examples where possible.

Public product references: [Flux](https://www.flux.ai/p), [ProtoFlow](https://www.protoflow.ai/), and [Bachs](https://bachs.io/).
