const { randomUUID } = require('node:crypto');
const { z } = require('zod');

const uuid = z.string().uuid();

const chapterInput = z
  .object({
    projectId: uuid,
    id: uuid.optional(),
    title: z.string().trim().min(1, 'Chapter title is required.').max(180),
    summary: z.string().max(4000).default(''),
    status: z.enum(['idea', 'planned', 'drafting', 'revising', 'complete', 'archived']).default('planned'),
  })
  .strict();

const sceneInput = z
  .object({
    projectId: uuid,
    id: uuid.optional(),
    chapterId: uuid,
    title: z.string().trim().min(1, 'Scene title is required.').max(180),
    summary: z.string().max(4000).default(''),
    status: z.enum(['idea', 'planned', 'drafting', 'revising', 'complete', 'archived']).default('planned'),
    revisionNote: z.string().max(4000).default(''),
  })
  .strict();

const sceneMetaInput = z
  .object({
    projectId: uuid,
    sceneId: uuid,
    title: z.string().trim().min(1, 'Scene title is required.').max(180),
    summary: z.string().max(4000).default(''),
    status: z.enum(['idea', 'planned', 'drafting', 'revising', 'complete', 'archived']).optional(),
    revisionNote: z.string().max(4000).optional(),
  })
  .strict();

const sceneSaveInput = z
  .object({
    projectId: uuid,
    sceneId: uuid,
    contentJson: z.string().max(4_000_000),
    revisionNote: z.string().max(4000).default(''),
    status: z.enum(['idea', 'planned', 'drafting', 'revising', 'complete', 'archived']).optional(),
    manual: z.boolean().default(false),
  })
  .strict();

const recoveryInput = z.object({ projectId: uuid, sceneId: uuid, contentJson: z.string().max(4_000_000) }).strict();

const sceneLinkInput = z
  .object({
    projectId: uuid,
    sceneId: uuid,
    targetSceneId: uuid,
    type: z.enum(['prerequisite', 'consequence', 'parallel']).default('prerequisite'),
    description: z.string().max(2000).default(''),
    intentional: z.boolean().default(false),
  })
  .strict();

const allowedNodes = new Set([
  'doc',
  'text',
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'codeBlock',
  'hardBreak',
  'horizontalRule',
  'entityReference',
  'sceneReference',
]);

const allowedMarks = new Set(['bold', 'italic', 'strike', 'code', 'link']);

function safeHref(href) {
  if (typeof href !== 'string' || href.length > 2000) return false;
  try {
    const u = new URL(href);
    return ['http:', 'https:', 'mailto:'].includes(u.protocol);
  } catch {
    return false;
  }
}

function parseDocument(raw) {
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch {
    throw Error('Editor content is not valid JSON');
  }
  if (!doc || doc.type !== 'doc' || !Array.isArray(doc.content)) {
    throw Error('Editor content must be a document');
  }
  let nodes = 0;
  const refs = { entities: new Map(), scenes: new Map() };

  function walk(node, depth = 0) {
    if (++nodes > 100000 || depth > 80) throw Error('Editor document exceeds safe size limits');
    if (!node || typeof node !== 'object' || !allowedNodes.has(node.type)) {
      throw Error(`Unsupported editor node: ${node?.type || 'unknown'}`);
    }
    if (node.type === 'text' && (typeof node.text !== 'string' || node.text.length > 2_000_000)) {
      throw Error('Invalid editor text');
    }
    if (node.marks) {
      if (!Array.isArray(node.marks) || node.marks.some((m) => !allowedMarks.has(m.type))) {
        throw Error('Unsupported editor mark');
      }
      for (const mark of node.marks) {
        if (mark.type === 'link' && !safeHref(mark.attrs?.href)) {
          throw Error('Only safe http, https, and mail links can be inserted');
        }
      }
    }
    if (node.type === 'entityReference' || node.type === 'sceneReference') {
      const refId = uuid.parse(node.attrs?.refId);
      const label = z.string().max(180).parse(node.attrs?.label);
      const bucket = node.type === 'entityReference' ? 'entities' : 'scenes';
      refs[bucket].set(refId, (refs[bucket].get(refId) || 0) + 1);
      node.attrs = { refId, label };
    }
    if (node.content !== undefined) {
      if (!Array.isArray(node.content)) throw Error('Invalid node content');
      for (const child of node.content) walk(child, depth + 1);
    }
    if (node.type === 'heading' && (!Number.isInteger(node.attrs?.level) || node.attrs.level < 1 || node.attrs.level > 6)) {
      throw Error('Heading level must be 1–6');
    }
    return node;
  }

  walk(doc);
  return { doc, refs };
}

