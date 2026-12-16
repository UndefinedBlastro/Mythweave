# Database schema (Phase 1–2)

Mythweave stores data in a SQLite database under Electron's `userData` directory. `schema_migrations` records applied schema versions. Migrations run in a transaction when the database opens. SQLite foreign keys are enabled, the database uses WAL journaling, and writes have a bounded busy timeout. Version 3 adds narrative intelligence tables alongside the Phase 1–2 tables below.

## Tables

Migration 4 adds the writing studio's relational structure:

- `chapters`: ordered, project-scoped chapter metadata and status.
- `scenes`: ordered chapter content stored as validated TipTap JSON, with word/character counts, status, and revision note.
- `scene_recovery`: one staged recovery copy per scene, separate from canonical manuscript content.
- `draft_snapshots`: immutable scene content checkpoints used for local draft history.
- `scene_entity_refs` and `scene_scene_refs`: structured references counted by occurrence and scoped to one project; entity refs support lore backlinks.
- `scene_dependencies`: explicit prerequisite, consequence, and parallel links between scenes.
- `project_writing_goals`: per-project daily goal and progress.

Autosave stages a recovery copy before it updates canonical content. Manual saves and periodic autosave checkpoints preserve prior content. Markdown/TXT/HTML export is rendered from the structured editor document; renderer content is never executed.

- `projects`: isolated project metadata and lifecycle state. Projects are soft-archived through `deleted_at`; project IDs are UUIDs.
- `entities`: project-scoped narrative entries with a constrained type, canonical status, summary, JSON detail map, and timestamps. The current type set is character, location, faction, lore, event, world rule, object, culture, and religion. A partial case-insensitive unique index prevents duplicate active names for one type within a project.
- `relationships`: separate records for directed or undirected connections. A record can store description, public perception, underlying truth, character beliefs, intensity, and an optional date range. Composite foreign keys enforce that both endpoints belong to the relationship's project.
- `tags`: project-scoped named tags.
- `entity_tags`: many-to-many links between entries and tags. Composite foreign keys keep both sides in the same project.
- `entity_history`: immutable JSON snapshots captured before an existing entry is updated.
- `narrative_events`: project-scoped dated, approximate, ranged, relative, or undated story events. Numeric `date_order` values are comparable positions in the writer's chosen calendar units. `date_label` preserves the human-readable calendar notation.
- `event_participants`: normalized event-to-entity participation records used for timeline context and knowledge-leak checks.
- `chronology_constraints`: explicit before, during, and minimum-character-age requirements. A writer can mark a constraint intentional; checks report it but do not alter dates.
- `knowledge_claims`: subject/predicate/value claims with provenance, confidence, truth/account state, time period, related entities, and an audience reveal event.
- `claim_entities`: normalized links from claims to subject and related entities.
- `knowledge_states`: character-specific knows, believes, suspects, misunderstands, conceals, false-belief, and public-acceptance records with an acquisition event and approved exception text.
- `narrative_threads`: clues, mysteries, revelations, payoffs, arcs, themes, and motifs, including interpretation, explanation, status, earliest reveal, intentional ambiguity, optional status, and future-installment flag.
- `thread_links`: directed semantic links such as reinforces, reveals, pays off, depends on, parallels, and contradicts.
- `thread_entities` and `thread_events`: links from narrative threads to world entities and timeline appearances.
- `arc_states`: character arc turning points with prior belief, challenge, choice, cost, change, and unresolved remainder.

Entity `details_json` is a bounded, validated map of short text, finite numbers, booleans, and text arrays. It carries type-specific fields while core identity, type, status, and cross-entity links remain relational. The renderer treats all narrative content as data.

## Query limits and deletion

World Bible search returns up to 500 entries. Relationship lists return up to 1,000 records. The default graph view includes at most 60 recently updated entries. Focusing a graph node traverses up to two relationship hops and returns at most 150 nodes; the edge query returns at most 500 records. Knowledge claims and thread lists return at most 500 records. Entity and relationship deletion in the interface is soft deletion. Foreign keys prevent cross-project links and cascade if a project is physically removed by a future maintenance operation.

Timeline ordering is intentionally project-defined: numeric order is a comparison value, not a universal calendar date. Missing order produces a note instead of an invented chronology. Knowledge inspection only filters states when both the selected story point and acquisition event have comparable numeric order. Events with unknown order remain editorially uncertain. Knowledge-leak checks use recorded event participation as the current appearance model; scenes are not yet implemented.

## Backups

The backup command uses SQLite's online backup API after asking the writer to choose a destination. It backs up the complete database, including all projects, tags, relations, and history. Backups are plain SQLite files and are not encrypted by Mythweave.
