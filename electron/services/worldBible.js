const { randomUUID } = require('node:crypto');
const { z } = require('zod');

const TYPES = ['character', 'location', 'faction', 'lore', 'event', 'world_rule', 'object', 'culture', 'religion'];
const detailValue = z.union([z.string().max(20000), z.number().finite(), z.boolean(), z.array(z.string().max(2000)).max(200)]);

const entityInput = z.object({
  projectId: z.string().uuid(),
  id: z.string().uuid().optional(),
  type: z.enum(TYPES),
  name: z.string().trim().min(1, 'Name is required.').max(180),
  summary: z.string().max(2000).default(''),
  canonStatus: z.enum(['canon', 'provisional', 'rumor', 'deprecated']).default('canon'),
  details: z.record(z.string().max(100), detailValue).default({}),
  tags: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
}).strict();

const relationshipInput = z.object({
  projectId: z.string().uuid(),
  id: z.string().uuid().optional(),
  sourceId: z.string().uuid(),
  targetId: z.string().uuid(),
  type: z.string().trim().min(1, 'Connection type is required.').max(80),
  directed: z.boolean().default(true),
  description: z.string().max(4000).default(''),
  publicPerception: z.string().max(2000).default(''),
  underlyingTruth: z.string().max(4000).default(''),
  beliefs: z.record(z.string().max(2000)).default({}),
  intensity: z.number().int().min(1).max(5).nullable().default(null),
  startDate: z.string().max(80).default(''),
  endDate: z.string().max(80).default(''),
}).strict().superRefine((v, ctx) => {
  if (v.sourceId === v.targetId) {
    ctx.addIssue({ code: 'custom', message: 'An entry cannot connect to itself.', path: ['targetId'] });
  }
  if (v.startDate && v.endDate && v.endDate < v.startDate) {
    ctx.addIssue({ code: 'custom', message: 'End date cannot be earlier than start date.', path: ['endDate'] });
  }
});

function decode(row) {
  if (!row) return null;
  return {
    ...row,
    details: JSON.parse(row.details_json),
    tags: row.tags ? row.tags.split('\u001f') : [],
  };
}

