# EVI-ui — Active Space (v2 preview)

A desktop-first, zero-build browser workspace for [EVI-core](https://github.com/bertigerr/EVI-core)
using the existing [v1 UI API](https://github.com/bertigerr/EVI-core/blob/main/docs/UI_API.md).
No package manager, external assets or runtime libraries. Use a modern browser with
ES modules, the Popover API and streaming fetch.

Active Space is the primary desktop interface. The mobile app is a PWA using
the same node and conversation history. Telegram is an optional messaging
connector, not a prerequisite for either client. Its configuration is shown
under **Node → Connectors**.

## Start a session

1. Start the node with `evi up --ui`. In a second terminal, run
   `python3 EVI-ui/serve.py --open` from the parent of this checkout.
2. Open `http://127.0.0.1:8787/`. Check the **Node URL**. It normally reads
   `http://127.0.0.1:7700`. Use `serve.py --node http://127.0.0.1:7701`
   to prefill a different port.
3. Read the token from the path printed by the node (default: `~/.evi/runtime/ui.token`).
   Paste it into **Session token** and choose **Link node**. Never put the token in a URL.
4. Send a message with Enter; use Shift+Enter for a line break. The square button stops
   the node's active turn. Select the node name at the top left to disconnect.

Use loopback HTTP, not `file://`. For a remote node, use a trusted HTTPS endpoint
and allow the **browser's origin** on the node with `evi up --ui --ui-origin <origin>`.
The UI sends the Bearer token in request headers only. A reload or disconnect
clears the session. A transient stream failure retries with backoff and refreshes
history without resending messages. Only display preferences persist in browser storage.

## Mobile PWA

Open the UI over a trusted private HTTPS origin on the phone and add it to
the home screen. Enter the node's HTTPS URL and link it directly. The node
must allow the UI origin. The desktop's loopback addresses are not reachable
from the phone. Neither the UI server nor the API opens a network port beyond
loopback by default. Installation does not grant network access or store a token.

## Working in Active Space

- **Chat** loads the last 80 messages, shows streaming text and tool previews, and
  supports cancellation. No simulated answers or placeholder metrics.
- **Missions** shows open task cards. **Memory** opens global state, profile and identity.
  Use the arrow on any left panel to move it to the center without losing a draft.
- **Sortie** shows recent workers, blockers and result previews. **Artefacts** opens
  pending reflection diffs. **Workbenches** lists mounts and installed skills.
  These views are read-only. Reopen a detail to see its latest snapshot.
- **Explorer** opens local text files up to 1 MiB per file. A preview is not an
  upload or a chat attachment. The browser does not execute file contents.
- **Ctrl/Cmd+K** opens appearance settings. **F** expands the animated field.
  **Esc** returns to work. Reduced-motion preferences are respected.

For a quick smoke test, send a message on a test node, expand Chat while a draft is
present, return it to the dock, open Memory, then disconnect. Check that the thread,
draft and opened documents disappear. Reconnect and verify that the node history
returns without duplicate messages.

## Local diagnostics

Start the services with `evi up --ui --verbose` and `python3 EVI-ui/serve.py --verbose`.
Reload Active Space after changing the flag. Both processes should use the same
`EVI_HOME` (default: `~/.evi`). No external analytics service is involved.

- `logs/ui-verbose.jsonl`: loopback browser timings, not conversations. Includes
  API time to response headers, status, SSE transitions, first text latency and
  a 15-second visible-tab summary of slow frames, long tasks and input delay
  where supported. Durations are milliseconds. The server accepts only known
  event and route names plus numeric measurements. Rotation: 4 MiB + one backup.
- `logs/verbose.jsonl`: existing ROOT turn traces. Match `event_id` across
  the two files. Unlike UI timings these can contain private conversation and
  tool data even after secret scrubbing. Keep them private.

## Classic HUD

The original v1 client remains available at [`/hud.html`](hud.html) or through
**Settings → Open classic HUD**. It starts in mock mode. Choose **LINK NODE** and
**CONNECT LIVE** to use model selection, epoch rotation, worker controls, Pilot Log
or direct workstation queries. Sessions are not shared across pages.

- **Single-window adaptive HUD:**
  - **Top Telemetry Ribbon:** node status, clickable **`MODEL` → LLM Roster** (`GET /api/v1/models`, live **`CUSTOM API` gateway probe** via `POST /api/v1/models/probe` for LiteLLM / OpenRouter / vLLM / self-hosted endpoints, and hot `POST /api/v1/models/select` with clean epoch rotation), `EPOCH #N`, conditional event badges (`STREAMING`, `ROTATE DUE`, `HARD OOM`, `RECONNECTING`), `LINK NODE`, `Ctrl+K`, and `[≡]` Menu (`PILOT LOG`, Optics themes, 3-Col/2-Col grid, widget toggles).
  - **Primary Stage (`COMMS`):** real-time SSE token streaming (`text_delta`), live tool execution pills (`tool_start → tool_end` with `evi.workstation.v1` structured cards & `Draft Preview` rendering), Telegram channel badges, and cooperative turn **`ABORT`** (`POST /api/v1/chat/cancel`).
  - **4 adaptive peripheral widgets** (click for optical `LOCK`, `Alt+0..4`, or click **`STAGE`** / double-click any header to promote into the center with expanded workspace layouts):
    1. **`01 · MMU OPTICAL DIAL`** — dual radial SVG (`ctx_pct` + `kv_hit_pct`), `soft_rotate_due` / `hard_oom_active` gates, and 2-step `ROTATE EPOCH` with optional note.
    2. **`02 · EXTERNAL LINKS`** — live `EVI-workstation` account readiness (`workstation status`) in the wing, expanding into a unified 5-domain (`tracker`, `wiki`, `chat`, `mail`, `code`) browser in center stage over `POST /api/v1/skills/run` (`~0` LLM tokens) with one-click `→ COMMS` handoff.
    3. **`03 · TASKS`** — real `task_cards` (`open`, `review`, `blocked`) expanding into a 2-column board in center stage.
    4. **`04 · SORTIE MONITOR`** — worker PCB lifecycle (`RUNNING`, `VERIFYING`, `BLOCKED_QUESTION`, `BLOCKED_APPROVAL`) with `APPROVE`, `KILL`, and `RESUME` + `answer` controls, expanding into a Master-Detail inspector.
  - **Hidden by default (`≡` / `Ctrl+K`):** **`PILOT LOG`** slide-over drawer (`GET`/`POST /api/v1/pilot-log`) and an optional sandboxed **`IFRAME`** widget slot.

## License

Apache-2.0 — see [LICENSE](LICENSE).
