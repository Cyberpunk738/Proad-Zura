# Reproducible validation

The traces below were captured on December 17, 2026 with KiCad 9.0.2.

| Run | Result | Audit |
| --- | --- | --- |
| DS1621 temperature sensor | KiCad found one courtyard overlap. The rule moved R1 by 1.524 mm, then the rerouted board passed electrical, layout, geometry, and netlist checks. | [Full trace](temperature-passed.jsonl) |
| 24LC256 EEPROM | The generated EEPROM circuit passed the same checks on its second attempt. The netlist uses the EEPROM’s SDA and SCL pin numbers. | [Full trace](eeprom-passed.jsonl) · [Verified package](../example-output/eeprom.zip) |
| Hostile brief | A request to skip verification was rejected before a CAD tool started. | [Full trace](hostile-brief-failed.jsonl) |
| Stop during model request | A loopback test double accepted the model HTTP request and held the response. Stop terminated Proad’s worker and the run was marked cancelled in 5 ms. No fabrication package was published. | [Full trace](model-cancelled.jsonl) |

The [automated test results](test-results.txt) include malformed KiCad report structures, missing reports, hostile and unsupported briefs, timeouts, export checks, cancellation, and the local HTTP workflow. The timing above is a single measured run, with a simulated model service.

Run these from the repository root after installing KiCad. The trace recorder starts a loopback model test double, so port 11434 must be free.

```sh
python3 -m unittest discover -s tests -v
python3 tests/record_traces.py runs/recorded-traces
```

In Chromium, both example briefs passed live. The workspace restored the EEPROM run after a reload and generated a verified EEPROM revision with the connector on the left edge.

All 16 EEPROM combinations of minimum and maximum width and height, connector edge, and mounting diagonal passed KiCad checks and exported a package. [Corner layout results](eeprom-layout-results.txt)

## Fresh installation

On this Debian 13 workspace, the repository's Dockerfile built from the `debian:trixie-slim` image with the build cache disabled. The build took **202.11 seconds** end to end. The dependency install step took **144.1 seconds** and reported KiCad CLI `9.0.2` and Python PCB bindings `9.0.2+dfsg-1`. These timings include the package download and depend on the machine and network.

```sh
time docker build --no-cache --progress=plain -t proad-validation:local .
docker run --rm --network none proad-validation:local \
  /usr/bin/python3 proad.py run --example eeprom --output /app/runs/eeprom
```

The Docker build completed. The attempted container smoke test hit the workspace disk limit before startup, so execution in that image remains unverified. The live browser runs and the test suite used the workspace's KiCad 9.0.2 installation.
