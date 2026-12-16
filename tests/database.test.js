import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const { migrate } = require('../electron/services/database');

describe('SQLite foundation', () => {
  it('creates migration and isolated project storage', () => {
    const db = new Database(':memory:');
    migrate(db);
    db.prepare('INSERT INTO projects(id,title) VALUES (?,?)').run('one','First');
    expect(db.prepare('SELECT title FROM projects').all()).toEqual([{ title: 'First' }]);
    expect(db.prepare('PRAGMA foreign_keys').get().foreign_keys).toBe(1);
    db.close();
  });
  it('rejects blank titles through database constraints', () => {
    const db = new Database(':memory:'); migrate(db);
    expect(() => db.prepare('INSERT INTO projects(id,title) VALUES (?,?)').run('x','')).toThrow();
    db.close();
  });
});
