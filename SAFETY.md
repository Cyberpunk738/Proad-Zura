# Design and release checks

- Proad generates only the two supported 3.3 V I²C circuit templates. Unrecognized or contradictory instructions are rejected before tools run.
- The model receives validated board requirements and a list of candidate moves. The request goes only to the fixed loopback Ollama endpoint. The response must identify a valid candidate index. Missing or invalid replies fall back to the built-in repair rule.
- Missing or malformed KiCad reports fail the run. A verified download requires acceptable KiCad results, the expected schematic device and pin connections, independent geometry checks, and the required export files.
- Failed and cancelled runs retain an audit log. Publishing the verified package and accepting a stop request share a lock.
- The boards have passed software checks. Neither sample has been fabricated or electrically tested. Inspect the design and validate it on physical hardware before relying on it.