function plainText(node) {
  if (node.type === 'text') return node.text || '';
  if (node.type === 'entityReference' || node.type === 'sceneReference') return node.attrs?.label || '';
  if (node.type === 'hardBreak') return '\n';
  const body = (node.content || []).map(plainText).join('');
  return ['paragraph', 'heading', 'blockquote', 'codeBlock', 'listItem'].includes(node.type) ? `${body}\n` : body;
}

function metrics(doc) {
  const text = plainText(doc);
  const words = text.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) || [];
  return { wordCount: words.length, characterCount: text.length, text };
}

function esc(s = '') {
  return String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function toMarkdown(node, depth = 0) {
  if (node.type === 'text') {
    let s = node.text || '';
    for (const m of node.marks || []) {
      if (m.type === 'bold') s = `**${s}**`;
      if (m.type === 'italic') s = `*${s}*`;
      if (m.type === 'strike') s = `~~${s}~~`;
      if (m.type === 'code') s = `\`${s}\``;
      if (m.type === 'link' && safeHref(m.attrs?.href)) s = `[${s}](${m.attrs.href})`;
    }
    return s;
  }
  if (node.type === 'entityReference' || node.type === 'sceneReference') return `[[${node.attrs?.label || ''}]]`;
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'horizontalRule') return '\n---\n';
  const c = node.content || [];
  if (node.type === 'heading') return `${'#'.repeat(node.attrs?.level || 1)} ${c.map((n) => toMarkdown(n, depth)).join('')}\n\n`;
  if (node.type === 'paragraph') return `${c.map((n) => toMarkdown(n, depth)).join('')}\n\n`;
  if (node.type === 'blockquote') {
    return (
      c
        .map((n) =>
          toMarkdown(n, depth)
            .trimEnd()
            .split('\n')
            .map((x) => `> ${x}`)
            .join('\n'),
        )
        .join('') + '\n\n'
    );
  }
  if (node.type === 'codeBlock') return `\`\`\`\n${c.map((n) => n.text || '').join('')}\n\`\`\`\n\n`;
  if (node.type === 'bulletList' || node.type === 'orderedList') {
    return (
      c
        .map((n, i) => `${'  '.repeat(depth)}${node.type === 'orderedList' ? `${i + 1}.` : '-'} ${toMarkdown(n, depth + 1).trim()}\n`)
        .join('') + '\n'
    );
  }
  if (node.type === 'listItem') return c.map((n) => toMarkdown(n, depth)).join('').trim();
  return c.map((n) => toMarkdown(n, depth)).join('');
}

function toHtml(node) {
  if (node.type === 'text') {
    let s = esc(node.text || '');
    for (const m of node.marks || []) {
      if (m.type === 'bold') s = `<strong>${s}</strong>`;
      if (m.type === 'italic') s = `<em>${s}</em>`;
      if (m.type === 'strike') s = `<s>${s}</s>`;
      if (m.type === 'code') s = `<code>${s}</code>`;
      if (m.type === 'link' && safeHref(m.attrs?.href)) s = `<a href="${esc(m.attrs.href)}" rel="noreferrer noopener">${s}</a>`;
    }
    return s;
  }
  if (node.type === 'entityReference' || node.type === 'sceneReference') {
    return `<span class="mythweave-reference">${esc(node.attrs?.label || '')}</span>`;
  }
  if (node.type === 'hardBreak') return '<br>';
  if (node.type === 'horizontalRule') return '<hr>';
  const c = (node.content || []).map(toHtml).join('');
  if (node.type === 'paragraph') return `<p>${c}</p>`;
  if (node.type === 'heading') {
    const l = Math.max(1, Math.min(6, node.attrs?.level || 1));
    return `<h${l}>${c}</h${l}>`;
  }
  if (node.type === 'blockquote') return `<blockquote>${c}</blockquote>`;
  if (node.type === 'bulletList') return `<ul>${c}</ul>`;
  if (node.type === 'orderedList') return `<ol>${c}</ol>`;
  if (node.type === 'listItem') return `<li>${c}</li>`;
  if (node.type === 'codeBlock') return `<pre><code>${c}</code></pre>`;
  return c;
}

