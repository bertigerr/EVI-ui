# EVI-ui — Active Space (v2)

A desktop-first, zero-build browser & PWA workspace for [EVI-core](https://github.com/bertigerr/EVI-core)
speaking the [v1 UI API](https://github.com/bertigerr/EVI-core/blob/main/docs/UI_API.md).
No bundler, no Node runtime, no external CDNs (optional rich viewers/editors are lazily loaded
from self-hosted MIT/Apache-2.0 bundles in `vendor/`, tracked in `vendor/MANIFEST.json`).
Requires a modern browser with ES modules, Popover API, CSS Container Queries, WebSocket, and streaming `fetch()`.

## Start a session

1. Start a local node with `evi up --ui` (or `--personal` / `--work`; add `--verbose` to write
   `EVI_HOME/logs/verbose.jsonl`).
2. In a second terminal, run `python3 EVI-ui/serve.py --open --verbose` (supports `--personal`,
   `--work`, `--evi-home <dir>`, `--node <origin>`, and `--no-auto-link`).
3. Open `http://127.0.0.1:8787/`. On local loopback, Active Space auto-links via same-origin
   `POST /_ui/bootstrap` (strict `Host` / `Origin` / `Sec-Fetch-Site` / `X-EVI-Bootstrap` checks;
   token stays strictly in JS memory). On a fresh node, the guided **First-Run Onboarding** wizard
   configures provider/auth, node profile, and identity.
4. For manual linking (`--no-auto-link` or remote HTTPS via `tailscale serve`), read
   `$EVI_HOME/runtime/ui.token`, paste it into **Session token**, and click **Link node**. Never
   place a token in a URL.

Use loopback HTTP (`127.0.0.1` / `localhost`), not `file://`. For remote or mobile PWA access,
place trusted HTTPS (`tailscale serve`) in front of the node and allow the browser origin via
`evi up --ui --ui-origin <origin>`. Tokens stay strictly in JS memory (never `localStorage`
or `sessionStorage`). Reloading or disconnecting clears the session cleanly.

## Working in Active Space

- **Connect services** in the top bar (also **Settings → Services**): choose **Connect Confluence**,
  **Connect Jira**, **Connect Rocket.Chat** or another service. For Atlassian Cloud, use your site URL,
  email and API token. For Rocket.Chat, use your server URL, user ID and personal access token.
  Enter secrets in the form, never in chat. Save the account, then select **Test connection** for a
  read-only check. Saving alone does not verify access. New accounts start in **Read** mode.
- **Instrument Panel:** visual node profiles (`Personal` / `Work` label, saved URL, custom
  accent swatches — never tokens), device date/time, dark/light theme, live **Resources Monitor**
  (`Messengers`, `Workbenches`, `Agents`, plus a compact **Guards** pill when protections are
  relaxed), 2-level **Model Monitor** (`EP`, `KV %`, `CTX %`, epoch rotation & auto-reflection),
  and **Settings (`Ctrl/Cmd+K`)** (`Display` PPI/scale, `Appearance`, `Monitor`, **`Services`**
  connector catalog with `O/I` toggles, Cloud/Self-hosted setup, custom URL + API key endpoints
  and write-only `.creds/`, and **`Access`** for shell/terminal modes, DLP Secret filter / Guard
  mode, unified skill access, optional `EVI-agent` native CLI profiles, and one-click reset to
  safe defaults).
- **Left Dock (`Chat`, `Missions`, `Memory`):** collapse/expand or promote any slot into Active
  Space without losing drafts or scroll position.
  - **Chat:** streaming `text_delta`, live transmitting canvas ribbon, collapsible tool timeline
    (`tool_start` / `tool_end`), `evi.workstation.v1` structured cards & `Draft Preview`, and
    cooperative cancellation (`POST /api/v1/chat/cancel`).
  - **Missions:** live `task_cards` from `GET /api/v1/tasks` with full detail tabs and Chat handoff.
  - **Memory:** `Global state`, `User profile`, `Identity (SOUL)`, local FTS5 search
    (`GET /api/v1/memory?query=`), and interactive **Pilot Log** (`GET/POST /api/v1/pilot-log`). Filter by exact scope and kind with the search field empty for newest-first results. Text searches rank by relevance. Use **Load more** for earlier entries on nodes that support pagination.
- **Tools changed:** after mounting a workbench or changing skill access, use **Rotate epoch** in chat
  to refresh its fixed tool list. This does not rotate the UI token. Idle chat tabs defer fetching the
  catalog until you open a drawer or Settings.
- **Model Monitor & Epoch Controls:** live model catalog (`GET /api/v1/models`), Custom API
  gateway probe (`POST /api/v1/models/probe`), confirmed hot model switch & epoch rotation
  (`POST /api/v1/models/select`), manual epoch rotation (`POST /api/v1/rotate`), and ephemeral
  session token rotation (`POST /api/v1/session/rotate`).
- **Right Rail (`Sortie`, `Artefacts`, `Workbenches`, `Explorer`):**
  - **Sortie:** live worker PCBs with `Approve`, `Kill` (inline confirmed), and `Resume` + answer
    (`POST /api/v1/workers/<pid>/action`). Active workers drive a soft terrain wake.
  - **Artefacts:** 3-layer Anti-Blind-Approve reflection diff reviewer (`Approve` without autofocus,
    `Reject`, `Ask to revise`) plus staged skills.
  - **Workbenches:** mount, create, Git-install, sync, health-check, approve declared brokers,
    scaffold/distill/test/approve/share deterministic skills, and run installed skills
    (`POST /api/v1/skills/run`) with `evi.workstation.v1` cards and connector status checks.
  - **Explorer & Active Space Surfaces:** keep-alive multi-tab `Surface Deck` with **Mounted Workbenches**
    (shared with EVI `fs_read`, optimistic SHA-256 write lock) and **Local Device** folders (`showDirectoryPicker`
    `readwrite` with fallback). Supports viewing, rendering, and editing `.md` (safe DOM + TOC + Split),
    `.adoc` (offline `Asciidoctor.js` Web Worker `safe: "secure"`), `.pdf` (offline `PDF.js` with search,
    `#page=N`, extracted text, and Pilot Log notes), `.json` (lazy Tree / Table / Source + live validation),
    `.html` (strict null-origin `sandbox` Static/Interactive preview), code (`CodeMirror 6`), images, and
    skill artifacts.
  - **Operator Terminal & Embedded Browser:**
    - **Terminal (`xterm.js` + loopback WS):** `Workbench Sandbox (bwrap)`, read-only `Sortie` worker logs,
      and opt-in `Host Shell` (`evi up --ui --enable-terminal`), with single-use first-frame WS tickets and
      instant revocation on `session/rotate`.
    - **Browser (Level-2 CDP Bridge):** isolated per-node Chromium profile (`$EVI_HOME/browser-profile`) or
      loopback `--browser-cdp http://127.0.0.1:<port>`, interactive HiDPI `<canvas>` with Cyrillic/IME support,
      and explicit **Read page → EVI** / **Screenshot → EVI** scrubbed co-browsing snapshots.
  - **Fullscreen Modes:** **Stage Fullscreen** (`F` / `Ctrl+Shift+F`, maximizes active tab to 100% of the
    browser window) and **OS Fullscreen** (Browser Fullscreen API), with automatic keyboard capture so `Esc`
    reaches editors, terminal (`vim`), and web apps instead of closing tabs.
- **Live Surface Discovery:** Active Space (`surface_manifest.js`) and Classic HUD register their
  declarative `evi.ui_surface.v1` layout with `POST /api/v1/client/surface` so ROOT `self_inspect`
  guides the user accurately through the active interface.
- **Shortcuts:** `Ctrl/Cmd+K` opens settings, `F` / `Ctrl+Shift+F` maximizes Active Space, `Ctrl/Cmd+S`
  saves the active document, `Alt+F` expands the off-thread terrain field, `Esc` steps back through
  fullscreen → drawer → dock → promoted space → Home (when not captured by an editor/terminal/browser).

## Local Diagnostics (`--verbose`)

Start both services with `--verbose` using the same `EVI_HOME` (default `~/.evi`):

- `EVI_HOME/logs/verbose.jsonl` (written by `EVI-core`): ROOT turn traces, tool calls, replies,
  and `event_id`. Keep private.
- `EVI_HOME/logs/evi-ui-log.txt` (written automatically by `EVI-ui/serve.py` with 7-day rotation; disable with `--no-ui-log`): loopback browser
  timings only (API latency by allowlisted route, SSE transitions including `epoch_rotated` and
  `model_switched`, first-text latency, and 15-second frame/input summaries). Never contains
  conversation content, URLs, or credentials. Correlate turns across both files by `event_id`.

## Classic HUD

The original v1 client remains available at [`/hud.html`](hud.html) or via
**Settings → Appearance → Open classic HUD ↗**.

## License

Apache-2.0 — see [LICENSE](LICENSE).

### Declarative cartridge services

With a Core that supports `setup.services`, Services displays declarations from every mounted cartridge. The setup form shows the fixed endpoint and uses Core-provided credential labels/secret masking. Host/network permissions require explicit consent, and trusted Git updates require approval of the previewed revision. New accounts start read-only. For older Core versions, existing manual account setup still works.

Run the service onboarding browser fixture with Node.js, Playwright and a Chromium executable:

```sh
CHROMIUM=/path/to/chromium node tests/cartridge_setup.mjs
```

The fixture uses synthetic Core responses, no external services or real credentials.

Stage 2 interactive authentication: `node tests/cartridge_auth.mjs` (same Playwright/CHROMIUM requirements as the v1 test).