function dedupeCaseInsensitive(items) {
  const seen = new Set();
  const out = [];
  for (const raw of items) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function createWorldBible(db) {
  const projectExists = db.prepare('SELECT 1 FROM projects WHERE id=? AND deleted_at IS NULL');

  const list = ({ projectId, type, search, tagId, archivedOnly = false }) => {
    const clauses = ['e.project_id=@projectId', archivedOnly ? 'e.deleted_at IS NOT NULL' : 'e.deleted_at IS NULL'];
    const params = { projectId };
    if (type) {
      clauses.push('e.type=@type');
      params.type = type;
    }
    if (search) {
      clauses.push("(e.name LIKE @query ESCAPE '\\' OR e.summary LIKE @query ESCAPE '\\' OR e.details_json LIKE @query ESCAPE '\\')");
      params.query = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    }
    if (tagId) {
      clauses.push('EXISTS(SELECT 1 FROM entity_tags et WHERE et.entity_id=e.id AND et.project_id=e.project_id AND et.tag_id=@tagId)');
      params.tagId = tagId;
    }
    return db
      .prepare(
        `SELECT e.*, (SELECT group_concat(t.name,char(31)) FROM entity_tags et JOIN tags t ON t.id=et.tag_id AND t.project_id=et.project_id WHERE et.entity_id=e.id AND et.project_id=e.project_id) AS tags FROM entities e WHERE ${clauses.join(' AND ')} ORDER BY e.updated_at DESC LIMIT 500`,
      )
      .all(params)
      .map(decode);
  };

  const save = (raw) => {
    const input = entityInput.parse(raw);
    if (!projectExists.get(input.projectId)) throw new Error('Project not found');
    const id = input.id || randomUUID();

    const saveTx = db.transaction(() => {
      const existing = db.prepare('SELECT * FROM entities WHERE id=? AND project_id=? AND deleted_at IS NULL').get(id, input.projectId);
      if (input.id && !existing) throw new Error('Entity not found in this project');

      const duplicate = db
        .prepare('SELECT id FROM entities WHERE project_id=? AND type=? AND name=? COLLATE NOCASE AND deleted_at IS NULL AND id<>?')
        .get(input.projectId, input.type, input.name, id);
      if (duplicate) {
        throw new Error(`An active ${input.type.replace('_', ' ')} named “${input.name}” already exists in this project.`);
      }

      if (existing) {
        db.prepare('INSERT INTO entity_history(id,project_id,entity_id,snapshot_json) VALUES (?,?,?,?)').run(
          randomUUID(),
          input.projectId,
          id,
          JSON.stringify(decode(existing)),
        );
      }

      db.prepare(
        `INSERT INTO entities(id,project_id,type,name,summary,details_json,canon_status) VALUES (@id,@projectId,@type,@name,@summary,@details,@canonStatus)
        ON CONFLICT(id) DO UPDATE SET type=excluded.type,name=excluded.name,summary=excluded.summary,details_json=excluded.details_json,canon_status=excluded.canon_status,updated_at=datetime('now')`,
      ).run({ ...input, id, details: JSON.stringify(input.details) });

      db.prepare('DELETE FROM entity_tags WHERE entity_id=? AND project_id=?').run(id, input.projectId);
      for (const name of dedupeCaseInsensitive(input.tags)) {
        const tagId = db.prepare('SELECT id FROM tags WHERE project_id=? AND name=? COLLATE NOCASE').get(input.projectId, name)?.id || randomUUID();
        db.prepare('INSERT OR IGNORE INTO tags(id,project_id,name) VALUES (?,?,?)').run(tagId, input.projectId, name);
        db.prepare('INSERT INTO entity_tags(project_id,entity_id,tag_id) VALUES (?,?,?)').run(input.projectId, id, tagId);
      }

      return db
        .prepare(
          `SELECT e.*, (SELECT group_concat(t.name,char(31)) FROM entity_tags et JOIN tags t ON t.id=et.tag_id AND t.project_id=et.project_id WHERE et.entity_id=e.id AND et.project_id=e.project_id) AS tags FROM entities e WHERE e.id=? AND e.project_id=?`,
        )
        .get(id, input.projectId);
    });

    return decode(saveTx());
  };

  const archive = ({ projectId, id }) => {
    const parsed = z.object({ projectId: z.string().uuid(), id: z.string().uuid() }).strict().parse({ projectId, id });
    const result = db
      .prepare("UPDATE entities SET deleted_at=datetime('now'),updated_at=datetime('now') WHERE id=? AND project_id=? AND deleted_at IS NULL")
      .run(parsed.id, parsed.projectId);
    if (!result.changes) throw new Error('Entity not found in this project');
    return { archived: true };
  };

  const restore = (raw) => {
    const parsed = z.object({ projectId: z.string().uuid(), id: z.string().uuid() }).strict().parse(raw);
    const target = db.prepare('SELECT id,type,name FROM entities WHERE id=? AND project_id=? AND deleted_at IS NOT NULL').get(parsed.id, parsed.projectId);
    if (!target) throw new Error('Archived entry not found in this project');
    const conflict = db
      .prepare('SELECT id FROM entities WHERE project_id=? AND type=? AND name=? COLLATE NOCASE AND deleted_at IS NULL AND id<>?')
      .get(parsed.projectId, target.type, target.name, target.id);
    if (conflict) {
      throw new Error(`An active ${target.type.replace('_', ' ')} named “${target.name}” already exists. Rename it before restoring.`);
    }
    db.prepare("UPDATE entities SET deleted_at=NULL,updated_at=datetime('now') WHERE id=? AND project_id=?").run(parsed.id, parsed.projectId);
    return { restored: true };
  };

  const saveRelationship = (raw) => {
    const input = relationshipInput.parse(raw);
    if (!projectExists.get(input.projectId)) throw new Error('Project not found');
    const endpoints = db
      .prepare('SELECT count(*) AS n FROM entities WHERE project_id=? AND deleted_at IS NULL AND id IN (?,?)')
      .get(input.projectId, input.sourceId, input.targetId).n;
    if (endpoints !== 2) throw new Error('Both relationship endpoints must be active entities in this project');

    const id = input.id || randomUUID();
    if (input.id && !db.prepare('SELECT 1 FROM relationships WHERE id=? AND project_id=? AND deleted_at IS NULL').get(id, input.projectId)) {
      throw new Error('Relationship not found in this project');
    }

    db.prepare(
      `INSERT INTO relationships(id,project_id,source_id,target_id,type,directed,description,public_perception,underlying_truth,beliefs_json,intensity,start_date,end_date) VALUES (@id,@projectId,@sourceId,@targetId,@type,@directed,@description,@publicPerception,@underlyingTruth,@beliefs,@intensity,@startDate,@endDate)
      ON CONFLICT(id) DO UPDATE SET type=excluded.type,directed=excluded.directed,description=excluded.description,public_perception=excluded.public_perception,underlying_truth=excluded.underlying_truth,beliefs_json=excluded.beliefs_json,intensity=excluded.intensity,start_date=excluded.start_date,end_date=excluded.end_date,updated_at=datetime('now')`,
    ).run({
      ...input,
      id,
      directed: Number(input.directed),
      beliefs: JSON.stringify(input.beliefs),
      startDate: input.startDate || null,
      endDate: input.endDate || null,
    });
    const saved = db.prepare('SELECT * FROM relationships WHERE id=?').get(id);
    return { ...saved, directed: Boolean(saved.directed), beliefs: JSON.parse(saved.beliefs_json) };
  };

  const listRelationships = (raw) => {
    const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(raw);
    return db
      .prepare('SELECT * FROM relationships WHERE project_id=? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1000')
      .all(projectId)
      .map((r) => ({ ...r, directed: Boolean(r.directed), beliefs: JSON.parse(r.beliefs_json) }));
  };

  const removeRelationship = (raw) => {
    const { projectId, id } = z.object({ projectId: z.string().uuid(), id: z.string().uuid() }).strict().parse(raw);
    const result = db.prepare("UPDATE relationships SET deleted_at=datetime('now') WHERE id=? AND project_id=? AND deleted_at IS NULL").run(id, projectId);
    if (!result.changes) throw new Error('Relationship not found');
    return { deleted: true };
  };

  const tags = (raw) => {
    const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(raw);
    return db
      .prepare(
        'SELECT t.id,t.name,t.color,count(e.id) AS entity_count FROM tags t LEFT JOIN entity_tags et ON et.tag_id=t.id AND et.project_id=t.project_id LEFT JOIN entities e ON e.id=et.entity_id AND e.project_id=et.project_id AND e.deleted_at IS NULL WHERE t.project_id=? GROUP BY t.id HAVING entity_count > 0 ORDER BY t.name COLLATE NOCASE',
      )
      .all(projectId);
  };

  const history = (raw) => {
    const { projectId, id } = z.object({ projectId: z.string().uuid(), id: z.string().uuid() }).strict().parse(raw);
    return db
      .prepare('SELECT id,snapshot_json,created_at FROM entity_history WHERE project_id=? AND entity_id=? ORDER BY created_at DESC LIMIT 100')
      .all(projectId, id)
      .map((h) => ({ ...h, snapshot: JSON.parse(h.snapshot_json) }));
  };

  return { list, save, archive, restore, saveRelationship, listRelationships, removeRelationship, tags, history };
}

module.exports = { createWorldBible, entityInput, relationshipInput, TYPES };