function createWritingService(db) {
  const projectExists = db.prepare('SELECT 1 FROM projects WHERE id=? AND deleted_at IS NULL');
  const chapterExists = db.prepare('SELECT 1 FROM chapters WHERE id=? AND project_id=? AND deleted_at IS NULL');
  const sceneExists = db.prepare('SELECT 1 FROM scenes WHERE id=? AND project_id=? AND deleted_at IS NULL');

  function listChapters(raw) {
    const { projectId } = z.object({ projectId: uuid }).strict().parse(raw);
    return db
      .prepare(
        `SELECT c.*,(SELECT count(*) FROM scenes s WHERE s.chapter_id=c.id AND s.project_id=c.project_id AND s.deleted_at IS NULL) AS scene_count,(SELECT coalesce(sum(s.word_count),0) FROM scenes s WHERE s.chapter_id=c.id AND s.project_id=c.project_id AND s.deleted_at IS NULL) AS word_count FROM chapters c WHERE c.project_id=? AND c.deleted_at IS NULL ORDER BY c.position,c.created_at`,
      )
      .all(projectId);
  }

  function createChapter(raw) {
    const v = chapterInput.parse(raw);
    if (!projectExists.get(v.projectId)) throw Error('Project not found');
    const id = v.id || randomUUID();
    const pos = db.prepare('SELECT coalesce(max(position),-1)+1 AS p FROM chapters WHERE project_id=? AND deleted_at IS NULL').get(v.projectId).p;
    db.prepare('INSERT INTO chapters(id,project_id,title,summary,position,status) VALUES (?,?,?,?,?,?)').run(
      id,
      v.projectId,
      v.title,
      v.summary,
      pos,
      v.status,
    );
    return db.prepare('SELECT * FROM chapters WHERE id=?').get(id);
  }

  function updateChapter(raw) {
    const v = chapterInput.extend({ id: uuid }).strict().parse(raw);
    const r = db
      .prepare("UPDATE chapters SET title=?,summary=?,status=?,updated_at=datetime('now') WHERE id=? AND project_id=? AND deleted_at IS NULL")
      .run(v.title, v.summary, v.status, v.id, v.projectId);
    if (!r.changes) throw Error('Chapter not found in this project');
    return db.prepare('SELECT * FROM chapters WHERE id=?').get(v.id);
  }

  function archiveChapter(raw) {
    const { projectId, id } = z.object({ projectId: uuid, id: uuid }).strict().parse(raw);
    const tx = db.transaction(() => {
      const r = db
        .prepare("UPDATE chapters SET deleted_at=datetime('now'),updated_at=datetime('now') WHERE id=? AND project_id=? AND deleted_at IS NULL")
        .run(id, projectId);
      if (!r.changes) throw Error('Chapter not found in this project');
      db.prepare("UPDATE scenes SET deleted_at=datetime('now'),updated_at=datetime('now') WHERE chapter_id=? AND project_id=? AND deleted_at IS NULL").run(
        id,
        projectId,
      );
      db.prepare('DELETE FROM scene_recovery WHERE project_id=? AND scene_id IN (SELECT id FROM scenes WHERE chapter_id=? AND project_id=?)').run(
        projectId,
        id,
        projectId,
      );
    });
    tx();
    return { archived: true };
  }

  function listScenes(raw) {
    const { projectId, chapterId } = z.object({ projectId: uuid, chapterId: uuid.optional() }).strict().parse(raw);
    return db
      .prepare(
        `SELECT s.*,r.captured_at AS recovery_at,(r.content_json IS NOT NULL AND r.content_json<>s.content_json) AS has_recovery,(SELECT count(*) FROM scene_dependencies d JOIN scenes b ON b.id=d.depends_on_scene_id AND b.project_id=d.project_id WHERE d.project_id=s.project_id AND d.scene_id=s.id AND b.deleted_at IS NULL) AS dependency_count FROM scenes s LEFT JOIN scene_recovery r ON r.scene_id=s.id AND r.project_id=s.project_id WHERE s.project_id=? AND s.deleted_at IS NULL ${chapterId ? 'AND s.chapter_id=?' : ''} ORDER BY s.position,s.created_at`,
      )
      .all(...(chapterId ? [projectId, chapterId] : [projectId]));
  }

  function createScene(raw) {
    const v = sceneInput.parse(raw);
    if (!chapterExists.get(v.chapterId, v.projectId)) throw Error('Chapter not found in this project');
    const id = v.id || randomUUID();
    const pos = db
      .prepare('SELECT coalesce(max(position),-1)+1 AS p FROM scenes WHERE project_id=? AND chapter_id=? AND deleted_at IS NULL')
      .get(v.projectId, v.chapterId).p;
    db.prepare('INSERT INTO scenes(id,project_id,chapter_id,title,summary,position,status,revision_note) VALUES (?,?,?,?,?,?,?,?)').run(
      id,
      v.projectId,
      v.chapterId,
      v.title,
      v.summary,
      pos,
      v.status,
      v.revisionNote,
    );
    return getScene(v.projectId, id);
  }

  function updateScene(raw) {
    const v = sceneMetaInput.parse(raw);
    const r = db
      .prepare(
        "UPDATE scenes SET title=?,summary=?,status=coalesce(?,status),revision_note=coalesce(?,revision_note),updated_at=datetime('now') WHERE id=? AND project_id=? AND deleted_at IS NULL",
      )
      .run(v.title, v.summary, v.status || null, v.revisionNote ?? null, v.sceneId, v.projectId);
    if (!r.changes) throw Error('Scene not found in this project');
    return getScene(v.projectId, v.sceneId);
  }

  function archiveScene(raw) {
    const { projectId, sceneId } = z.object({ projectId: uuid, sceneId: uuid }).strict().parse(raw);
    const tx = db.transaction(() => {
      const r = db
        .prepare("UPDATE scenes SET deleted_at=datetime('now'),updated_at=datetime('now') WHERE id=? AND project_id=? AND deleted_at IS NULL")
        .run(sceneId, projectId);
      if (!r.changes) throw Error('Scene not found in this project');
      db.prepare('DELETE FROM scene_recovery WHERE project_id=? AND scene_id=?').run(projectId, sceneId);
    });
    tx();
    return { archived: true };
  }

  function getScene(projectId, sceneId) {
    const row = db
      .prepare(
        `SELECT s.*,c.title AS chapter_title,r.content_json AS recovery_content,r.captured_at AS recovery_at,(r.content_json IS NOT NULL AND r.content_json<>s.content_json) AS has_recovery FROM scenes s JOIN chapters c ON c.id=s.chapter_id AND c.project_id=s.project_id AND c.deleted_at IS NULL LEFT JOIN scene_recovery r ON r.scene_id=s.id AND r.project_id=s.project_id WHERE s.id=? AND s.project_id=? AND s.deleted_at IS NULL`,
      )
      .get(sceneId, projectId);
    if (!row) return null;
    return {
      ...row,
      references: db
        .prepare(
          `SELECT r.entity_id,e.name,e.type,r.occurrences,(e.deleted_at IS NOT NULL) AS archived FROM scene_entity_refs r JOIN entities e ON e.id=r.entity_id AND e.project_id=r.project_id WHERE r.project_id=? AND r.scene_id=? ORDER BY e.name`,
        )
        .all(projectId, sceneId),
      linkedScenes: db
        .prepare(
          `SELECT r.target_scene_id,s.title,r.occurrences FROM scene_scene_refs r JOIN scenes s ON s.id=r.target_scene_id AND s.project_id=r.project_id WHERE r.project_id=? AND r.scene_id=? AND s.deleted_at IS NULL`,
        )
        .all(projectId, sceneId),
    };
  }

  function stageRecovery(raw) {
    const v = recoveryInput.parse(raw);
    if (!sceneExists.get(v.sceneId, v.projectId)) throw Error('Scene not found in this project');
    const parsed = parseDocument(v.contentJson);
    const m = metrics(parsed.doc);
    db.prepare(
      `INSERT INTO scene_recovery(scene_id,project_id,content_json,word_count,character_count,captured_at) VALUES (?,?,?,?,?,datetime('now')) ON CONFLICT(scene_id) DO UPDATE SET content_json=excluded.content_json,word_count=excluded.word_count,character_count=excluded.character_count,captured_at=datetime('now')`,
    ).run(v.sceneId, v.projectId, JSON.stringify(parsed.doc), m.wordCount, m.characterCount);
    return { staged: true, wordCount: m.wordCount, characterCount: m.characterCount };
  }

  function saveScene(raw) {
    const v = sceneSaveInput.parse(raw);
    if (!sceneExists.get(v.sceneId, v.projectId)) throw Error('Scene not found in this project');
    const parsed = parseDocument(v.contentJson);
    for (const id of parsed.refs.entities.keys()) {
      if (!db.prepare('SELECT 1 FROM entities WHERE id=? AND project_id=? AND deleted_at IS NULL').get(id, v.projectId)) {
        throw Error('A lore reference points to a missing or archived entry');
      }
    }
    for (const id of parsed.refs.scenes.keys()) {
      if (id === v.sceneId || !sceneExists.get(id, v.projectId)) {
        throw Error('A scene reference points to itself or a missing scene');
      }
    }
    const m = metrics(parsed.doc);
    const tx = db.transaction(() => {
      const current = db.prepare('SELECT * FROM scenes WHERE id=? AND project_id=? AND deleted_at IS NULL').get(v.sceneId, v.projectId);
      if (current.content_json !== JSON.stringify(parsed.doc)) {
        const last = db
          .prepare('SELECT created_at FROM draft_snapshots WHERE project_id=? AND scene_id=? ORDER BY created_at DESC LIMIT 1')
          .get(v.projectId, v.sceneId);
        const elapsed = last ? Date.now() - new Date(last.created_at.replace(' ', 'T') + 'Z').getTime() : Infinity;
        if (v.manual || elapsed > 15 * 60 * 1000) {
          db.prepare('INSERT INTO draft_snapshots(id,project_id,scene_id,content_json,word_count,character_count,label) VALUES (?,?,?,?,?,?,?)').run(
            randomUUID(),
            v.projectId,
            v.sceneId,
            current.content_json,
            current.word_count,
            current.character_count,
            v.manual ? 'Manual save checkpoint' : 'Autosave checkpoint',
          );
        }
      }
      db.prepare(
        `UPDATE scenes SET content_json=?,word_count=?,character_count=?,revision_note=?,status=coalesce(?,status),updated_at=datetime('now') WHERE id=? AND project_id=?`,
      ).run(JSON.stringify(parsed.doc), m.wordCount, m.characterCount, v.revisionNote, v.status || null, v.sceneId, v.projectId);

      const goalDay = new Intl.DateTimeFormat('en-CA').format(new Date());
      db.prepare('INSERT OR IGNORE INTO project_writing_goals(project_id) VALUES (?)').run(v.projectId);
      const goal = db.prepare('SELECT goal_day FROM project_writing_goals WHERE project_id=?').get(v.projectId);
      const added = Math.max(0, m.wordCount - current.word_count);
      if (goal.goal_day !== goalDay) {
        db.prepare("UPDATE project_writing_goals SET goal_day=?,words_written=?,updated_at=datetime('now') WHERE project_id=?").run(
          goalDay,
          added,
          v.projectId,
        );
      } else if (added) {
        db.prepare("UPDATE project_writing_goals SET words_written=words_written+?,updated_at=datetime('now') WHERE project_id=?").run(
          added,
          v.projectId,
        );
      }

      db.prepare('DELETE FROM scene_entity_refs WHERE project_id=? AND scene_id=?').run(v.projectId, v.sceneId);
      for (const [id, count] of parsed.refs.entities) {
        db.prepare('INSERT INTO scene_entity_refs(project_id,scene_id,entity_id,occurrences) VALUES (?,?,?,?)').run(v.projectId, v.sceneId, id, count);
      }

      db.prepare('DELETE FROM scene_scene_refs WHERE project_id=? AND scene_id=?').run(v.projectId, v.sceneId);
      for (const [id, count] of parsed.refs.scenes) {
        db.prepare('INSERT INTO scene_scene_refs(project_id,scene_id,target_scene_id,occurrences) VALUES (?,?,?,?)').run(
          v.projectId,
          v.sceneId,
          id,
          count,
        );
      }

      db.prepare('DELETE FROM scene_recovery WHERE project_id=? AND scene_id=?').run(v.projectId, v.sceneId);
    });
    tx();
    return getScene(v.projectId, v.sceneId);
  }

  function discardRecovery(raw) {
    const { projectId, sceneId } = z.object({ projectId: uuid, sceneId: uuid }).strict().parse(raw);
    db.prepare('DELETE FROM scene_recovery WHERE project_id=? AND scene_id=?').run(projectId, sceneId);
    return { discarded: true };
  }

  function snapshots(raw) {
    const { projectId, sceneId } = z.object({ projectId: uuid, sceneId: uuid }).strict().parse(raw);
    if (!sceneExists.get(sceneId, projectId)) throw Error('Scene not found');
    return db
      .prepare('SELECT id,label,word_count,character_count,created_at FROM draft_snapshots WHERE project_id=? AND scene_id=? ORDER BY created_at DESC LIMIT 100')
      .all(projectId, sceneId);
  }

  function restoreSnapshot(raw) {
    const { projectId, sceneId, snapshotId } = z.object({ projectId: uuid, sceneId: uuid, snapshotId: uuid }).strict().parse(raw);
    const snap = db.prepare('SELECT * FROM draft_snapshots WHERE id=? AND scene_id=? AND project_id=?').get(snapshotId, sceneId, projectId);
    if (!snap) throw Error('Snapshot not found in this scene');
    return saveScene({ projectId, sceneId, contentJson: snap.content_json, manual: true });
  }

  function saveDependency(raw) {
    const v = sceneLinkInput.parse(raw);
    if (!sceneExists.get(v.sceneId, v.projectId) || !sceneExists.get(v.targetSceneId, v.projectId)) {
      throw Error('Both scenes must belong to this project');
    }
    if (v.sceneId === v.targetSceneId) throw Error('A scene cannot depend on itself');
    const id = randomUUID();
    db.prepare(
      'INSERT INTO scene_dependencies(id,project_id,scene_id,depends_on_scene_id,type,description,intentional) VALUES (?,?,?,?,?,?,?) ON CONFLICT(scene_id,depends_on_scene_id,type) DO UPDATE SET description=excluded.description,intentional=excluded.intentional',
    ).run(id, v.projectId, v.sceneId, v.targetSceneId, v.type, v.description, +v.intentional);
    return listDependencies({ projectId: v.projectId, sceneId: v.sceneId });
  }

  function listDependencies(raw) {
    const v = z.object({ projectId: uuid, sceneId: uuid.optional() }).strict().parse(raw);
    return db
      .prepare(
        `SELECT d.*,a.title AS scene_title,b.title AS target_title FROM scene_dependencies d JOIN scenes a ON a.id=d.scene_id AND a.project_id=d.project_id AND a.deleted_at IS NULL JOIN scenes b ON b.id=d.depends_on_scene_id AND b.project_id=d.project_id AND b.deleted_at IS NULL WHERE d.project_id=? ${v.sceneId ? 'AND (d.scene_id=? OR d.depends_on_scene_id=?)' : ''} ORDER BY a.position,b.position`,
      )
      .all(...(v.sceneId ? [v.projectId, v.sceneId, v.sceneId] : [v.projectId]));
  }

  function deleteDependency(raw) {
    const { projectId, id } = z.object({ projectId: uuid, id: uuid }).strict().parse(raw);
    const result = db.prepare('DELETE FROM scene_dependencies WHERE id=? AND project_id=?').run(id, projectId);
    if (!result.changes) throw Error('Dependency not found in this project');
    return { deleted: true };
  }

  function backlinks(raw) {
    const { projectId, entityId } = z.object({ projectId: uuid, entityId: uuid }).strict().parse(raw);
    if (!db.prepare('SELECT 1 FROM entities WHERE id=? AND project_id=?').get(entityId, projectId)) {
      throw Error('Entity not found in this project');
    }
    return db
      .prepare(
        `SELECT s.id AS scene_id,s.title AS scene_title,s.chapter_id,c.title AS chapter_title,r.occurrences FROM scene_entity_refs r JOIN scenes s ON s.id=r.scene_id AND s.project_id=r.project_id JOIN chapters c ON c.id=s.chapter_id AND c.project_id=s.project_id WHERE r.project_id=? AND r.entity_id=? AND s.deleted_at IS NULL AND c.deleted_at IS NULL ORDER BY c.position,s.position`,
      )
      .all(projectId, entityId);
  }

  function manuscript(raw) {
    const { projectId, chapterId } = z.object({ projectId: uuid, chapterId: uuid.nullable().default(null) }).strict().parse(raw);
    if (!projectExists.get(projectId)) throw Error('Project not found');
    const chapters = chapterId
      ? db.prepare('SELECT * FROM chapters WHERE project_id=? AND id=? AND deleted_at IS NULL ORDER BY position').all(projectId, chapterId)
      : db.prepare('SELECT * FROM chapters WHERE project_id=? AND deleted_at IS NULL ORDER BY position').all(projectId);
    if (chapterId && !chapters.length) throw Error('Chapter not found in this project');
    return chapters.map((c) => ({
      ...c,
      scenes: db
        .prepare('SELECT id,title,content_json,word_count FROM scenes WHERE project_id=? AND chapter_id=? AND deleted_at IS NULL ORDER BY position')
        .all(projectId, c.id),
    }));
  }

  function getGoal(raw) {
    const { projectId } = z.object({ projectId: uuid }).strict().parse(raw);
    if (!projectExists.get(projectId)) throw Error('Project not found');
    db.prepare('INSERT OR IGNORE INTO project_writing_goals(project_id) VALUES (?)').run(projectId);
    const row = db.prepare('SELECT * FROM project_writing_goals WHERE project_id=?').get(projectId);
    const today = new Intl.DateTimeFormat('en-CA').format(new Date());
    if (row.goal_day !== today) {
      db.prepare('UPDATE project_writing_goals SET goal_day=?,words_written=0 WHERE project_id=?').run(today, projectId);
      return { ...row, goal_day: today, words_written: 0 };
    }
    return row;
  }

  function setGoal(raw) {
    const { projectId, dailyWordGoal } = z
      .object({ projectId: uuid, dailyWordGoal: z.number().int().min(0).max(100000) })
      .strict()
      .parse(raw);
    if (!projectExists.get(projectId)) throw Error('Project not found');
    db.prepare('INSERT OR IGNORE INTO project_writing_goals(project_id) VALUES (?)').run(projectId);
    db.prepare("UPDATE project_writing_goals SET daily_word_goal=?,updated_at=datetime('now') WHERE project_id=?").run(dailyWordGoal, projectId);
    return getGoal({ projectId });
  }

  return {
    listChapters,
    createChapter,
    updateChapter,
    archiveChapter,
    listScenes,
    createScene,
    updateScene,
    archiveScene,
    getScene,
    stageRecovery,
    saveScene,
    discardRecovery,
    snapshots,
    restoreSnapshot,
    saveDependency,
    listDependencies,
    deleteDependency,
    backlinks,
    manuscript,
    getGoal,
    setGoal,
  };
}

