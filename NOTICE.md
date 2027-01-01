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
default to "TBD — do not publish".

## Dependencies

Packages installed through npm and pip are
not vendored into this repository; each is distributed under its own license.

| Package                        | Use                                  | License    |
| ------------------------------ | ------------------------------------ | ---------- |
| react, react-dom               | web app, bundled into the build      | MIT        |
| vite, @vitejs/plugin-react     | dev: web build                       | MIT        |
| @types/react, @types/react-dom | dev: type definitions                | MIT        |
| typescript                     | dev: compiler                        | Apache-2.0 |
| vitest                         | dev: tests                           | MIT        |
| eslint, @eslint/js             | dev: lint                            | MIT        |
| typescript-eslint              | dev: lint                            | MIT        |
| prettier                       | dev: formatting                      | MIT        |
| playwright-core                | dev: browser test                    | Apache-2.0 |
| @types/node                    | dev: Node type definitions for tests | MIT        |
| numpy (Python)                 | training                             | BSD-3      |
| pytest (Python)                | dev: tests                           | MIT        |
| ruff (Python)                  | dev: lint and formatting             | MIT        |
| mypy (Python)                  | dev: type checks                     | MIT        |
| setuptools (Python)            | dev: installs `training/`            | MIT        |

This table lists direct dependencies only and is updated in the same PR that
adds or removes one.

The built web app contains code from some of these packages and from their own
dependencies. The build writes their license texts to `licenses.txt`, which is published
next to the app and linked from it. The build does not look inside the bots' worker, which
is bundled separately. Today that holds only this project's own code; see
`docs/follow-ups.md` before adding a package to it.
