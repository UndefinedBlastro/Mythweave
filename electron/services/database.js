const Database = require('better-sqlite3');

const MIGRATIONS = [{ version: 1, sql: `
CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS projects (
 id TEXT PRIMARY KEY, title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120), description TEXT NOT NULL DEFAULT '', genre TEXT NOT NULL DEFAULT '', format TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','completed','archived')),
 created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS projects_updated_idx ON projects(updated_at DESC) WHERE deleted_at IS NULL;
` }, { version: 2, sql: `
CREATE TABLE IF NOT EXISTS entities (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 type TEXT NOT NULL CHECK(type IN ('character','location','faction','lore','event','world_rule','object','culture','religion')),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 180), summary TEXT NOT NULL DEFAULT '', details_json TEXT NOT NULL DEFAULT '{}',
 canon_status TEXT NOT NULL DEFAULT 'canon' CHECK(canon_status IN ('canon','provisional','rumor','deprecated')),
 created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT,
 UNIQUE(id, project_id)
);
CREATE INDEX IF NOT EXISTS entities_project_type_idx ON entities(project_id,type,name) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS entities_project_updated_idx ON entities(project_id,updated_at DESC) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS entities_project_type_name_unique ON entities(project_id,type,name COLLATE NOCASE) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS relationships (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 source_id TEXT NOT NULL, target_id TEXT NOT NULL, type TEXT NOT NULL CHECK(length(type) BETWEEN 1 AND 80),
 directed INTEGER NOT NULL DEFAULT 1 CHECK(directed IN (0,1)), description TEXT NOT NULL DEFAULT '',
 public_perception TEXT NOT NULL DEFAULT '', underlying_truth TEXT NOT NULL DEFAULT '', beliefs_json TEXT NOT NULL DEFAULT '{}',
 intensity INTEGER CHECK(intensity IS NULL OR intensity BETWEEN 1 AND 5), start_date TEXT, end_date TEXT,
 created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT,
 FOREIGN KEY(source_id,project_id) REFERENCES entities(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(target_id,project_id) REFERENCES entities(id,project_id) ON DELETE CASCADE,
 CHECK(source_id <> target_id), UNIQUE(id,project_id)
);
CREATE INDEX IF NOT EXISTS relationships_source_idx ON relationships(project_id,source_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS relationships_target_idx ON relationships(project_id,target_id) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS tags (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60), color TEXT NOT NULL DEFAULT '#9b8152', UNIQUE(project_id,name), UNIQUE(id,project_id));
CREATE TABLE IF NOT EXISTS entity_tags (
 project_id TEXT NOT NULL, entity_id TEXT NOT NULL, tag_id TEXT NOT NULL,
 PRIMARY KEY(entity_id,tag_id),
 FOREIGN KEY(entity_id,project_id) REFERENCES entities(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(tag_id,project_id) REFERENCES tags(id,project_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS entity_tags_tag_idx ON entity_tags(project_id,tag_id);
CREATE TABLE IF NOT EXISTS entity_history (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL, entity_id TEXT NOT NULL, snapshot_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 FOREIGN KEY(entity_id,project_id) REFERENCES entities(id,project_id) ON DELETE CASCADE
);
` }, { version: 3, sql: `
CREATE TABLE IF NOT EXISTS narrative_events (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 180), description TEXT NOT NULL DEFAULT '',
 date_kind TEXT NOT NULL DEFAULT 'unknown' CHECK(date_kind IN ('exact','approximate','range','unknown','relative')),
 date_label TEXT NOT NULL DEFAULT '', date_order REAL, range_end REAL, certainty TEXT NOT NULL DEFAULT 'confirmed' CHECK(certainty IN ('confirmed','probable','uncertain','disputed')),
 scale TEXT NOT NULL DEFAULT 'main_plot' CHECK(scale IN ('world','civilization','political','biography','main_plot','arc','chapter_scene')),
 entity_id TEXT, status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','canon','tentative','archived')),
 created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT,
 UNIQUE(id,project_id), CHECK(range_end IS NULL OR date_order IS NULL OR range_end>=date_order),
 FOREIGN KEY(entity_id,project_id) REFERENCES entities(id,project_id)
);
CREATE INDEX IF NOT EXISTS events_project_order_idx ON narrative_events(project_id,date_order) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS event_participants (
 project_id TEXT NOT NULL, event_id TEXT NOT NULL, entity_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'participant',
 PRIMARY KEY(event_id,entity_id),
 FOREIGN KEY(event_id,project_id) REFERENCES narrative_events(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(entity_id,project_id) REFERENCES entities(id,project_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS chronology_constraints (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('before','during','age_at_least')),
 event_id TEXT NOT NULL, reference_event_id TEXT, character_id TEXT, minimum_age REAL,
 birth_order REAL, explanation TEXT NOT NULL DEFAULT '', intentional INTEGER NOT NULL DEFAULT 0 CHECK(intentional IN (0,1)),
 FOREIGN KEY(event_id,project_id) REFERENCES narrative_events(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(reference_event_id,project_id) REFERENCES narrative_events(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(character_id,project_id) REFERENCES entities(id,project_id) ON DELETE CASCADE,
 CHECK((kind='before' AND reference_event_id IS NOT NULL) OR kind<>'before'),
 CHECK((kind='during' AND reference_event_id IS NOT NULL) OR kind<>'during'),
 CHECK((kind='age_at_least' AND character_id IS NOT NULL AND minimum_age IS NOT NULL AND birth_order IS NOT NULL) OR kind<>'age_at_least'),
 UNIQUE(id,project_id)
);
CREATE TABLE IF NOT EXISTS knowledge_claims (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 subject TEXT NOT NULL CHECK(length(subject) BETWEEN 1 AND 180), predicate TEXT NOT NULL CHECK(length(predicate) BETWEEN 1 AND 180),
 value TEXT NOT NULL DEFAULT '', provenance TEXT NOT NULL DEFAULT '', confidence REAL CHECK(confidence IS NULL OR confidence BETWEEN 0 AND 1),
 truth_state TEXT NOT NULL DEFAULT 'author_fact' CHECK(truth_state IN ('objective_fact','author_fact','public_account','false_belief','rumor','disputed_account','author_hypothesis','unresolved_mystery')),
 time_period TEXT NOT NULL DEFAULT '', audience_event_id TEXT, audience_note TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT,
 UNIQUE(id,project_id), FOREIGN KEY(audience_event_id,project_id) REFERENCES narrative_events(id,project_id)
);
CREATE INDEX IF NOT EXISTS claims_project_state_idx ON knowledge_claims(project_id,truth_state) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS claim_entities (
 project_id TEXT NOT NULL, claim_id TEXT NOT NULL, entity_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'related' CHECK(role IN ('subject','related')),
 PRIMARY KEY(claim_id,entity_id,role),
 FOREIGN KEY(claim_id,project_id) REFERENCES knowledge_claims(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(entity_id,project_id) REFERENCES entities(id,project_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS knowledge_states (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL, claim_id TEXT NOT NULL, character_id TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('knows','believes','suspects','misunderstands','conceals','falsely_believes','publicly_accepts')),
 acquired_event_id TEXT, note TEXT NOT NULL DEFAULT '', approved_exception TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 FOREIGN KEY(claim_id,project_id) REFERENCES knowledge_claims(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(character_id,project_id) REFERENCES entities(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(acquired_event_id,project_id) REFERENCES narrative_events(id,project_id),
 UNIQUE(claim_id,character_id,state)
);
CREATE TABLE IF NOT EXISTS narrative_threads (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 type TEXT NOT NULL CHECK(type IN ('clue','mystery','revelation','payoff','arc','theme','motif')),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 180), description TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'idea' CHECK(status IN ('idea','planned','planted','reinforced','revealed','paid_off','abandoned','unresolved')),
 explanation TEXT NOT NULL DEFAULT '', intended_interpretation TEXT NOT NULL DEFAULT '', alternative_interpretation TEXT NOT NULL DEFAULT '',
 earliest_reveal_event_id TEXT, first_appearance_event_id TEXT, optional INTEGER NOT NULL DEFAULT 0 CHECK(optional IN (0,1)),
 intentional_ambiguity INTEGER NOT NULL DEFAULT 0 CHECK(intentional_ambiguity IN (0,1)), future_installment INTEGER NOT NULL DEFAULT 0 CHECK(future_installment IN (0,1)),
 confidence REAL CHECK(confidence IS NULL OR confidence BETWEEN 0 AND 1), notes TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT,
 UNIQUE(id,project_id), FOREIGN KEY(earliest_reveal_event_id,project_id) REFERENCES narrative_events(id,project_id),
 FOREIGN KEY(first_appearance_event_id,project_id) REFERENCES narrative_events(id,project_id)
);
CREATE INDEX IF NOT EXISTS threads_project_type_idx ON narrative_threads(project_id,type,status) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS thread_links (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL, source_thread_id TEXT NOT NULL, target_thread_id TEXT NOT NULL,
 type TEXT NOT NULL CHECK(type IN ('reinforces','raises','reveals','consequence','pays_off','depends_on','parallels','contradicts')),
 description TEXT NOT NULL DEFAULT '', intentional INTEGER NOT NULL DEFAULT 0 CHECK(intentional IN (0,1)),
 FOREIGN KEY(source_thread_id,project_id) REFERENCES narrative_threads(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(target_thread_id,project_id) REFERENCES narrative_threads(id,project_id) ON DELETE CASCADE,
 CHECK(source_thread_id<>target_thread_id), UNIQUE(id,project_id)
);
CREATE INDEX IF NOT EXISTS thread_links_source_idx ON thread_links(project_id,source_thread_id);
CREATE TABLE IF NOT EXISTS thread_entities (
 project_id TEXT NOT NULL, thread_id TEXT NOT NULL, entity_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'related',
 PRIMARY KEY(thread_id,entity_id,role),
 FOREIGN KEY(thread_id,project_id) REFERENCES narrative_threads(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(entity_id,project_id) REFERENCES entities(id,project_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS thread_events (
 project_id TEXT NOT NULL, thread_id TEXT NOT NULL, event_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'appearance',
 PRIMARY KEY(thread_id,event_id,role),
 FOREIGN KEY(thread_id,project_id) REFERENCES narrative_threads(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(event_id,project_id) REFERENCES narrative_events(id,project_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS arc_states (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL, arc_id TEXT NOT NULL, character_id TEXT NOT NULL,
 event_id TEXT, belief_before TEXT NOT NULL DEFAULT '', challenge TEXT NOT NULL DEFAULT '', choice TEXT NOT NULL DEFAULT '',
 cost TEXT NOT NULL DEFAULT '', change TEXT NOT NULL DEFAULT '', unresolved TEXT NOT NULL DEFAULT '',
 FOREIGN KEY(arc_id,project_id) REFERENCES narrative_threads(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(character_id,project_id) REFERENCES entities(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(event_id,project_id) REFERENCES narrative_events(id,project_id),
 UNIQUE(id,project_id)
);
` }, { version: 4, sql: `
CREATE TABLE IF NOT EXISTS chapters (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 180), summary TEXT NOT NULL DEFAULT '',
 position INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('idea','planned','drafting','revising','complete','archived')),
 created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT,
 UNIQUE(id,project_id)
);
CREATE INDEX IF NOT EXISTS chapters_project_position_idx ON chapters(project_id,position) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS scenes (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chapter_id TEXT NOT NULL,
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 180), summary TEXT NOT NULL DEFAULT '',
 content_json TEXT NOT NULL DEFAULT '{"type":"doc","content":[{"type":"paragraph"}]}',
 word_count INTEGER NOT NULL DEFAULT 0 CHECK(word_count>=0), character_count INTEGER NOT NULL DEFAULT 0 CHECK(character_count>=0),
 position INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('idea','planned','drafting','revising','complete','archived')),
 revision_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT,
 UNIQUE(id,project_id), FOREIGN KEY(chapter_id,project_id) REFERENCES chapters(id,project_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS scenes_chapter_position_idx ON scenes(project_id,chapter_id,position) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS scene_recovery (
 scene_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, content_json TEXT NOT NULL, word_count INTEGER NOT NULL DEFAULT 0,
 character_count INTEGER NOT NULL DEFAULT 0, captured_at TEXT NOT NULL DEFAULT (datetime('now')),
 FOREIGN KEY(scene_id,project_id) REFERENCES scenes(id,project_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS draft_snapshots (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL, scene_id TEXT NOT NULL, content_json TEXT NOT NULL,
 word_count INTEGER NOT NULL DEFAULT 0, character_count INTEGER NOT NULL DEFAULT 0, label TEXT NOT NULL DEFAULT 'Autosave checkpoint',
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 FOREIGN KEY(scene_id,project_id) REFERENCES scenes(id,project_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS snapshots_scene_created_idx ON draft_snapshots(project_id,scene_id,created_at DESC);
CREATE TABLE IF NOT EXISTS scene_entity_refs (
 project_id TEXT NOT NULL, scene_id TEXT NOT NULL, entity_id TEXT NOT NULL, occurrences INTEGER NOT NULL DEFAULT 1 CHECK(occurrences>0),
 PRIMARY KEY(scene_id,entity_id),
 FOREIGN KEY(scene_id,project_id) REFERENCES scenes(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(entity_id,project_id) REFERENCES entities(id,project_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS scene_entity_refs_entity_idx ON scene_entity_refs(project_id,entity_id);
CREATE TABLE IF NOT EXISTS scene_scene_refs (
 project_id TEXT NOT NULL, scene_id TEXT NOT NULL, target_scene_id TEXT NOT NULL, occurrences INTEGER NOT NULL DEFAULT 1 CHECK(occurrences>0),
 PRIMARY KEY(scene_id,target_scene_id),
 FOREIGN KEY(scene_id,project_id) REFERENCES scenes(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(target_scene_id,project_id) REFERENCES scenes(id,project_id) ON DELETE CASCADE,
 CHECK(scene_id<>target_scene_id)
);
CREATE INDEX IF NOT EXISTS scene_scene_refs_target_idx ON scene_scene_refs(project_id,target_scene_id);
CREATE TABLE IF NOT EXISTS scene_dependencies (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL, scene_id TEXT NOT NULL, depends_on_scene_id TEXT NOT NULL,
 type TEXT NOT NULL DEFAULT 'prerequisite' CHECK(type IN ('prerequisite','consequence','parallel')),
 description TEXT NOT NULL DEFAULT '', intentional INTEGER NOT NULL DEFAULT 0 CHECK(intentional IN (0,1)),
 FOREIGN KEY(scene_id,project_id) REFERENCES scenes(id,project_id) ON DELETE CASCADE,
 FOREIGN KEY(depends_on_scene_id,project_id) REFERENCES scenes(id,project_id) ON DELETE CASCADE,
 CHECK(scene_id<>depends_on_scene_id), UNIQUE(id,project_id), UNIQUE(scene_id,depends_on_scene_id,type)
);
CREATE INDEX IF NOT EXISTS scene_dependencies_source_idx ON scene_dependencies(project_id,scene_id);
CREATE TABLE IF NOT EXISTS project_writing_goals (
 project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, daily_word_goal INTEGER NOT NULL DEFAULT 500 CHECK(daily_word_goal BETWEEN 0 AND 100000),
 goal_day TEXT NOT NULL DEFAULT '', words_written INTEGER NOT NULL DEFAULT 0 CHECK(words_written>=0), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
` }, { version: 5, sql: `
CREATE INDEX IF NOT EXISTS participants_entity_idx ON event_participants(project_id,entity_id,event_id);
CREATE INDEX IF NOT EXISTS constraints_reference_idx ON chronology_constraints(project_id,reference_event_id);
CREATE INDEX IF NOT EXISTS claim_entities_entity_idx ON claim_entities(project_id,entity_id,claim_id);
CREATE INDEX IF NOT EXISTS knowledge_states_event_idx ON knowledge_states(project_id,acquired_event_id);
CREATE INDEX IF NOT EXISTS thread_entities_entity_idx ON thread_entities(project_id,entity_id,thread_id);
CREATE INDEX IF NOT EXISTS thread_events_event_idx ON thread_events(project_id,event_id,thread_id);
CREATE INDEX IF NOT EXISTS scene_refs_source_idx ON scene_scene_refs(project_id,scene_id,target_scene_id);
CREATE INDEX IF NOT EXISTS scene_dependencies_target_idx ON scene_dependencies(project_id,depends_on_scene_id,scene_id);
` }];

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime(\'now\')))');
  const current = db.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations').get().version;
  for (const migration of MIGRATIONS.filter((m) => m.version > current)) db.transaction(() => { db.exec(migration.sql); db.prepare('INSERT INTO schema_migrations(version) VALUES (?)').run(migration.version); })();
}
function openDatabase(file) {
  const db = new Database(file);
  db.pragma('journal_mode = WAL'); db.pragma('foreign_keys = ON'); db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}
module.exports = { openDatabase, migrate };