function exportText(chapters, format) {
  const decode = (s) => parseDocument(s).doc;
  const manuscript = chapters.map((c) => ({
    chapter: c.title,
    scenes: c.scenes.map((s) => ({ title: s.title, doc: decode(s.content_json) })),
  }));
  if (format === 'txt') {
    return manuscript
      .map((c) => `${c.chapter}\n\n${c.scenes.map((s) => `${s.title}\n\n${metrics(s.doc).text.trim()}`).join('\n\n\n')}`)
      .join('\n\n\n');
  }
  if (format === 'md') {
    return manuscript
      .map((c) => `# ${c.chapter}\n\n${c.scenes.map((s) => `## ${s.title}\n\n${toMarkdown(s.doc).trim()}`).join('\n\n')}`)
      .join('\n\n');
  }
  const body = manuscript
    .map((c) => `<section><h1>${esc(c.chapter)}</h1>${c.scenes.map((s) => `<article><h2>${esc(s.title)}</h2>${toHtml(s.doc)}</article>`).join('')}</section>`)
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; object-src 'none';"><title>Mythweave manuscript</title><style>body{max-width:760px;margin:50px auto;padding:0 24px;font:18px/1.7 Georgia,serif;color:#24211c}h1,h2{line-height:1.25;margin-top:2em}article{margin:2em 0}blockquote{margin-left:0;padding-left:1.2em;border-left:3px solid #ccc;color:#555}pre{white-space:pre-wrap;background:#f3f1ec;padding:1em}.mythweave-reference{font-variant:small-caps;border-bottom:1px dotted #777}</style></head><body>${body}</body></html>`;
}

module.exports = {
  createWritingService,
  parseDocument,
  metrics,
  toMarkdown,
  toHtml,
  exportText,
  chapterInput,
  sceneInput,
  sceneSaveInput,
  recoveryInput,
  sceneLinkInput,
};
