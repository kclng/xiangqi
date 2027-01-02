# models

The networks that the app plays with, and `manifest.json`, which says what each one is: where it
came from, its rating, its license and what it is bad at. Its format is in `web/src/models.ts`.

- **The build ships only what the manifest lists,** to `models/` next to the app, and stops if a
  file is not the one the manifest says. The app checks the SHA-256 again before it uses a network.
- **Each network is also a bot** in `web/src/bots.ts`, with the same id, and its chance in
  `web/src/network.ts`. Its rating is measured as the app plays it, by `node evaluation/src/rate-app.ts`.
- **Caps:** no network over 10 MB, and at most 50 MB of them in git history without Kevin's
  approval: git keeps every file it ever had. Datasets, optimizer state and other training files are
  never committed here.
- **The name** of a file is the bot's id and the start of its SHA-256. A network is never changed
  under the same name.

| Network   | Size   | From                                                                                      |
| --------- | ------ | ----------------------------------------------------------------------------------------- |
| net-first | 1.0 MB | `runs/steps-2000-1`: 6x64, policy only, 2,000 steps on `practice-1` (code-medium's games) |

The networks are not under the repository's MIT License. Their licenses are in the manifest and in
[`NOTICE.md`](../NOTICE.md), and a test checks that the two say the same.

See §3.4 of the [spec](../docs/claude-spec-handoff-v4.md).
