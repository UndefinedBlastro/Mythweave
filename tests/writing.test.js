import { describe, it, expect, afterEach } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const { migrate } = require('../electron/services/database');
const { createWritingService, exportText } = require('../electron/services/writing');
const { createWorldBible } = require('../electron/services/worldBible');

const doc = (text) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

describe('writing studio data', () => {
  let db;
  let writing;
  let projectId;
  let chapter;
  let scene;

  afterEach(() => {
    db?.close();
  });

  function setup() {
    db = new Database(':memory:');
    db.pragma('foreign_keys=ON');
    migrate(db);
    projectId = '11111111-1111-4111-8111-111111111111';
    db.prepare('INSERT INTO projects(id,title) VALUES (?,?)').run(projectId, 'Test story');
    writing = createWritingService(db);
    chapter = writing.createChapter({ projectId, title: 'Chapter One' });
    scene = writing.createScene({ projectId, chapterId: chapter.id, title: 'The Arrival' });
  }

  it('creates chapter and scene records with stable project ownership', () => {
    setup();
    expect(writing.listChapters({ projectId })[0].title).toBe('Chapter One');
    expect(writing.listScenes({ projectId, chapterId: chapter.id })[0].id).toBe(scene.id);
    expect(() =>
      writing.createScene({ projectId: '22222222-2222-4222-8222-222222222222', chapterId: chapter.id, title: 'Wrong project' }),
    ).toThrow();
  });

  it('stages and recovers an unsaved draft, then clears it on canonical save', () => {
    setup();
    const recovery = doc('A newer recovered passage.');
    writing.stageRecovery({ projectId, sceneId: scene.id, contentJson: recovery });
    let loaded = writing.getScene(projectId, scene.id);
    expect(loaded.has_recovery).toBe(1);
    expect(loaded.recovery_content).toContain('newer recovered');
    writing.saveScene({ projectId, sceneId: scene.id, contentJson: recovery, manual: true });
    loaded = writing.getScene(projectId, scene.id);
    expect(loaded.has_recovery).toBe(0);
    expect(loaded.word_count).toBe(4);
    expect(writing.snapshots({ projectId, sceneId: scene.id }).length).toBeGreaterThan(0);
  });

  it('indexes structured entity references and supports backlinks', () => {
    setup();
    const entity = createWorldBible(db).save({ projectId, type: 'character', name: 'Mira' });
    const contentJson = JSON.stringify({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'entityReference', attrs: { refId: entity.id, label: 'Mira' } }] }],
    });
    writing.saveScene({ projectId, sceneId: scene.id, contentJson });
    expect(writing.backlinks({ projectId, entityId: entity.id })[0].scene_title).toBe('The Arrival');
    expect(writing.getScene(projectId, scene.id).references[0].occurrences).toBe(1);
  });

  it('rejects unsafe links and references to another project', () => {
    setup();
    const unsafe = JSON.stringify({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'click', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }],
    });
    expect(() => writing.saveScene({ projectId, sceneId: scene.id, contentJson: unsafe })).toThrow(/safe/);
    const badRef = JSON.stringify({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'sceneReference', attrs: { refId: '44444444-4444-4444-8444-444444444444', label: 'Outside' } }] }],
    });
    expect(() => writing.saveScene({ projectId, sceneId: scene.id, contentJson: badRef })).toThrow(/missing scene/);
  });

  it('archives chapters/scenes and manages dependencies cleanly', () => {
    setup();
    const second = writing.createScene({ projectId, chapterId: chapter.id, title: 'The Departure' });
    const deps = writing.saveDependency({ projectId, sceneId: second.id, targetSceneId: scene.id, type: 'prerequisite' });
    expect(deps).toHaveLength(1);
    writing.deleteDependency({ projectId, id: deps[0].id });
    expect(writing.listDependencies({ projectId, sceneId: second.id })).toHaveLength(0);

    writing.archiveScene({ projectId, sceneId: second.id });
    expect(writing.listScenes({ projectId, chapterId: chapter.id })).toHaveLength(1);
    writing.archiveChapter({ projectId, id: chapter.id });
    expect(writing.listChapters({ projectId })).toHaveLength(0);
    expect(writing.listScenes({ projectId })).toHaveLength(0);
  });

  it('rejects missing project on writing goals', () => {
    setup();
    expect(() => writing.getGoal({ projectId: '99999999-9999-4999-8999-999999999999' })).toThrow(/Project not found/);
  });

  it('exports Markdown, text and escaped self-contained HTML', () => {
    setup();
    writing.saveScene({ projectId, sceneId: scene.id, contentJson: doc('<script>alert(1)</script>') });
    const chapters = writing.manuscript({ projectId, chapterId: null });
    expect(exportText(chapters, 'md')).toContain('## The Arrival');
    expect(exportText(chapters, 'txt')).toContain('<script>alert(1)</script>');
    const html = exportText(chapters, 'html');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
  });
});
