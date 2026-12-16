<div align="center">
  <img src="assets/mythweave.svg" alt="Mythweave icon" width="72" height="72" />
  <h1>Mythweave</h1>
  <p>A quiet, offline-first desktop studio for long-form fiction, worldbuilding, and story continuity.</p>
</div>

---

Mythweave keeps your manuscript, characters, lore, timeline, and continuity checks in a single local SQLite database on your machine. No cloud accounts, no telemetry, and no AI rewriting your prose—just structured tools to help complex stories hold together.

## What's inside

### Writing Studio
- **Chapters & scenes**: Organize your draft in a collapsible outline with open scene tabs, daily word goals, and focus mode (`Esc` to exit).
- **Recovery-first editor**: Built on TipTap. Every keystroke stages a recovery copy before autosaving to the manuscript, with manual checkpoints and snapshot restore.
- **Inline lore & scene links**: Reference characters, locations, or other scenes right inside your prose and jump back via automatic backlinks.
- **Clean exports**: Export a single chapter or the full manuscript to Markdown (`.md`), plain text (`.txt`), or self-contained escaped HTML (`.html`).

### World Bible & Graph Explorer
- **Typed entries**: Track characters, locations, factions, events, world rules, objects, cultures, religions, and research lore—complete with tags, canon status, and full edit history.
- **Layered relationships**: Record directed or undirected connections along with public perception, underlying truth, character beliefs, and date ranges.
- **Interactive graph**: Explore recent entries or expand a 2-hop neighborhood around any node with Cytoscape.

### Narrative Intelligence
- **Timeline & constraints**: Support exact, approximate, ranged, relative, and unknown dates alongside `before`, `during`, and minimum-age rules.
- **Knowledge ledger**: Track what is true, what the audience knows, and what each character believes at any point in the story—and flag premature knowledge leaks.
- **Threads & payoffs**: Map clues, mysteries, revelations, payoffs, character arcs, and themes, then run deterministic continuity checks and 4-hop impact traces.

### Themes & Comfort
- **10 built-in themes**: 7 dark (*Canopy, Obsidian, Slate, Dusk, Ocean, Ember, Rosewood*) and 3 light (*Paper, Vellum, Ivory*), plus a custom accent color picker and optional mechanical click sounds.

---

## Requirements

- **OS**: Windows 10/11 (primary packaging target)
- **Node.js**: v20 or later
- **Native build tools** *(only if prebuilt `better-sqlite3` binaries aren't available)*: Python 3 and Visual Studio C++ Build Tools

---

## Getting Started

```powershell
git clone https://github.com/UndefinedBlastro/Mythweave.git
cd Mythweave
npm install
npm run dev
```

### Useful scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Prepares `better-sqlite3` for Electron, starts Vite, and launches the desktop app |
| `npm start` | Launches Electron against the built renderer (`dist/`) |
| `npm test` | Runs the Vitest suite (database, World Bible, narrative, writing, IPC, and UI tests) |
| `npm run build:renderer` | Builds the production Vite bundle into `dist/` |
| `npm run build` | Builds the renderer and packages the Windows installer + portable `.exe` into `release/` |
| `npm run rebuild:native` | Forces a native rebuild of `better-sqlite3` for Electron |

> [!NOTE]
> `npm test` runs Vitest through Electron's Node runtime (`ELECTRON_RUN_AS_NODE=1` via `scripts/run-tests.cjs`), so you don't need to rebuild `better-sqlite3` back and forth between Electron and system Node.

---

## Project Structure

```text
├── electron/
│   ├── main.js               # Window lifecycle, CSP, navigation guards, backup restore
│   ├── preload.js            # Frozen contextBridge API
│   └── services/
│       ├── database.js       # SQLite WAL setup & schema migrations
│       ├── ipc.js            # Zod-validated IPC handlers & error normalization
│       ├── worldBible.js     # Entities, tags, history, relationships
│       ├── narrative.js      # Timeline, knowledge, threads, continuity & impact
│       └── writing.js        # Chapters, scenes, recovery, snapshots, exports
├── src/renderer/ui/
│   ├── App.jsx               # Shell, project overview, navigation, settings
│   ├── WritingStudio.jsx     # Rich-text editor, outliner, lore inspector
│   ├── WorldBible.jsx        # Knowledge base & relationship editor
│   ├── NarrativeStudio.jsx   # Timeline, knowledge, arcs, continuity inspector
│   ├── GraphExplorer.jsx     # Cytoscape neighborhood explorer
│   ├── tokens.css            # Design tokens & 10 light/dark themes
│   └── components/           # Shared Modal, ConfirmDialog, PromptDialog, formatters
├── docs/
│   ├── database-schema.md    # Normalized SQLite schema & migration notes
│   └── writing-studio.md     # Recovery & export architecture notes
└── tests/                    # Automated backend, IPC, and React Testing Library tests
```

---

## Privacy, Storage & Backups

Your stories never leave your computer:

- **Storage**: All data lives in `mythweave.sqlite` inside Electron's per-user `userData` directory (WAL journaling + foreign keys enabled).
- **Sandboxing**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict navigation/popup blocking, and Zod validation on every IPC payload. See [SECURITY.md](SECURITY.md) for the full security model.
- **Backups**: Create online SQLite backups from **Settings** or the sidebar. Restoring a backup checks SQLite integrity and schema version, saves a local `pre-restore-*.sqlite` safety copy first, and restarts the app.
- **Encryption note**: Local SQLite databases and exported backups are unencrypted files on disk—use OS disk encryption (e.g., BitLocker) if you need encryption at rest.

---

## Troubleshooting

- **`better-sqlite3` fails to install or load**: Make sure Visual Studio C++ Build Tools and Python 3 are installed, then run `npm run rebuild:native`.
- **Backup or recovery issues**: Always keep a copy of your existing `mythweave.sqlite` before manually replacing files in `userData`.
- **Database sanity check**: Use **Check database** in the sidebar or Settings to run SQLite's `integrity_check`.
