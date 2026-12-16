import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const { migrate } = require('../electron/services/database');
const { createWorldBible } = require('../electron/services/worldBible');

const ids = {
  project: '14dc0e7a-c70e-4fd5-bd5a-0e971cf01234',
  other: '24dc0e7a-c70e-4fd5-bd5a-0e971cf01234',
};

function setup() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON');
  migrate(db);
  db.prepare('INSERT INTO projects(id,title) VALUES (?,?),(?,?)').run(ids.project, 'One', ids.other, 'Two');
  return { db, world: createWorldBible(db) };
}

describe('World Bible repository', () => {
  it('stores typed entries, searchable details, tags, and edit history', () => {
    const { db, world } = setup();
    const character = world.save({
      projectId: ids.project,
      type: 'character',
      name: 'Mara Venn',
      details: { secrets: 'Knows the old map' },
      tags: ['pilot', 'secret'],
    });
    expect(world.list({ projectId: ids.project, search: 'old map' })).toHaveLength(1);
    expect(world.tags({ projectId: ids.project }).map((t) => t.name)).toEqual(['pilot', 'secret']);
    world.save({
      projectId: ids.project,
      id: character.id,
      type: character.type,
      name: character.name,
      details: character.details,
      tags: character.tags,
      canonStatus: 'provisional',
      summary: 'Updated',
    });
    expect(world.history({ projectId: ids.project, id: character.id })).toHaveLength(1);
    db.close();
  });

  it('deduplicates case-insensitive tags and rejects duplicate active names cleanly', () => {
    const { db, world } = setup();
    const saved = world.save({
      projectId: ids.project,
      type: 'character',
      name: 'Kael',
      tags: ['Navigator', 'navigator', '  navigator  '],
    });
    expect(saved.tags).toEqual(['Navigator']);
    expect(() =>
      world.save({
        projectId: ids.project,
        type: 'character',
        name: 'kael',
      }),
    ).toThrow(/already exists/);
    db.close();
  });

  it('rejects relationships across projects and invalid date ranges', () => {
    const { db, world } = setup();
    const mara = world.save({ projectId: ids.project, type: 'character', name: 'Mara' });
    const local = world.save({ projectId: ids.project, type: 'location', name: 'The Drowned Archive' });
    const foreign = world.save({ projectId: ids.other, type: 'faction', name: 'The Glass Court' });
    world.saveRelationship({ projectId: ids.project, sourceId: mara.id, targetId: local.id, type: 'protects' });
    expect(world.listRelationships({ projectId: ids.project })).toHaveLength(1);
    expect(() => world.saveRelationship({ projectId: ids.project, sourceId: mara.id, targetId: foreign.id, type: 'knows' })).toThrow(/endpoints/);
    expect(() =>
      world.saveRelationship({
        projectId: ids.project,
        sourceId: mara.id,
        targetId: local.id,
        type: 'visited',
        startDate: '2026-05-10',
        endDate: '2026-05-01',
      }),
    ).toThrow(/End date/);
    expect(world.list({ projectId: ids.other })).toHaveLength(1);
    db.close();
  });

  it('prevents updating another project entry by id', () => {
    const { db, world } = setup();
    const entity = world.save({ projectId: ids.other, type: 'faction', name: 'The Glass Court' });
    expect(() => world.save({ projectId: ids.project, id: entity.id, type: entity.type, name: 'Overwritten' })).toThrow(
      /not found in this project/,
    );
    db.close();
  });
});
