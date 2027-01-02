# Notice

## Original project code

Original code in this repository is licensed under the MIT License
(see [`LICENSE`](LICENSE)). Copyright (c) 2026 Kevin.

## Separate terms for data, engines and models

Datasets, third-party engines and model checkpoints may carry terms of their
own, separate from the MIT License. Their terms are recorded in their
provenance metadata (for checkpoints, the `license` and `provenance` fields of
`models/manifest.json`).

No third-party data, engine code, weights, fonts or artwork are committed
until a licensing review has been completed. Until then, checkpoint licenses
default to "TBD — do not publish". Once their data has been looked at, they are
published with all rights reserved, unless Kevin decides otherwise for one.

## Networks

| Network                          | License                                       |
| -------------------------------- | --------------------------------------------- |
| `models/net-first-bf864a6b.onnx` | All rights reserved. Copyright (c) 2027 Kevin |

The app downloads the networks to play them, but they are not under the MIT
License: they may not be copied, changed or shared without Kevin's permission.

## Dependencies

Packages installed through npm and pip are
not vendored into this repository; each is distributed under its own license.

| Package                        | Use                                            | License         |
| ------------------------------ | ---------------------------------------------- | --------------- |
| react, react-dom               | web app, bundled into the build                | MIT             |
| onnxruntime-web                | web app: runs networks (net-first, speed test) | MIT             |
| vite, @vitejs/plugin-react     | dev: web build                                 | MIT             |
| @types/react, @types/react-dom | dev: type definitions                          | MIT             |
| typescript                     | dev: compiler                                  | Apache-2.0      |
| vitest                         | dev: tests                                     | MIT             |
| eslint, @eslint/js             | dev: lint                                      | MIT             |
| typescript-eslint              | dev: lint                                      | MIT             |
| prettier                       | dev: formatting                                | MIT             |
| playwright-core                | dev: browser test                              | Apache-2.0      |
| @types/node                    | dev: Node type definitions for tests           | MIT             |
| numpy (Python)                 | training                                       | BSD-3           |
| torch (Python)                 | training                                       | BSD-3           |
| onnx, onnxscript (Python)      | training: export for the web app               | Apache-2.0, MIT |
| onnxruntime (Python)           | training: checks the export                    | MIT             |
| pytest (Python)                | dev: tests                                     | MIT             |
| ruff (Python)                  | dev: lint and formatting                       | MIT             |
| mypy (Python)                  | dev: type checks                               | MIT             |
| setuptools (Python)            | dev: installs `training/`                      | MIT             |

This table lists direct dependencies only and is updated in the same PR that
adds or removes one.

The built web app contains code from some of these packages and from their own
dependencies. The build writes their license texts to `licenses.txt`, which is published
next to the app and linked from it. The build does not look inside workers, which
are bundled separately. The bots' worker holds only this project's own code. The one of the
speed test holds ONNX Runtime, whose license texts are published as
`onnxruntime-licenses.txt`: the files `LICENSE` and `ThirdPartyNotices.txt`, unchanged, from
`onnxruntime-1.31.1-cp313-cp313-manylinux_2_28_x86_64.whl` on PyPI (SHA-256
`74a6a52994616c4d18b33db1e13c226333a70a6ba07480a5cab9c2a50dff1430`), since the npm package does
not bring them. Any other package in a worker stops the build, until its license
is added (`web/vite.config.ts`).
