# Proad agent behavior

Proad accepts a restricted plain-English brief for a DS1621 temperature sensor or 24LC256 EEPROM board. It validates the circuit, two-layer outline, connector edge, and mounting pattern before invoking KiCad.

1. Generate a schematic and place the supported through-hole components.
2. Route the copper on two layers.
3. Run KiCad electrical, layout, and schematic parity checks. Independently check board geometry and compare the exported netlist with the expected device and pin connections.
4. For a supported KiCad finding, derive bounded resistor moves from the coordinates in the report. Use the shortest eligible move by default, or let a configured local Ollama model choose a candidate by index.
5. Reroute and recheck. If needed, try an alternate placement profile. Publish a package only after all checks and required exports succeed.

Each run allows up to four attempts and records tool starts, exits, findings, repair choices, and the terminal outcome in an audit log. Stop terminates the active tool process group, including the model request worker.
