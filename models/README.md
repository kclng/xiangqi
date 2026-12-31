# models

**Status: empty.** The first real checkpoint arrives in Milestone 4.

Holds `manifest.json` and exported ONNX checkpoints that the web app can
load. Caps: no checkpoint over 10 MB, and at most 50 MB of checkpoints in git
history without Kevin's approval. Raw datasets, teacher engines, optimizer
state and replay buffers are never committed here. See §3.4 of the
[spec](../docs/claude-spec-handoff-v4.md).
