const { z } = require('zod');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createWorldBible } = require('./worldBible');
const { createNarrativeService } = require('./narrative');
const { createWritingService, exportText } = require('./writing');

const projectInput = z
  .object({
    title: z.string().trim().min(1, 'Project title is required.').max(120),
    description: z.string().max(4000).default(''),
    genre: z.string().max(120).default(''),
    format: z.string().max(120).default(''),
  })
  .strict();

const idInput = z.object({ id: z.string().uuid() }).strict();

function normalizeError(error) {
  if (error instanceof z.ZodError) {
    const first = error.issues?.[0];
    return new Error(first?.message || 'Please check the entered fields and try again.');
  }
  const code = error?.code || '';
  if (typeof code === 'string' && code.startsWith('SQLITE_')) {
    if (code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return new Error('An active item with that same identifier or name already exists.');
    }
    if (code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      return new Error('One of the linked records no longer exists in this project.');
    }
    if (code === 'SQLITE_BUSY') {
      return new Error('The local database is busy. Please try again in a moment.');
    }
    return new Error('Could not complete the local database operation.');
  }
  return error instanceof Error ? error : new Error('An unexpected local error occurred.');
}

function registerIpc({ ipcMain, db, dialog, app, restoreDatabase, databasePath }) {
  const world = createWorldBible(db);
  const narrative = createNarrativeService(db);
  const writing = createWritingService(db);

  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (event, raw) => {
      try {
        return await fn(event, raw);
      } catch (error) {
        throw normalizeError(error);
      }
    });
  };

  handle('projects:list', () =>
    db
      .prepare('SELECT id,title,description,genre,format,status,created_at,updated_at FROM projects WHERE deleted_at IS NULL ORDER BY updated_at DESC')
      .all(),
  );

  handle('projects:create', (_event, raw) => {
    const input = projectInput.parse(raw);
    const id = randomUUID();
    db.prepare('INSERT INTO projects(id,title,description,genre,format) VALUES (@id,@title,@description,@genre,@format)').run({ id, ...input });
    return db.prepare('SELECT * FROM projects WHERE id=?').get(id);
  });

  handle('projects:update', (_event, raw) => {
    const { id, ...changes } = z
      .object({ id: z.string().uuid(), ...projectInput.shape, status: z.enum(['draft', 'active', 'completed', 'archived']).optional() })
      .strict()
      .parse(raw);
    const result = db
      .prepare(
        "UPDATE projects SET title=@title,description=@description,genre=@genre,format=@format,status=COALESCE(@status,status),updated_at=datetime('now') WHERE id=@id AND deleted_at IS NULL",
      )
      .run({ id, ...changes, status: changes.status ?? null });
    if (!result.changes) throw new Error('Project not found');
    return db.prepare('SELECT * FROM projects WHERE id=?').get(id);
  });

  handle('projects:delete', (_event, raw) => {
    const { id } = idInput.parse(raw);
    const result = db.prepare('DELETE FROM projects WHERE id=?').run(id);
    if (!result.changes) throw new Error('Project not found');
    return { deleted: true };
  });

  handle('projects:overview', (_event, raw) => {
    const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(raw);
    const project = db.prepare('SELECT id FROM projects WHERE id=? AND deleted_at IS NULL').get(projectId);
    if (!project) throw new Error('Project not found');

    const entityStats = db
      .prepare("SELECT count(*) AS total, sum(CASE WHEN type='character' THEN 1 ELSE 0 END) AS characters FROM entities WHERE project_id=? AND deleted_at IS NULL")
      .get(projectId);
    const chapterStats = db
      .prepare('SELECT count(*) AS chapters FROM chapters WHERE project_id=? AND deleted_at IS NULL')
      .get(projectId);
    const sceneStats = db
      .prepare('SELECT count(*) AS scenes, coalesce(sum(word_count),0) AS words FROM scenes WHERE project_id=? AND deleted_at IS NULL')
      .get(projectId);
    const recentEntities = db
      .prepare('SELECT id,name,type,summary,canon_status,updated_at FROM entities WHERE project_id=? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 5')
      .all(projectId);
    const recentScenes = db
      .prepare(
        'SELECT s.id,s.title,s.chapter_id,s.status,s.word_count,s.updated_at,c.title AS chapter_title FROM scenes s JOIN chapters c ON c.id=s.chapter_id AND c.project_id=s.project_id WHERE s.project_id=? AND s.deleted_at IS NULL AND c.deleted_at IS NULL ORDER BY s.updated_at DESC LIMIT 5',
      )
      .all(projectId);
    const activeThreads = db
      .prepare(
        "SELECT id,type,title,status,updated_at FROM narrative_threads WHERE project_id=? AND deleted_at IS NULL AND status NOT IN ('abandoned','paid_off') ORDER BY updated_at DESC LIMIT 4",
      )
      .all(projectId);
    const issues = narrative.integrity({ projectId });
    const issueCounts = issues.reduce(
      (acc, i) => {
        acc.total += 1;
        acc[i.severity] = (acc[i.severity] || 0) + 1;
        return acc;
      },
      { total: 0, error: 0, warning: 0, note: 0 },
    );
    const goal = writing.getGoal({ projectId });

    return {
      counts: {
        entities: entityStats.total || 0,
        characters: entityStats.characters || 0,
        chapters: chapterStats.chapters || 0,
        scenes: sceneStats.scenes || 0,
        words: sceneStats.words || 0,
      },
      goal,
      recentEntities,
      recentScenes,
      activeThreads,
      issueCounts,
    };
  });

  handle('backup:create', async () => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Create Mythweave backup',
      defaultPath: 'mythweave-backup.sqlite',
      filters: [{ name: 'SQLite database', extensions: ['sqlite'] }],
    });
    if (canceled || !filePath) return { canceled: true };
    if (databasePath && path.resolve(filePath) === path.resolve(databasePath)) {
      throw new Error('Choose a different destination instead of overwriting the active database.');
    }
    await db.backup(filePath);
    return { canceled: false, fileName: path.basename(filePath) };
  });

  handle('backup:integrity', () => ({ result: db.pragma('integrity_check').map((r) => r.integrity_check) }));

  handle('backup:restore', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Choose Mythweave backup',
      properties: ['openFile'],
      filters: [{ name: 'SQLite backup', extensions: ['sqlite', 'db'] }],
    });
    if (canceled || !filePaths?.[0]) return { canceled: true };
    if (typeof restoreDatabase !== 'function') throw new Error('Backup restore is unavailable.');
    return restoreDatabase(filePaths[0]);
  });

  handle('app:version', () => app.getVersion());

  handle('entities:list', (_event, raw) => {
    const input = z
      .object({
        projectId: z.string().uuid(),
        type: z.enum(['character', 'location', 'faction', 'lore', 'event', 'world_rule', 'object', 'culture', 'religion']).optional(),
        search: z.string().max(200).optional(),
        tagId: z.string().uuid().optional(),
        archivedOnly: z.boolean().default(false),
      })
      .strict()
      .parse(raw);
    return world.list(input);
  });
  handle('entities:save', (_event, raw) => world.save(raw));
  handle('entities:archive', (_event, raw) => world.archive(raw));
  handle('entities:restore', (_event, raw) => world.restore(raw));
  handle('entities:history', (_event, raw) => world.history(raw));
  handle('relationships:list', (_event, raw) => world.listRelationships(raw));
  handle('relationships:save', (_event, raw) => world.saveRelationship(raw));
  handle('relationships:delete', (_event, raw) => world.removeRelationship(raw));
  handle('tags:list', (_event, raw) => world.tags(raw));

  handle('graph:load', (_event, raw) => {
    const { projectId, focusId } = z.object({ projectId: z.string().uuid(), focusId: z.string().uuid().optional() }).strict().parse(raw);
    const nodes = focusId
      ? db
          .prepare(
            `WITH RECURSIVE neighborhood(id,depth) AS (SELECT ? AS id,0 UNION SELECT CASE WHEN r.source_id=n.id THEN r.target_id ELSE r.source_id END,n.depth+1 FROM neighborhood n JOIN relationships r ON r.project_id=? AND r.deleted_at IS NULL AND (r.source_id=n.id OR r.target_id=n.id) WHERE n.depth<2) SELECT DISTINCT e.id,e.name,e.type,e.summary FROM entities e JOIN neighborhood n ON n.id=e.id WHERE e.project_id=? AND e.deleted_at IS NULL ORDER BY n.depth,e.name LIMIT 150`,
          )
          .all(focusId, projectId, projectId)
      : db.prepare('SELECT id,name,type,summary FROM entities WHERE project_id=? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 60').all(projectId);
    const ids = nodes.map((n) => n.id);
    if (!ids.length) return { nodes: [], edges: [] };
    const placeholders = ids.map(() => '?').join(',');
    const edges = db
      .prepare(
        `SELECT id,source_id,target_id,type,directed,description FROM relationships WHERE project_id=? AND deleted_at IS NULL AND source_id IN (${placeholders}) AND target_id IN (${placeholders}) LIMIT 500`,
      )
      .all(projectId, ...ids, ...ids);
    return { nodes, edges };
  });

  handle('timeline:events', (_event, raw) => narrative.listEvents(raw));
  handle('timeline:save-event', (_event, raw) => narrative.saveEvent(raw));
  handle('timeline:archive-event', (_event, raw) => narrative.archiveEvent(raw));
  handle('timeline:constraints', (_event, raw) => narrative.listConstraints(raw));
  handle('timeline:save-constraint', (_event, raw) => narrative.saveConstraint(raw));
  handle('timeline:delete-constraint', (_event, raw) => narrative.deleteConstraint(raw));
  handle('timeline:check', (_event, raw) => narrative.checkTimeline(z.object({ projectId: z.string().uuid() }).strict().parse(raw).projectId));
  handle('knowledge:claims', (_event, raw) => narrative.listClaims(raw));
  handle('knowledge:save-claim', (_event, raw) => narrative.saveClaim(raw));
  handle('knowledge:archive-claim', (_event, raw) => narrative.archiveClaim(raw));
  handle('knowledge:save-state', (_event, raw) => narrative.saveKnowledgeState(raw));
  handle('knowledge:delete-state', (_event, raw) => narrative.deleteKnowledgeState(raw));
  handle('knowledge:inspect', (_event, raw) => narrative.inspectKnowledge(raw));
  handle('threads:list', (_event, raw) => narrative.listThreads(raw));
  handle('threads:save', (_event, raw) => narrative.saveThread(raw));
  handle('threads:archive', (_event, raw) => narrative.archiveThread(raw));
  handle('threads:links', (_event, raw) => narrative.listThreadLinks(raw));
  handle('threads:save-link', (_event, raw) => narrative.saveThreadLink(raw));
  handle('threads:delete-link', (_event, raw) => narrative.deleteThreadLink(raw));
  handle('arcs:states', (_event, raw) => narrative.listArcStates(raw));
  handle('arcs:save-state', (_event, raw) => narrative.saveArcState(raw));
  handle('arcs:delete-state', (_event, raw) => narrative.deleteArcState(raw));
  handle('narrative:integrity', (_event, raw) => narrative.integrity(raw));
  handle('narrative:impact', (_event, raw) => narrative.impact(raw));

  handle('writing:chapters', (_event, raw) => writing.listChapters(raw));
  handle('writing:create-chapter', (_event, raw) => writing.createChapter(raw));
  handle('writing:update-chapter', (_event, raw) => writing.updateChapter(raw));
  handle('writing:archive-chapter', (_event, raw) => writing.archiveChapter(raw));
  handle('writing:scenes', (_event, raw) => writing.listScenes(raw));
  handle('writing:create-scene', (_event, raw) => writing.createScene(raw));
  handle('writing:update-scene', (_event, raw) => writing.updateScene(raw));
  handle('writing:archive-scene', (_event, raw) => writing.archiveScene(raw));
  handle('writing:get-scene', (_event, raw) => {
    const v = z.object({ projectId: z.string().uuid(), sceneId: z.string().uuid() }).strict().parse(raw);
    const scene = writing.getScene(v.projectId, v.sceneId);
    if (!scene) throw Error('Scene not found');
    return scene;
  });
  handle('writing:save-scene', (_event, raw) => writing.saveScene(raw));
  handle('writing:stage-recovery', (_event, raw) => writing.stageRecovery(raw));
  ipcMain.on('writing:flush-recovery', (event, raw) => {
    try {
      writing.stageRecovery(raw);
      event.returnValue = true;
    } catch {
      event.returnValue = false;
    }
  });
  handle('writing:discard-recovery', (_event, raw) => writing.discardRecovery(raw));
  handle('writing:snapshots', (_event, raw) => writing.snapshots(raw));
  handle('writing:restore-snapshot', (_event, raw) => writing.restoreSnapshot(raw));
  handle('writing:backlinks', (_event, raw) => writing.backlinks(raw));
  handle('writing:dependencies', (_event, raw) => writing.listDependencies(raw));
  handle('writing:save-dependency', (_event, raw) => writing.saveDependency(raw));
  handle('writing:delete-dependency', (_event, raw) => writing.deleteDependency(raw));
  handle('writing:goal', (_event, raw) => writing.getGoal(raw));
  handle('writing:set-goal', (_event, raw) => writing.setGoal(raw));

  handle('writing:export', async (_event, raw) => {
    const v = z.object({ projectId: z.string().uuid(), chapterId: z.string().uuid().nullable().default(null), format: z.enum(['md', 'txt', 'html']) }).strict().parse(raw);
    const chapters = writing.manuscript({ projectId: v.projectId, chapterId: v.chapterId });
    if (!chapters.length || chapters.every((c) => !c.scenes.length)) {
      throw new Error('Add at least one chapter and scene before exporting.');
    }
    const meta = db.prepare('SELECT title FROM projects WHERE id=? AND deleted_at IS NULL').get(v.projectId);
    if (!meta) throw new Error('Project not found');
    const name = chapters.length === 1 ? chapters[0].title : meta.title;
    const ext = v.format;
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export manuscript',
      defaultPath: `${name.replace(/[^\w -]/g, '').trim().slice(0, 80) || 'mythweave'}.${ext}`,
      filters: [{ name: `${ext.toUpperCase()} manuscript`, extensions: [ext] }],
    });
    if (canceled || !filePath) return { canceled: true };
    const temp = `${filePath}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temp, exportText(chapters, ext), { encoding: 'utf8', flag: 'wx' });
      await fs.rename(temp, filePath);
    } catch (error) {
      await fs.unlink(temp).catch(() => {});
      throw error;
    }
    return { canceled: false, fileName: path.basename(filePath) };
  });
}

module.exports = { registerIpc, projectInput, idInput, normalizeError };
