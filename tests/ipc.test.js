import { describe, it, expect, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const { migrate } = require('../electron/services/database');
const { registerIpc } = require('../electron/services/ipc');

function createHarness(options = {}) {
  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON');
  migrate(db);
  const handlers = new Map();
  const ipcMain = {
    handle: (channel, fn) => handlers.set(channel, fn),
    on: () => {},
  };
  const dialog = {
    showSaveDialog: options.showSaveDialog || (async () => ({ canceled: true })),
    showOpenDialog: options.showOpenDialog || (async () => ({ canceled: true })),
  };
  const app = { getVersion: () => '0.1.0-test' };
  const databasePath = options.databasePath || path.resolve('C:/tmp/mythweave.sqlite');
  registerIpc({ ipcMain, db, dialog, app, restoreDatabase: async () => ({ canceled: true }), databasePath });
  const invoke = (channel, raw) => handlers.get(channel)({}, raw);
  return { db, invoke, databasePath };
}

describe('IPC boundary & security controls', () => {
  let db;

  afterEach(() => {
    db?.close();
  });

  it('creates projects, computes overview telemetry, and normalizes validation errors', async () => {
    const harness = createHarness();
    db = harness.db;

    await expect(harness.invoke('projects:create', { title: '   ' })).rejects.toThrow(/Project title is required/);
    const project = await harness.invoke('projects:create', { title: 'Glass Meridian', genre: 'Fantasy' });
    const chapter = await harness.invoke('writing:create-chapter', { projectId: project.id, title: 'Chapter One' });
    const scene = await harness.invoke('writing:create-scene', { projectId: project.id, chapterId: chapter.id, title: 'Prologue' });
    await harness.invoke('writing:save-scene', {
      projectId: project.id,
      sceneId: scene.id,
      contentJson: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Storms gathered at dawn.' }] }] }),
    });

    const overview = await harness.invoke('projects:overview', { projectId: project.id });
    expect(overview.counts.words).toBe(4);
    expect(overview.counts.chapters).toBe(1);
    expect(overview.counts.scenes).toBe(1);
    expect(overview.recentScenes[0].title).toBe('Prologue');
  });

  it('prevents overwriting the active database during backup and exports valid manuscripts', async () => {
    const activePath = path.resolve('D:/tmp/active-mythweave.sqlite');
    const os = require('node:os');
    const fs = require('node:fs');
    const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mythweave-export-'));
    const exportTarget = path.join(exportDir, 'manuscript.md');
    let nextSavePath = activePath;
    const harness = createHarness({
      databasePath: activePath,
      showSaveDialog: async () => ({ canceled: false, filePath: nextSavePath }),
    });
    db = harness.db;

    await expect(harness.invoke('backup:create')).rejects.toThrow(/active database/);

    const project = await harness.invoke('projects:create', { title: 'Empty Book' });
    await expect(harness.invoke('writing:export', { projectId: project.id, format: 'md' })).rejects.toThrow(
      /Add at least one chapter and scene/,
    );

    const ch = await harness.invoke('writing:create-chapter', { projectId: project.id, title: 'Chapter One' });
    const sc = await harness.invoke('writing:create-scene', { projectId: project.id, chapterId: ch.id, title: 'Opening' });
    await harness.invoke('writing:save-scene', {
      projectId: project.id,
      sceneId: sc.id,
      contentJson: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First lines.' }] }] }),
    });
    nextSavePath = exportTarget;
    const exported = await harness.invoke('writing:export', { projectId: project.id, format: 'md' });
    expect(exported).toEqual({ canceled: false, fileName: 'manuscript.md' });
    expect(fs.readFileSync(exportTarget, 'utf8')).toContain('# Chapter One');
    fs.rmSync(exportDir, { recursive: true, force: true });
  });
});
