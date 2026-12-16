# Mythweave writing studio — Phase 4

Phase 4 adds a local writing workspace with chapter and scene organization, rich-text editing through bundled TipTap extensions, title/summary/status/revision metadata, word and character counts, daily writing goals, and focus mode. The renderer is served only from bundled resources in production; editor content is stored as validated TipTap JSON in SQLite.

Each editor change is staged as a recovery copy before the canonical manuscript autosaves. Unfinished recovery copies appear on reopening; the studio loads the recovered text in the editor and offers explicit restore or discard actions. Manual saves and periodic autosave checkpoints preserve prior draft content. Lore references are structured inline nodes with per-scene counts and World Bible backlinks. Scene dependencies can be recorded. Export opens a user-selected save dialog and writes Markdown, plain text, or self-contained HTML; HTML text and link attributes are escaped and unsafe protocols are rejected.

Run `npm run build:renderer` for the renderer build and `npm test` for automated tests. Electron packaging is performed with `npm run build`. The manuscript feature has no DOCX export, tracked multi-user history, or independent multi-pane editor; daily word progress counts positive word-count additions during each save and does not attempt to infer typed versus pasted text.
