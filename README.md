# aioutdoor version snapshots

This repository keeps independently runnable ToonFlow source snapshots by
project phase.

| Directory | Version | Source commit | Description |
| --- | --- | --- | --- |
| [`2.5b`](./2.5b/) | Phase 2.5b | `5bd4303` | Existing GitHub `main` snapshot before the Phase 3.1a provider work. |
| [`3.1a`](./3.1a/) | Phase 3.1a | `4535774` | Character voice mapping plus SiliconFlow structured TTS provider readiness. |

Each version has its own `package.json`, source tree, documentation, and build
configuration. Run commands from inside the selected version directory.

Phase 3.1a reads the SiliconFlow credential only from the process environment:

```text
SILICONFLOW_API_KEY
```

No credential, local database, browser storage, generated project video,
production voice preview audio, or TTS cache is included in these snapshots.

