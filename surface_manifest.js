// Declarative UI surface manifest announced to EVI-core via POST /api/v1/client/surface
// so ROOT `self_inspect` can guide the user accurately through Active Space v2 without
// hardcoding UI layout details inside EVI-core.

export const ACTIVE_SPACE_SURFACE_MANIFEST = Object.freeze({
  schema: "evi.ui_surface.v1",
  client_id: "evi-ui-v2",
  name: "EVI Active Space (v2)",
  version: "2.0",
  areas: [
    {
      id: "chat",
      label: "Chat",
      location: "Left Dock",
      summary: "Streaming chat with tool timeline, workstation cards, and turn stop.",
      actions: ["Send message (Enter)", "Stop turn", "Allow once on ASK prompt", "Report bug & export 24h logs (/bug)"],
    },
    {
      id: "missions",
      label: "Missions",
      location: "Left Dock",
      summary: "Open task cards and quick handoff into Chat.",
      actions: ["Inspect mission", "Plan mission in Chat"],
    },
    {
      id: "memory",
      label: "Memory",
      location: "Left Dock",
      summary: "Global state, User profile, SOUL preview, FTS5 search, and Pilot Log.",
      actions: ["Search memory", "Browse or add Pilot Log"],
    },
    {
      id: "model_monitor",
      label: "Model Monitor",
      location: "Top Bar",
      summary: "Epoch/KV/CTX telemetry, model switch, Custom API, epoch rotate, auto-reflection.",
      actions: ["Switch model", "Probe Custom API", "Rotate epoch", "Auto-reflection"],
    },
    {
      id: "node_profile",
      label: "Node & Profiles",
      location: "Top Bar",
      summary: "Personal/Work profiles, node URL, accent color, theme, token rotate, disconnect.",
      actions: ["Switch Personal/Work", "Rotate token", "Toggle theme"],
    },
    {
      id: "sortie",
      label: "Sortie",
      location: "Right Rail",
      summary: "Isolated worker processes with approve, resume, and kill.",
      actions: ["Approve worker", "Resume with answer", "Kill worker"],
    },
    {
      id: "artefacts",
      label: "Artefacts",
      location: "Right Rail",
      summary: "Pending reflection diffs and quarantined skills (code, bwrap test, approve).",
      actions: ["Approve/reject diff", "Test & approve staged skill"],
    },
    {
      id: "workbenches",
      label: "Workbenches",
      location: "Right Rail",
      summary: "Install Git repos, create/mount/unmount toolboxes, run tools, sync.",
      actions: ["Add/mount/unmount", "Run/create tool", "Sync & share"],
    },
    {
      id: "explorer",
      label: "Explorer & Surfaces",
      location: "Right Rail & Stage",
      summary: "Edit/preview docs (.md, .adoc, .pdf, .json, .html), terminal, browser.",
      actions: ["Edit/preview docs", "Open Terminal/Browser", "Ask EVI", "Fullscreen"],
    },
    {
      id: "settings",
      label: "Settings",
      location: "Top Bar",
      summary: "Display, Appearance, Monitor, Services, Access (guards/DLP/skills/CLIs).",
      actions: ["Connect/toggle Services", "Access: guards, DLP, skills, CLIs", "Reset defaults"],
    },
  ],
  shortcuts: [
    { keys: "Ctrl/Cmd+K", action: "Open/close Settings" },
    { keys: "F / Ctrl+Shift+F", action: "Maximize active tab (Alt+F terrain)" },
    { keys: "Ctrl/Cmd+S", action: "Save active document" },
    { keys: "Esc", action: "Exit fullscreen, drawer, dock, or tab" },
    { keys: "Enter", action: "Send chat message (Shift+Enter newline)" },
  ],
  quick_tasks: [
    {
      goal: "Switch model or Custom API gateway",
      how: "Top Bar → Model → pick model or open Gateway / Custom API → Switch & rotate.",
    },
    {
      goal: "Rotate epoch manually",
      how: "Top Bar → Model → Epoch rotation → Rotate epoch (or Quick Rotate on Home when due).",
    },
    {
      goal: "Search memory or log a Pilot Log entry",
      how: "Left Dock → Memory (or Open Pilot Log on Home) to search FTS5 memory or add an entry.",
    },
    {
      goal: "Review or approve reflection diffs",
      how: "Right Rail → Artefacts → inspect patch → Approve or Reject.",
    },
    {
      goal: "Install or sync team tools and share a tool",
      how: "Right Rail → Workbenches → + Add workbench or Team sync & Share.",
    },
    {
      goal: "Create and approve a new tool",
      how: "Ask EVI or Workbenches → Create tool → test & approve in Artefacts.",
    },
    {
      goal: "Run a skill at ~0 LLM tokens",
      how: "Right Rail → Workbenches → pick a skill → run directly.",
    },
    {
      goal: "Approve, answer, or stop a worker",
      how: "Right Rail → Sortie → Approve, Resume, or Kill.",
    },
    {
      goal: "Connect services or adjust node protections",
      how: "Top Bar → Connect services → choose Confluence, Jira, Rocket.Chat or another service → save → Test connection. Enter tokens only in the form. For protections: Settings (Ctrl+K) → Access.",
    },
  ],
});
