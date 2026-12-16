# Mythweave — Narrative Operating System

Mythweave is a local-first desktop writing and worldbuilding workspace. Phases 1–6 are implemented in this repository, including local projects, World Bible, narrative analysis, scene drafting, continuity checks, database backup and recovery, and accessibility and security hardening.

## Requirements

- Windows 10/11 (initial packaging target)
- Node.js 20 or later and npm
- Python 3 and Visual Studio C++ build tools may be needed by `better-sqlite3` if a compatible prebuilt binary is unavailable

## Run locally

```powershell
npm install
npm run dev
```

The database is created under Electron's per-user application data directory. It is never placed in the source checkout by default. `npm run build:renderer` builds the renderer; `npm run build` builds and packages the Windows application. `npm test` runs the automated tests. `npm run dev` and `npm run start` rebuild the addon for Electron before launching the desktop app. After a dev or packaging run, use `npm rebuild better-sqlite3` to switch the addon back to Node's ABI before running the test suite.

Installing dependencies and building the Windows installer require internet access to the npm registry and Electron Builder's binary downloads. This is build-time/package-manager traffic only. The installed app has no update checker, telemetry, remote assets, or runtime network service.

## Privacy and security model

Story data stays in a local SQLite database. The renderer has no Node integration and receives only the small API defined by `electron/preload.js`. Electron uses context isolation, sandboxing, and web security. IPC inputs are validated before database writes; the renderer cannot select arbitrary database paths. Backup creation uses Electron's save dialog and SQLite's online backup API. The app does not add analytics, telemetry, AI calls, or background network features. Development mode uses Vite's localhost server; production loads bundled files.

Local storage is subject to the current operating-system account's permissions and the security of the device. Malware or another process running as the same user may access local files. Backups are unencrypted SQLite files; choose a trusted destination and use operating-system or volume encryption where needed. Closing the app flushes SQLite, and WAL mode supports crash recovery. If a database is damaged, preserve a copy before recovery and use a recent backup; the in-app integrity check reports SQLite's integrity result.

## Current implementation and next phases

Phases 1?4 are implemented: project management, World Bible tools, narrative intelligence, and a local chapter/scene writing studio. Projects are isolated in the local database. The World Bible includes typed records for characters, locations, factions, events, world rules, objects, cultures, religions, and lore; searchable names, summaries and details; project tags; edit snapshots; and described, directed or undirected relationships. The graph explorer uses Cytoscape and opens a bounded recent view or a selected node's depth-limited neighborhood.

The narrative studio now includes timeline events with exact, approximate, ranged, relative, and unknown dates; explicit before/during/minimum-age constraints; rule-based chronology checks; knowledge claims with provenance and confidence; character knowledge states; audience reveal points; clues, mysteries, revelations, payoffs, arcs, themes, and motifs; directed thread links; character turning points; and a continuity report for chronology, knowledge leaks, and incomplete payoff paths. The knowledge inspector filters character knowledge and audience reveals at a selected timeline event. Event participants provide the pre-scene basis for knowledge-leak checks; scene-level checks will arrive with the writing studio.

The schema uses migrations and normalized tables for projects, entities, relationships, tags, event participants and chronology constraints, knowledge claims and states, narrative threads and links, and arc milestones. See [docs/database-schema.md](docs/database-schema.md). Automated tests cover migrations, CRUD constraints, project isolation, tags, relationship endpoints, chronology contradictions, point-in-time knowledge inspection, knowledge leaks, and clue/payoff checks.

The writing studio provides rich-text chapter and scene drafting, recovery-first autosave, snapshots, structured lore references and backlinks, scene dependencies, counts, daily goals, find/replace, focus mode, and Markdown/TXT/HTML export. Database backups can be restored after SQLite integrity and schema-version validation; a pre-restore copy is retained locally. Narrative rule checks are deterministic editorial aids and do not resolve or rewrite canon.

## Troubleshooting

- If `better-sqlite3` fails to install, install the Windows C++ build tools and rerun `npm install`.
- If Electron fails to launch after a Node update, run `npm install` again to rebuild native dependencies.
- Do not delete the application data directory to troubleshoot if it contains the only copy of a project. Create a backup first.
