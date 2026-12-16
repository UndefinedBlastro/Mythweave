import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const { migrate } = require('../electron/services/database');
const { createWorldBible } = require('../electron/services/worldBible');
const { createNarrativeService } = require('../electron/services/narrative');
const { createWritingService } = require('../electron/services/writing');

const projectId = '34dc0e7a-c70e-4fd5-bd5a-0e971cf01234';
const otherId = '44dc0e7a-c70e-4fd5-bd5a-0e971cf01234';

function setup() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON');
  migrate(db);
  db.prepare('INSERT INTO projects(id,title) VALUES (?,?),(?,?)').run(projectId, 'Chronicle', otherId, 'Other');
  return { db, world: createWorldBible(db), narrative: createNarrativeService(db) };
}

const event = (pid, title, dateOrder, extra = {}) => ({
  projectId: pid,
  title,
  dateKind: 'exact',
  dateLabel: String(dateOrder),
  dateOrder,
  certainty: 'confirmed',
  ...extra,
});

describe('Narrative intelligence', () => {
  it('flags explicit chronology conflicts without changing event order', () => {
    const { db, narrative } = setup();
    const later = narrative.saveEvent(event(projectId, 'The treaty', 10));
    const earlier = narrative.saveEvent(event(projectId, 'The first meeting', 5));
    narrative.saveConstraint({ projectId, kind: 'before', eventId: later.id, referenceEventId: earlier.id });
    const issues = narrative.checkTimeline(projectId);
    expect(issues.some((i) => i.kind === 'order_conflict' && i.severity === 'error')).toBe(true);
    expect(narrative.listEvents({ projectId })[0].title).toBe('The first meeting');
    db.close();
  });

  it('handles archived events safely in timeline and knowledge-leak checks', () => {
    const { db, world, narrative } = setup();
    const hero = world.save({ projectId, type: 'character', name: 'Ilyan' });
    const first = narrative.saveEvent(event(projectId, 'The arrival', 2, { participants: [{ entityId: hero.id, role: 'present' }] }));
    const reveal = narrative.saveEvent(event(projectId, 'The confession', 8));
    narrative.saveConstraint({ projectId, kind: 'before', eventId: reveal.id, referenceEventId: first.id });
    const claim = narrative.saveClaim({ projectId, subject: 'The envoy', predicate: 'is', value: 'the lost heir' });
    narrative.saveKnowledgeState({ projectId, claimId: claim.id, characterId: hero.id, state: 'knows', acquiredEventId: reveal.id });

    narrative.archiveEvent({ projectId, id: first.id });
    expect(() => narrative.checkTimeline(projectId)).not.toThrow();
    const issues = narrative.integrity({ projectId });
    expect(issues.some((i) => i.kind === 'knowledge_leak')).toBe(false);
    db.close();
  });

  it('filters character knowledge by a selected story point and flags a later acquisition leak', () => {
    const { db, world, narrative } = setup();
    const hero = world.save({ projectId, type: 'character', name: 'Ilyan' });
    const first = narrative.saveEvent(
      event(projectId, 'The arrival', 2, { entityId: hero.id, participants: [{ entityId: hero.id, role: 'present' }] }),
    );
    const reveal = narrative.saveEvent(event(projectId, 'The confession', 8));
    const claim = narrative.saveClaim({ projectId, subject: 'The envoy', predicate: 'is', value: 'the lost heir', truthState: 'objective_fact' });
    narrative.saveKnowledgeState({ projectId, claimId: claim.id, characterId: hero.id, state: 'knows', acquiredEventId: reveal.id });
    expect(narrative.inspectKnowledge({ projectId, characterId: hero.id, pointEventId: first.id }).characterStates).toHaveLength(0);
    expect(narrative.inspectKnowledge({ projectId, characterId: hero.id, pointEventId: reveal.id }).characterStates).toHaveLength(1);
    expect(narrative.integrity({ projectId }).some((i) => i.kind === 'knowledge_leak' && i.eventId === first.id)).toBe(true);
    db.close();
  });

  it('tracks clue-to-payoff paths and flags unintentional unresolved clues', () => {
    const { db, narrative } = setup();
    const clue = narrative.saveThread({ projectId, type: 'clue', title: 'Ash on the seal', status: 'planted' });
    const payoff = narrative.saveThread({ projectId, type: 'payoff', title: 'The forged decree' });
    const unresolved = narrative.saveThread({ projectId, type: 'mystery', title: 'Who rang the bell?' });
    narrative.saveThreadLink({ projectId, sourceThreadId: clue.id, targetThreadId: payoff.id, type: 'pays_off' });
    const issues = narrative.integrity({ projectId });
    expect(issues.some((i) => i.kind === 'clue_without_payoff' && i.threadId === clue.id)).toBe(false);
    expect(issues.some((i) => i.kind === 'payoff_without_groundwork' && i.threadId === payoff.id)).toBe(false);
    expect(issues.some((i) => i.kind === 'mystery_path_missing' && i.threadId === unresolved.id)).toBe(true);
    db.close();
  });

  it('flags cyclic scene prerequisites and stale references to archived lore', () => {
    const { db, world, narrative } = setup();
    const writing = createWritingService(db);
    const hero = world.save({ projectId, type: 'character', name: 'Ilyan' });
    const chapter = writing.createChapter({ projectId, title: 'Chapter One' });
    const a = writing.createScene({ projectId, chapterId: chapter.id, title: 'The arrival' });
    const b = writing.createScene({ projectId, chapterId: chapter.id, title: 'The confession' });
    writing.saveScene({
      projectId,
      sceneId: a.id,
      contentJson: JSON.stringify({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'entityReference', attrs: { refId: hero.id, label: hero.name } }] }],
      }),
    });
    writing.saveDependency({ projectId, sceneId: a.id, targetSceneId: b.id, type: 'prerequisite' });
    writing.saveDependency({ projectId, sceneId: b.id, targetSceneId: a.id, type: 'prerequisite' });
    world.archive({ projectId, id: hero.id });
    const issues = narrative.integrity({ projectId });
    expect(issues.some((i) => i.kind === 'scene_dependency_cycle' && i.relatedSceneIds.includes(a.id))).toBe(true);
    expect(issues.some((i) => i.kind === 'archived_entity_reference' && i.sceneId === a.id && i.entityId === hero.id)).toBe(true);
    db.close();
  });

  it('traces scene impact through scene dependencies and referenced characters', () => {
    const { db, world, narrative } = setup();
    const writing = createWritingService(db);
    const hero = world.save({ projectId, type: 'character', name: 'Ilyan' });
    const chapter = writing.createChapter({ projectId, title: 'Chapter One' });
    const setupScene = writing.createScene({ projectId, chapterId: chapter.id, title: 'The arrival' });
    const dependent = writing.createScene({ projectId, chapterId: chapter.id, title: 'The confession' });
    writing.saveScene({
      projectId,
      sceneId: setupScene.id,
      contentJson: JSON.stringify({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'entityReference', attrs: { refId: hero.id, label: hero.name } }] }],
      }),
    });
    writing.saveDependency({ projectId, sceneId: dependent.id, targetSceneId: setupScene.id, type: 'prerequisite' });
    const report = narrative.impact({ projectId, sceneId: setupScene.id });
    expect(report.affected.some((x) => x.type === 'scene' && x.id === dependent.id)).toBe(true);
    expect(report.affected.some((x) => x.type === 'entity' && x.id === hero.id)).toBe(true);
    db.close();
  });

  it('rejects cross-project participants and cross-project timeline links', () => {
    const { db, world, narrative } = setup();
    const foreign = world.save({ projectId: otherId, type: 'character', name: 'Foreign' });
    expect(() => narrative.saveEvent(event(projectId, 'Crossed boundary', 1, { participants: [{ entityId: foreign.id }] }))).toThrow(/this project/);
    db.close();
  });

  it('exposes linkId on broken thread links so stale links can be cleaned up', () => {
    const { db, narrative } = setup();
    const clue = narrative.saveThread({ projectId, type: 'clue', title: 'Broken clue' });
    const payoff = narrative.saveThread({ projectId, type: 'payoff', title: 'Archived payoff' });
    const link = narrative.saveThreadLink({ projectId, sourceThreadId: clue.id, targetThreadId: payoff.id, type: 'pays_off' });
    narrative.archiveThread({ projectId, id: payoff.id });

    const broken = narrative.integrity({ projectId }).find((i) => i.kind === 'broken_thread_link');
    expect(broken).toBeDefined();
    expect(broken.linkId).toBe(link.id);

    narrative.deleteThreadLink({ projectId, id: broken.linkId });
    expect(narrative.integrity({ projectId }).some((i) => i.kind === 'broken_thread_link')).toBe(false);
    db.close();
  });
});
