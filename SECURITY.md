# Security notes

- Renderer process: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
- Preload exposes narrow project, World Bible, narrative, writing, backup, integrity, and app-version operations; renderer code does not receive filesystem or database handles.
- IPC write payloads are checked with Zod. Project IDs are UUID-validated.
- Navigation outside bundled files (and the explicit development origin) and all popup windows are denied.
- All renderer permission requests and checks are denied.
- CSP disallows remote scripts, remote connections in production, objects, and base URL changes.
- Story text is treated as data; no story content is evaluated or loaded as executable code.
- Manuscript export requires a user-selected destination. Exported HTML escapes authored text and only accepts http, https, and mailto links; its inline CSS is self-contained and restricted by a document CSP.
- Backup restore only accepts a user-selected SQLite file, checks its SQLite integrity and Mythweave schema version before prompting to replace the active database, and keeps a pre-restore safety copy in the app data folder. Restoring restarts the app.
- No telemetry, analytics, AI service, updater, or background network request is configured.
- Local SQLite and exported backups are not encrypted by this app. Device compromise and OS-level access are outside its protection boundary.
