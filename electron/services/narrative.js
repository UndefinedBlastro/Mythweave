const { randomUUID } = require('node:crypto');
const { z } = require('zod');

const uuid = z.string().uuid();

const eventInput = z
  .object({
    projectId: uuid,
    id: uuid.optional(),
    title: z.string().trim().min(1, 'Event title is required.').max(180),
    description: z.string().max(4000).default(''),
    dateKind: z.enum(['exact', 'approximate', 'range', 'unknown', 'relative']).default('unknown'),
    dateLabel: z.string().max(120).default(''),
    dateOrder: z.number().finite().nullable().default(null),
    rangeEnd: z.number().finite().nullable().default(null),
    certainty: z.enum(['confirmed', 'probable', 'uncertain', 'disputed']).default('confirmed'),
    scale: z.enum(['world', 'civilization', 'political', 'biography', 'main_plot', 'arc', 'chapter_scene']).default('main_plot'),
    entityId: uuid.nullable().default(null),
    status: z.enum(['planned', 'canon', 'tentative', 'archived']).default('planned'),
    participants: z
      .array(z.object({ entityId: uuid, role: z.string().max(100).default('participant') }).strict())
      .max(100)
      .default([]),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.rangeEnd !== null && v.dateOrder !== null && v.rangeEnd < v.dateOrder) {
      ctx.addIssue({ code: 'custom', message: 'Range end must not precede its start', path: ['rangeEnd'] });
    }
    if (v.dateKind === 'range' && (v.dateOrder === null || v.rangeEnd === null)) {
      ctx.addIssue({ code: 'custom', message: 'Range events need a start and end order', path: ['rangeEnd'] });
    }
  });

const constraintInput = z
  .object({
    projectId: uuid,
    id: uuid.optional(),
    kind: z.enum(['before', 'during', 'age_at_least']),
    eventId: uuid,
    referenceEventId: uuid.nullable().default(null),
    characterId: uuid.nullable().default(null),
    minimumAge: z.number().finite().min(0).max(1000).nullable().default(null),
    birthOrder: z.number().finite().nullable().default(null),
    explanation: z.string().max(2000).default(''),
    intentional: z.boolean().default(false),
  })
  .strict();

const claimInput = z
  .object({
    projectId: uuid,
    id: uuid.optional(),
    subject: z.string().trim().min(1, 'Subject is required.').max(180),
    predicate: z.string().trim().min(1, 'Predicate is required.').max(180),
    value: z.string().max(4000).default(''),
    provenance: z.string().max(3000).default(''),
    confidence: z.number().finite().min(0).max(1).nullable().default(null),
    truthState: z
      .enum([
        'objective_fact',
        'author_fact',
        'public_account',
        'false_belief',
        'rumor',
        'disputed_account',
        'author_hypothesis',
        'unresolved_mystery',
      ])
      .default('author_fact'),
    timePeriod: z.string().max(180).default(''),
    subjectEntityId: uuid.nullable().default(null),
    relatedEntityIds: z.array(uuid).max(100).default([]),
    audienceEventId: uuid.nullable().default(null),
    audienceNote: z.string().max(2000).default(''),
  })
  .strict();

const stateInput = z
  .object({
    projectId: uuid,
    id: uuid.optional(),
    claimId: uuid,
    characterId: uuid,
    state: z.enum(['knows', 'believes', 'suspects', 'misunderstands', 'conceals', 'falsely_believes', 'publicly_accepts']),
    acquiredEventId: uuid.nullable().default(null),
    note: z.string().max(2000).default(''),
    approvedException: z.string().max(1000).default(''),
  })
  .strict();

const threadInput = z
  .object({
    projectId: uuid,
    id: uuid.optional(),
    type: z.enum(['clue', 'mystery', 'revelation', 'payoff', 'arc', 'theme', 'motif']),
    title: z.string().trim().min(1, 'Title is required.').max(180),
    description: z.string().max(4000).default(''),
    status: z.enum(['idea', 'planned', 'planted', 'reinforced', 'revealed', 'paid_off', 'abandoned', 'unresolved']).default('idea'),
    explanation: z.string().max(4000).default(''),
    intendedInterpretation: z.string().max(2000).default(''),
    alternativeInterpretation: z.string().max(2000).default(''),
    earliestRevealEventId: uuid.nullable().default(null),
    firstAppearanceEventId: uuid.nullable().default(null),
    optional: z.boolean().default(false),
    intentionalAmbiguity: z.boolean().default(false),
    futureInstallment: z.boolean().default(false),
    confidence: z.number().finite().min(0).max(1).nullable().default(null),
    notes: z.string().max(4000).default(''),
    entityIds: z.array(uuid).max(100).default([]),
    eventRoles: z.array(z.object({ eventId: uuid, role: z.string().max(80).default('appearance') }).strict()).max(100).default([]),
  })
  .strict();

const threadLinkInput = z
  .object({
    projectId: uuid,
    id: uuid.optional(),
    sourceThreadId: uuid,
    targetThreadId: uuid,
    type: z.enum(['reinforces', 'raises', 'reveals', 'consequence', 'pays_off', 'depends_on', 'parallels', 'contradicts']),
    description: z.string().max(2000).default(''),
    intentional: z.boolean().default(false),
  })
  .strict();

const arcStateInput = z
  .object({
    projectId: uuid,
    id: uuid.optional(),
    arcId: uuid,
    characterId: uuid,
    eventId: uuid.nullable().default(null),
    beliefBefore: z.string().max(2000).default(''),
    challenge: z.string().max(2000).default(''),
    choice: z.string().max(2000).default(''),
    cost: z.string().max(2000).default(''),
    change: z.string().max(2000).default(''),
    unresolved: z.string().max(2000).default(''),
  })
  .strict();

function groupBy(rows, key) {
  const map = new Map();
  for (const row of rows) {
    const k = row[key];
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(row);
  }
  return map;
}

function createNarrativeService(db) {
  const hasProject = db.prepare('SELECT 1 FROM projects WHERE id=? AND deleted_at IS NULL');
  const hasActive = (table, id, projectId) =>
    db.prepare(`SELECT 1 FROM ${table} WHERE id=? AND project_id=? AND deleted_at IS NULL`).get(id, projectId);

  function saveEvent(raw) {
    const v = eventInput.parse(raw);
    if (!hasProject.get(v.projectId)) throw Error('Project not found');
    if (v.entityId && !hasActive('entities', v.entityId, v.projectId)) {
      throw Error('Linked entity must belong to this project');
    }
    const uniqueParticipants = new Map();
    for (const p of v.participants) {
      if (!hasActive('entities', p.entityId, v.projectId)) {
        throw Error('Participants must be active entities in this project');
      }
      uniqueParticipants.set(p.entityId, p.role);
    }
    const id = v.id || randomUUID();
    if (v.id && !hasActive('narrative_events', id, v.projectId)) throw Error('Event not found in this project');

    const run = db.transaction(() => {
      db.prepare(
        `INSERT INTO narrative_events(id,project_id,title,description,date_kind,date_label,date_order,range_end,certainty,scale,entity_id,status) VALUES (@id,@projectId,@title,@description,@dateKind,@dateLabel,@dateOrder,@rangeEnd,@certainty,@scale,@entityId,@status) ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,date_kind=excluded.date_kind,date_label=excluded.date_label,date_order=excluded.date_order,range_end=excluded.range_end,certainty=excluded.certainty,scale=excluded.scale,entity_id=excluded.entity_id,status=excluded.status,updated_at=datetime('now')`,
      ).run({ ...v, id });
      db.prepare('DELETE FROM event_participants WHERE event_id=? AND project_id=?').run(id, v.projectId);
      for (const [entityId, role] of uniqueParticipants) {
        db.prepare('INSERT INTO event_participants(project_id,event_id,entity_id,role) VALUES (?,?,?,?)').run(
          v.projectId,
          id,
          entityId,
          role,
        );
      }
      return id;
    });
    run();
    return getEvent(v.projectId, id);
  }

  function getEvent(projectId, id) {
    const row = db.prepare('SELECT * FROM narrative_events WHERE id=? AND project_id=? AND deleted_at IS NULL').get(id, projectId);
    if (!row) return null;
    return {
      ...row,
      participants: db
        .prepare(
          'SELECT ep.entity_id,ep.role,e.name,e.type FROM event_participants ep JOIN entities e ON e.id=ep.entity_id AND e.project_id=ep.project_id WHERE ep.project_id=? AND ep.event_id=? AND e.deleted_at IS NULL ORDER BY e.name',
        )
        .all(projectId, id),
    };
  }

  function listEvents(raw) {
    const { projectId, scale } = z
      .object({
        projectId: uuid,
        scale: z.enum(['world', 'civilization', 'political', 'biography', 'main_plot', 'arc', 'chapter_scene']).optional(),
      })
      .strict()
      .parse(raw);

    const events = db
      .prepare(
        `SELECT * FROM narrative_events WHERE project_id=? AND deleted_at IS NULL ${scale ? 'AND scale=?' : ''} ORDER BY date_order IS NULL,date_order,created_at`,
      )
      .all(...(scale ? [projectId, scale] : [projectId]));
    if (!events.length) return [];

    const participants = db
      .prepare(
        'SELECT ep.event_id,ep.entity_id,ep.role,x.name,x.type FROM event_participants ep JOIN entities x ON x.id=ep.entity_id AND x.project_id=ep.project_id WHERE ep.project_id=? AND x.deleted_at IS NULL ORDER BY x.name',
      )
      .all(projectId);
    const byEvent = groupBy(participants, 'event_id');
    return events.map((e) => ({
      ...e,
      participants: (byEvent.get(e.id) || []).map(({ entity_id, role, name, type }) => ({ entity_id, role, name, type })),
    }));
  }

  function archiveEvent(raw) {
    const { projectId, id } = z.object({ projectId: uuid, id: uuid }).strict().parse(raw);
    const result = db
      .prepare("UPDATE narrative_events SET deleted_at=datetime('now'),updated_at=datetime('now') WHERE id=? AND project_id=? AND deleted_at IS NULL")
      .run(id, projectId);
    if (!result.changes) throw Error('Event not found in this project');
    return { archived: true };
  }

  function saveConstraint(raw) {
    const v = constraintInput.parse(raw);
    if (!hasActive('narrative_events', v.eventId, v.projectId)) throw Error('Event must belong to this project');
    if (v.referenceEventId && !hasActive('narrative_events', v.referenceEventId, v.projectId)) {
      throw Error('Reference event must belong to this project');
    }
    if (v.characterId) {
      const c = db.prepare('SELECT type FROM entities WHERE id=? AND project_id=? AND deleted_at IS NULL').get(v.characterId, v.projectId);
      if (!c || c.type !== 'character') throw Error('Age constraints need a character from this project');
    }
    if (
      (v.kind === 'before' && !v.referenceEventId) ||
      (v.kind === 'during' && !v.referenceEventId) ||
      (v.kind === 'age_at_least' && (!v.characterId || v.minimumAge === null || v.birthOrder === null))
    ) {
      throw Error('This constraint is missing required fields');
    }
    if (v.referenceEventId && v.referenceEventId === v.eventId) {
      throw Error('An event constraint cannot reference itself');
    }
    const id = v.id || randomUUID();
    if (v.id && !db.prepare('SELECT 1 FROM chronology_constraints WHERE id=? AND project_id=?').get(id, v.projectId)) {
      throw Error('Constraint not found in this project');
    }
    db.prepare(
      `INSERT INTO chronology_constraints(id,project_id,kind,event_id,reference_event_id,character_id,minimum_age,birth_order,explanation,intentional) VALUES (@id,@projectId,@kind,@eventId,@referenceEventId,@characterId,@minimumAge,@birthOrder,@explanation,@intentional) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,event_id=excluded.event_id,reference_event_id=excluded.reference_event_id,character_id=excluded.character_id,minimum_age=excluded.minimum_age,birth_order=excluded.birth_order,explanation=excluded.explanation,intentional=excluded.intentional`,
    ).run({ ...v, id, intentional: +v.intentional });
    return db.prepare('SELECT * FROM chronology_constraints WHERE id=?').get(id);
  }

  function listConstraints(raw) {
    const { projectId } = z.object({ projectId: uuid }).strict().parse(raw);
    return db
      .prepare(
        `SELECT c.*,a.title AS event_title,b.title AS reference_title,x.name AS character_name FROM chronology_constraints c JOIN narrative_events a ON a.id=c.event_id AND a.project_id=c.project_id AND a.deleted_at IS NULL LEFT JOIN narrative_events b ON b.id=c.reference_event_id AND b.project_id=c.project_id AND b.deleted_at IS NULL LEFT JOIN entities x ON x.id=c.character_id AND x.project_id=c.project_id AND x.deleted_at IS NULL WHERE c.project_id=? ORDER BY a.date_order,a.title`,
      )
      .all(projectId);
  }

  function deleteConstraint(raw) {
    const { projectId, id } = z.object({ projectId: uuid, id: uuid }).strict().parse(raw);
    const result = db.prepare('DELETE FROM chronology_constraints WHERE id=? AND project_id=?').run(id, projectId);
    if (!result.changes) throw Error('Constraint not found in this project');
    return { deleted: true };
  }

  function checkTimeline(projectId) {
    const events = listEvents({ projectId });
    const byId = new Map(events.map((e) => [e.id, e]));
    const issues = [];

    for (const e of events) {
      if (e.date_kind === 'range' && e.date_order !== null && e.range_end !== null && e.range_end < e.date_order) {
        issues.push({
          severity: 'error',
          kind: 'invalid_range',
          title: `Invalid date range: ${e.title}`,
          eventId: e.id,
          explanation: 'The range end is earlier than its start.',
        });
      }
    }

    for (const c of listConstraints({ projectId })) {
      if (c.intentional) continue;
      const a = byId.get(c.event_id);
      const b = c.reference_event_id ? byId.get(c.reference_event_id) : null;
      if (!a) continue;

      if (c.kind === 'before') {
        if (!b) continue;
        if (a.date_order === null || b.date_order === null) {
          issues.push({
            severity: 'note',
            kind: 'unknown_order',
            title: `Chronology needs review: ${a.title} / ${b.title}`,
            eventId: a.id,
            referenceEventId: b.id,
            explanation: 'At least one event has no numeric order, so the before constraint cannot be confirmed.',
          });
        } else if (a.date_order >= b.date_order) {
          issues.push({
            severity: a.certainty === 'confirmed' && b.certainty === 'confirmed' ? 'error' : 'warning',
            kind: 'order_conflict',
            title: `${a.title} is not before ${b.title}`,
            eventId: a.id,
            referenceEventId: b.id,
            explanation: `Recorded order ${a.date_order} is not earlier than ${b.date_order}. The constraint is preserved for you to resolve.`,
          });
        }
      }

      if (c.kind === 'during') {
        if (!b) continue;
        if (a.date_order === null || b.date_order === null || b.range_end === null) {
          issues.push({
            severity: 'note',
            kind: 'unknown_range',
            title: `Containment needs review: ${a.title}`,
            eventId: a.id,
            referenceEventId: b.id,
            explanation: 'A date or range boundary is unknown, so containment cannot be checked.',
          });
        } else if (a.date_order < b.date_order || (a.range_end ?? a.date_order) > b.range_end) {
          issues.push({
            severity: 'warning',
            kind: 'outside_range',
            title: `${a.title} falls outside ${b.title}`,
            eventId: a.id,
            referenceEventId: b.id,
            explanation: 'The recorded event bounds do not fit inside the reference event range.',
          });
        }
      }

      if (c.kind === 'age_at_least') {
        if (!c.character_name) continue;
        if (a.date_order === null) {
          issues.push({
            severity: 'note',
            kind: 'unknown_age',
            title: `Age at ${a.title} is unknown`,
            eventId: a.id,
            explanation: 'The event has no numeric order; the minimum-age constraint cannot be checked.',
          });
        } else {
          const age = a.date_order - c.birth_order;
          if (age < c.minimum_age) {
            issues.push({
              severity: a.certainty === 'confirmed' ? 'error' : 'warning',
              kind: 'age_conflict',
              title: `${c.character_name} is too young at ${a.title}`,
              eventId: a.id,
              explanation: `Recorded age is ${age}; the constraint requires at least ${c.minimum_age}.`,
            });
          }
        }
      }
    }

    return issues;
  }

  function addStructuralIntegrityIssues(projectId, issues) {
    const archivedRefs = db
      .prepare(
        `SELECT r.scene_id,s.title AS scene_title,r.entity_id,e.name AS entity_name FROM scene_entity_refs r JOIN scenes s ON s.id=r.scene_id AND s.project_id=r.project_id JOIN chapters c ON c.id=s.chapter_id AND c.project_id=s.project_id JOIN entities e ON e.id=r.entity_id AND e.project_id=r.project_id WHERE r.project_id=? AND s.deleted_at IS NULL AND c.deleted_at IS NULL AND e.deleted_at IS NOT NULL`,
      )
      .all(projectId);
    for (const r of archivedRefs) {
      issues.push({
        severity: 'warning',
        kind: 'archived_entity_reference',
        title: `${r.scene_title} references archived entry ${r.entity_name}`,
        sceneId: r.scene_id,
        entityId: r.entity_id,
        explanation:
          'This active scene still contains a structured reference to an archived World Bible entry. Restore the entry or remove the reference.',
      });
    }

    const archivedSceneRefs = db
      .prepare(
        `SELECT r.scene_id,s.title AS scene_title,r.target_scene_id,t.title AS target_title FROM scene_scene_refs r JOIN scenes s ON s.id=r.scene_id AND s.project_id=r.project_id JOIN chapters c ON c.id=s.chapter_id AND c.project_id=s.project_id JOIN scenes t ON t.id=r.target_scene_id AND t.project_id=r.project_id WHERE r.project_id=? AND s.deleted_at IS NULL AND c.deleted_at IS NULL AND t.deleted_at IS NOT NULL`,
      )
      .all(projectId);
    for (const r of archivedSceneRefs) {
      issues.push({
        severity: 'warning',
        kind: 'archived_scene_reference',
        title: `${r.scene_title} links to archived scene ${r.target_title}`,
        sceneId: r.scene_id,
        referenceSceneId: r.target_scene_id,
        explanation: 'This active scene contains a structured link to an archived scene.',
      });
    }

    const deps = db
      .prepare(
        `SELECT d.scene_id,d.depends_on_scene_id,d.type,d.description,d.intentional,a.title AS scene_title,a.status AS scene_status,b.title AS prerequisite_title,b.status AS prerequisite_status FROM scene_dependencies d JOIN scenes a ON a.id=d.scene_id AND a.project_id=d.project_id JOIN scenes b ON b.id=d.depends_on_scene_id AND b.project_id=d.project_id WHERE d.project_id=? AND a.deleted_at IS NULL AND b.deleted_at IS NULL`,
      )
      .all(projectId);

    const graph = new Map();
    for (const d of deps) {
      if (d.type === 'prerequisite' && !d.intentional) {
        if (!graph.has(d.scene_id)) graph.set(d.scene_id, []);
        graph.get(d.scene_id).push(d.depends_on_scene_id);
        if (['drafting', 'revising', 'complete'].includes(d.scene_status) && ['idea', 'planned'].includes(d.prerequisite_status)) {
          issues.push({
            severity: 'warning',
            kind: 'prerequisite_not_ready',
            title: `${d.scene_title} may depend on unfinished scene ${d.prerequisite_title}`,
            sceneId: d.scene_id,
            referenceSceneId: d.depends_on_scene_id,
            explanation: `The dependent scene is ${d.scene_status}, while its prerequisite is ${d.prerequisite_status}. Check that the necessary setup is already established.`,
          });
        }
      }
    }

    const visiting = new Set();
    const visited = new Set();
    const reported = new Set();
    function visit(id, path = []) {
      if (visiting.has(id)) {
        const cycle = path.slice(path.indexOf(id)).concat(id);
        const key = [...new Set(cycle)].sort().join(':');
        if (!reported.has(key)) {
          reported.add(key);
          issues.push({
            severity: 'error',
            kind: 'scene_dependency_cycle',
            title: 'Circular scene prerequisites',
            sceneId: id,
            relatedSceneIds: [...new Set(cycle)],
            explanation: `These prerequisite links form a cycle: ${cycle.map((x) => deps.find((d) => d.scene_id === x)?.scene_title || 'scene').join(' → ')}. Remove or reclassify one dependency.`,
          });
        }
        return;
      }
      if (visited.has(id)) return;
      visiting.add(id);
      for (const next of graph.get(id) || []) visit(next, [...path, id]);
      visiting.delete(id);
      visited.add(id);
    }
    for (const id of graph.keys()) visit(id);

    const brokenLinks = db
      .prepare(
        `SELECT l.id,l.source_thread_id,l.target_thread_id,a.title AS source_title,b.title AS target_title FROM thread_links l LEFT JOIN narrative_threads a ON a.id=l.source_thread_id AND a.project_id=l.project_id AND a.deleted_at IS NULL LEFT JOIN narrative_threads b ON b.id=l.target_thread_id AND b.project_id=l.project_id AND b.deleted_at IS NULL WHERE l.project_id=? AND (a.id IS NULL OR b.id IS NULL)`,
      )
      .all(projectId);
    for (const l of brokenLinks) {
      issues.push({
        severity: 'warning',
        kind: 'broken_thread_link',
        title: `Story-thread link is broken: ${l.source_title || 'Archived thread'} → ${l.target_title || 'Archived thread'}`,
        linkId: l.id,
        threadId: l.source_thread_id,
        relatedThreadId: l.target_thread_id,
        explanation: 'One endpoint of this narrative link has been archived or removed. Restore the thread or remove the stale link.',
      });
    }
  }

  function saveClaim(raw) {
    const v = claimInput.parse(raw);
    if (!hasProject.get(v.projectId)) throw Error('Project not found');
    if (v.audienceEventId && !hasActive('narrative_events', v.audienceEventId, v.projectId)) {
      throw Error('Audience reveal event must belong to this project');
    }
    if (v.subjectEntityId && !hasActive('entities', v.subjectEntityId, v.projectId)) {
      throw Error('Subject entity must belong to this project');
    }
    for (const id of v.relatedEntityIds) {
      if (!hasActive('entities', id, v.projectId)) throw Error('Related entities must belong to this project');
    }
    const id = v.id || randomUUID();
    if (v.id && !db.prepare('SELECT 1 FROM knowledge_claims WHERE id=? AND project_id=? AND deleted_at IS NULL').get(id, v.projectId)) {
      throw Error('Claim not found in this project');
    }
    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO knowledge_claims(id,project_id,subject,predicate,value,provenance,confidence,truth_state,time_period,audience_event_id,audience_note) VALUES (@id,@projectId,@subject,@predicate,@value,@provenance,@confidence,@truthState,@timePeriod,@audienceEventId,@audienceNote) ON CONFLICT(id) DO UPDATE SET subject=excluded.subject,predicate=excluded.predicate,value=excluded.value,provenance=excluded.provenance,confidence=excluded.confidence,truth_state=excluded.truth_state,time_period=excluded.time_period,audience_event_id=excluded.audience_event_id,audience_note=excluded.audience_note,updated_at=datetime('now')`,
      ).run({ ...v, id });
      db.prepare('DELETE FROM claim_entities WHERE claim_id=? AND project_id=?').run(id, v.projectId);
      if (v.subjectEntityId) {
        db.prepare("INSERT INTO claim_entities(project_id,claim_id,entity_id,role) VALUES (?,?,?,'subject')").run(
          v.projectId,
          id,
          v.subjectEntityId,
        );
      }
      for (const eid of new Set(v.relatedEntityIds)) {
        db.prepare("INSERT INTO claim_entities(project_id,claim_id,entity_id,role) VALUES (?,?,?,'related')").run(v.projectId, id, eid);
      }
    });
    tx();
    return getClaim(v.projectId, id);
  }

  function getClaim(projectId, id) {
    const row = db.prepare('SELECT * FROM knowledge_claims WHERE id=? AND project_id=? AND deleted_at IS NULL').get(id, projectId);
    if (!row) return null;
    return {
      ...row,
      entities: db
        .prepare(
          'SELECT ce.entity_id,ce.role,e.name,e.type FROM claim_entities ce JOIN entities e ON e.id=ce.entity_id AND e.project_id=ce.project_id WHERE ce.project_id=? AND ce.claim_id=? AND e.deleted_at IS NULL',
        )
        .all(projectId, id),
    };
  }

  function listClaims(raw) {
    const { projectId } = z.object({ projectId: uuid }).strict().parse(raw);
    const claims = db
      .prepare('SELECT * FROM knowledge_claims WHERE project_id=? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 500')
      .all(projectId);
    if (!claims.length) return [];
    const entities = db
      .prepare(
        'SELECT ce.claim_id,ce.entity_id,ce.role,e.name,e.type FROM claim_entities ce JOIN entities e ON e.id=ce.entity_id AND e.project_id=ce.project_id WHERE ce.project_id=? AND e.deleted_at IS NULL',
      )
      .all(projectId);
    const byClaim = groupBy(entities, 'claim_id');
    return claims.map((c) => ({
      ...c,
      entities: (byClaim.get(c.id) || []).map(({ entity_id, role, name, type }) => ({ entity_id, role, name, type })),
    }));
  }

  function archiveClaim(raw) {
    const { projectId, id } = z.object({ projectId: uuid, id: uuid }).strict().parse(raw);
    const result = db
      .prepare("UPDATE knowledge_claims SET deleted_at=datetime('now'),updated_at=datetime('now') WHERE id=? AND project_id=? AND deleted_at IS NULL")
      .run(id, projectId);
    if (!result.changes) throw Error('Claim not found in this project');
    return { archived: true };
  }

  function saveKnowledgeState(raw) {
    const v = stateInput.parse(raw);
    if (!db.prepare('SELECT 1 FROM knowledge_claims WHERE id=? AND project_id=? AND deleted_at IS NULL').get(v.claimId, v.projectId)) {
      throw Error('Claim must belong to this project');
    }
    const ch = db.prepare("SELECT 1 FROM entities WHERE id=? AND project_id=? AND type='character' AND deleted_at IS NULL").get(v.characterId, v.projectId);
    if (!ch) throw Error('Knowledge states must belong to a character in this project');
    if (v.acquiredEventId && !hasActive('narrative_events', v.acquiredEventId, v.projectId)) {
      throw Error('Acquisition event must belong to this project');
    }
    const id = v.id || randomUUID();
    if (v.id && !db.prepare('SELECT 1 FROM knowledge_states WHERE id=? AND project_id=?').get(id, v.projectId)) {
      throw Error('Knowledge state not found in this project');
    }
    const existingCombo = db
      .prepare('SELECT id FROM knowledge_states WHERE claim_id=? AND character_id=? AND state=? AND project_id=? AND id<>?')
      .get(v.claimId, v.characterId, v.state, v.projectId, id);
    if (existingCombo) {
      throw Error('This character already has that knowledge state recorded for this claim.');
    }
    db.prepare(
      `INSERT INTO knowledge_states(id,project_id,claim_id,character_id,state,acquired_event_id,note,approved_exception) VALUES (@id,@projectId,@claimId,@characterId,@state,@acquiredEventId,@note,@approvedException) ON CONFLICT(id) DO UPDATE SET state=excluded.state,acquired_event_id=excluded.acquired_event_id,note=excluded.note,approved_exception=excluded.approved_exception`,
    ).run({ ...v, id });
    return db.prepare('SELECT * FROM knowledge_states WHERE id=?').get(id);
  }

  function deleteKnowledgeState(raw) {
    const { projectId, id } = z.object({ projectId: uuid, id: uuid }).strict().parse(raw);
    const result = db.prepare('DELETE FROM knowledge_states WHERE id=? AND project_id=?').run(id, projectId);
    if (!result.changes) throw Error('Knowledge state not found in this project');
    return { deleted: true };
  }

  function inspectKnowledge(raw) {
    const { projectId, characterId, pointEventId } = z
      .object({ projectId: uuid, characterId: uuid.nullable().default(null), pointEventId: uuid.nullable().default(null) })
      .strict()
      .parse(raw);
    const point = pointEventId ? hasActive('narrative_events', pointEventId, projectId) : null;
    if (pointEventId && !point) throw Error('Story point must be an event in this project');
    const order = pointEventId ? db.prepare('SELECT date_order FROM narrative_events WHERE id=?').get(pointEventId).date_order : null;

    const states = db
      .prepare(
        `SELECT ks.*,kc.subject,kc.predicate,kc.value,kc.truth_state,kc.provenance,kc.audience_event_id,ce.date_order AS acquired_order,ce.title AS acquired_title,ch.name AS character_name FROM knowledge_states ks JOIN knowledge_claims kc ON kc.id=ks.claim_id AND kc.project_id=ks.project_id LEFT JOIN narrative_events ce ON ce.id=ks.acquired_event_id AND ce.project_id=ks.project_id AND ce.deleted_at IS NULL JOIN entities ch ON ch.id=ks.character_id AND ch.project_id=ks.project_id AND ch.deleted_at IS NULL WHERE ks.project_id=? AND kc.deleted_at IS NULL ${characterId ? 'AND ks.character_id=?' : ''} AND (ks.acquired_event_id IS NULL OR ? IS NULL OR ce.date_order IS NULL OR ce.date_order<=?) ORDER BY ch.name,kc.subject`,
      )
      .all(...(characterId ? [projectId, characterId, order, order] : [projectId, order, order]));

    const audience = db
      .prepare(
        `SELECT kc.*,ae.title AS revealed_at,ae.date_order AS reveal_order FROM knowledge_claims kc JOIN narrative_events ae ON ae.id=kc.audience_event_id AND ae.project_id=kc.project_id AND ae.deleted_at IS NULL WHERE kc.project_id=? AND kc.deleted_at IS NULL AND kc.audience_event_id IS NOT NULL AND (? IS NULL OR ae.date_order IS NULL OR ae.date_order<=?) ORDER BY ae.date_order`,
      )
      .all(projectId, order, order);

    return { pointEventId, pointOrder: order, characterStates: states, audienceClaims: audience };
  }

  function saveThread(raw) {
    const v = threadInput.parse(raw);
    if (!hasProject.get(v.projectId)) throw Error('Project not found');
    for (const eid of v.entityIds) {
      if (!hasActive('entities', eid, v.projectId)) throw Error('Linked entities must belong to this project');
    }
    for (const id of [v.earliestRevealEventId, v.firstAppearanceEventId, ...v.eventRoles.map((x) => x.eventId)].filter(Boolean)) {
      if (!hasActive('narrative_events', id, v.projectId)) throw Error('Linked events must belong to this project');
    }
    const id = v.id || randomUUID();
    if (v.id && !db.prepare('SELECT 1 FROM narrative_threads WHERE id=? AND project_id=? AND deleted_at IS NULL').get(id, v.projectId)) {
      throw Error('Narrative thread not found in this project');
    }

    const uniqueRoles = new Map();
    for (const ev of v.eventRoles) {
      uniqueRoles.set(`${ev.eventId}:${ev.role}`, ev);
    }

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO narrative_threads(id,project_id,type,title,description,status,explanation,intended_interpretation,alternative_interpretation,earliest_reveal_event_id,first_appearance_event_id,optional,intentional_ambiguity,future_installment,confidence,notes) VALUES (@id,@projectId,@type,@title,@description,@status,@explanation,@intendedInterpretation,@alternativeInterpretation,@earliestRevealEventId,@firstAppearanceEventId,@optional,@intentionalAmbiguity,@futureInstallment,@confidence,@notes) ON CONFLICT(id) DO UPDATE SET type=excluded.type,title=excluded.title,description=excluded.description,status=excluded.status,explanation=excluded.explanation,intended_interpretation=excluded.intended_interpretation,alternative_interpretation=excluded.alternative_interpretation,earliest_reveal_event_id=excluded.earliest_reveal_event_id,first_appearance_event_id=excluded.first_appearance_event_id,optional=excluded.optional,intentional_ambiguity=excluded.intentional_ambiguity,future_installment=excluded.future_installment,confidence=excluded.confidence,notes=excluded.notes,updated_at=datetime('now')`,
      ).run({ ...v, id, optional: +v.optional, intentionalAmbiguity: +v.intentionalAmbiguity, futureInstallment: +v.futureInstallment });
      db.prepare('DELETE FROM thread_entities WHERE thread_id=? AND project_id=?').run(id, v.projectId);
      db.prepare('DELETE FROM thread_events WHERE thread_id=? AND project_id=?').run(id, v.projectId);
      for (const eid of new Set(v.entityIds)) {
        db.prepare("INSERT INTO thread_entities(project_id,thread_id,entity_id,role) VALUES (?,?,?,'related')").run(v.projectId, id, eid);
      }
      for (const ev of uniqueRoles.values()) {
        db.prepare('INSERT INTO thread_events(project_id,thread_id,event_id,role) VALUES (?,?,?,?)').run(v.projectId, id, ev.eventId, ev.role);
      }
    });
    tx();
    return getThread(v.projectId, id);
  }

  function getThread(projectId, id) {
    const row = db.prepare('SELECT * FROM narrative_threads WHERE id=? AND project_id=? AND deleted_at IS NULL').get(id, projectId);
    if (!row) return null;
    return {
      ...row,
      entities: db
        .prepare(
          'SELECT te.entity_id,e.name,e.type,te.role FROM thread_entities te JOIN entities e ON e.id=te.entity_id AND e.project_id=te.project_id WHERE te.project_id=? AND te.thread_id=? AND e.deleted_at IS NULL',
        )
        .all(projectId, id),
      events: db
        .prepare(
          'SELECT te.event_id,e.title,e.date_order,te.role FROM thread_events te JOIN narrative_events e ON e.id=te.event_id AND e.project_id=te.project_id WHERE te.project_id=? AND te.thread_id=? AND e.deleted_at IS NULL',
        )
        .all(projectId, id),
    };
  }

  function listThreads(raw) {
    const { projectId, type } = z
      .object({ projectId: uuid, type: z.enum(['clue', 'mystery', 'revelation', 'payoff', 'arc', 'theme', 'motif']).optional() })
      .strict()
      .parse(raw);
    const rows = db
      .prepare(`SELECT * FROM narrative_threads WHERE project_id=? AND deleted_at IS NULL ${type ? 'AND type=?' : ''} ORDER BY updated_at DESC LIMIT 500`)
      .all(...(type ? [projectId, type] : [projectId]));
    if (!rows.length) return [];

    const entities = db
      .prepare(
        'SELECT te.thread_id,te.entity_id,e.name,e.type,te.role FROM thread_entities te JOIN entities e ON e.id=te.entity_id AND e.project_id=te.project_id WHERE te.project_id=? AND e.deleted_at IS NULL',
      )
      .all(projectId);
    const events = db
      .prepare(
        'SELECT te.thread_id,te.event_id,e.title,e.date_order,te.role FROM thread_events te JOIN narrative_events e ON e.id=te.event_id AND e.project_id=te.project_id WHERE te.project_id=? AND e.deleted_at IS NULL',
      )
      .all(projectId);
    const entitiesByThread = groupBy(entities, 'thread_id');
    const eventsByThread = groupBy(events, 'thread_id');

    return rows.map((r) => ({
      ...r,
      entities: (entitiesByThread.get(r.id) || []).map(({ entity_id, name, type: etype, role }) => ({ entity_id, name, type: etype, role })),
      events: (eventsByThread.get(r.id) || []).map(({ event_id, title, date_order, role }) => ({ event_id, title, date_order, role })),
    }));
  }

  function archiveThread(raw) {
    const { projectId, id } = z.object({ projectId: uuid, id: uuid }).strict().parse(raw);
    const result = db
      .prepare("UPDATE narrative_threads SET deleted_at=datetime('now'),updated_at=datetime('now') WHERE id=? AND project_id=? AND deleted_at IS NULL")
      .run(id, projectId);
    if (!result.changes) throw Error('Narrative thread not found in this project');
    return { archived: true };
  }

  function saveThreadLink(raw) {
    const v = threadLinkInput.parse(raw);
    if (v.sourceThreadId === v.targetThreadId) throw Error('A thread cannot link to itself');
    for (const id of [v.sourceThreadId, v.targetThreadId]) {
      if (!db.prepare('SELECT 1 FROM narrative_threads WHERE id=? AND project_id=? AND deleted_at IS NULL').get(id, v.projectId)) {
        throw Error('Both linked threads must belong to this project');
      }
    }
    const id = v.id || randomUUID();
    if (v.id && !db.prepare('SELECT 1 FROM thread_links WHERE id=? AND project_id=?').get(id, v.projectId)) {
      throw Error('Thread link not found in this project');
    }
    db.prepare(
      `INSERT INTO thread_links(id,project_id,source_thread_id,target_thread_id,type,description,intentional) VALUES (@id,@projectId,@sourceThreadId,@targetThreadId,@type,@description,@intentional) ON CONFLICT(id) DO UPDATE SET source_thread_id=excluded.source_thread_id,target_thread_id=excluded.target_thread_id,type=excluded.type,description=excluded.description,intentional=excluded.intentional`,
    ).run({ ...v, id, intentional: +v.intentional });
    return db.prepare('SELECT * FROM thread_links WHERE id=?').get(id);
  }

  function listThreadLinks(raw) {
    const { projectId } = z.object({ projectId: uuid }).strict().parse(raw);
    return db
      .prepare(
        'SELECT l.*,a.title AS source_title,a.type AS source_type,b.title AS target_title,b.type AS target_type FROM thread_links l JOIN narrative_threads a ON a.id=l.source_thread_id AND a.project_id=l.project_id AND a.deleted_at IS NULL JOIN narrative_threads b ON b.id=l.target_thread_id AND b.project_id=l.project_id AND b.deleted_at IS NULL WHERE l.project_id=? ORDER BY a.title',
      )
      .all(projectId);
  }

  function deleteThreadLink(raw) {
    const { projectId, id } = z.object({ projectId: uuid, id: uuid }).strict().parse(raw);
    const result = db.prepare('DELETE FROM thread_links WHERE id=? AND project_id=?').run(id, projectId);
    if (!result.changes) throw Error('Thread link not found in this project');
    return { deleted: true };
  }

  function saveArcState(raw) {
    const v = arcStateInput.parse(raw);
    const arc = db.prepare("SELECT 1 FROM narrative_threads WHERE id=? AND project_id=? AND type='arc' AND deleted_at IS NULL").get(v.arcId, v.projectId);
    const character = db.prepare("SELECT 1 FROM entities WHERE id=? AND project_id=? AND type='character' AND deleted_at IS NULL").get(v.characterId, v.projectId);
    if (!arc || !character) throw Error('Choose a story arc and character from this project');
    if (v.eventId && !hasActive('narrative_events', v.eventId, v.projectId)) {
      throw Error('Arc milestone event must belong to this project');
    }
    const id = v.id || randomUUID();
    if (v.id && !db.prepare('SELECT 1 FROM arc_states WHERE id=? AND project_id=?').get(id, v.projectId)) {
      throw Error('Arc state not found in this project');
    }
    db.prepare(
      `INSERT INTO arc_states(id,project_id,arc_id,character_id,event_id,belief_before,challenge,choice,cost,change,unresolved) VALUES (@id,@projectId,@arcId,@characterId,@eventId,@beliefBefore,@challenge,@choice,@cost,@change,@unresolved) ON CONFLICT(id) DO UPDATE SET arc_id=excluded.arc_id,character_id=excluded.character_id,event_id=excluded.event_id,belief_before=excluded.belief_before,challenge=excluded.challenge,choice=excluded.choice,cost=excluded.cost,change=excluded.change,unresolved=excluded.unresolved`,
    ).run({ ...v, id });
    return db.prepare('SELECT * FROM arc_states WHERE id=?').get(id);
  }

  function listArcStates(raw) {
    const { projectId, arcId } = z.object({ projectId: uuid, arcId: uuid.optional() }).strict().parse(raw);
    return db
      .prepare(
        `SELECT s.*,a.title AS arc_title,c.name AS character_name,e.title AS event_title,e.date_order FROM arc_states s JOIN narrative_threads a ON a.id=s.arc_id AND a.project_id=s.project_id AND a.deleted_at IS NULL JOIN entities c ON c.id=s.character_id AND c.project_id=s.project_id AND c.deleted_at IS NULL LEFT JOIN narrative_events e ON e.id=s.event_id AND e.project_id=s.project_id AND e.deleted_at IS NULL WHERE s.project_id=? ${arcId ? 'AND s.arc_id=?' : ''} ORDER BY e.date_order IS NULL,e.date_order`,
      )
      .all(...(arcId ? [projectId, arcId] : [projectId]));
  }

  function deleteArcState(raw) {
    const { projectId, id } = z.object({ projectId: uuid, id: uuid }).strict().parse(raw);
    const result = db.prepare('DELETE FROM arc_states WHERE id=? AND project_id=?').run(id, projectId);
    if (!result.changes) throw Error('Arc milestone not found in this project');
    return { deleted: true };
  }

  function integrity(raw) {
    const { projectId } = z.object({ projectId: uuid }).strict().parse(raw);
    const issues = checkTimeline(projectId);
    const events = listEvents({ projectId });
    const byId = new Map(events.map((e) => [e.id, e]));

    const leaks = db
      .prepare(
        `SELECT ks.*,kc.subject,kc.predicate,ac.id AS appearance_event_id,ac.title AS appeared_at,ac.date_order AS appearance_order,got.id AS acquired_event_id,got.title AS acquired_at,got.date_order AS acquired_order,ch.name AS character_name FROM knowledge_states ks JOIN knowledge_claims kc ON kc.id=ks.claim_id AND kc.project_id=ks.project_id JOIN event_participants ep ON ep.project_id=ks.project_id AND ep.entity_id=ks.character_id JOIN narrative_events ac ON ac.id=ep.event_id AND ac.project_id=ep.project_id JOIN narrative_events got ON got.id=ks.acquired_event_id AND got.project_id=ks.project_id JOIN entities ch ON ch.id=ks.character_id AND ch.project_id=ks.project_id WHERE ks.project_id=? AND kc.deleted_at IS NULL AND ac.deleted_at IS NULL AND got.deleted_at IS NULL AND ch.deleted_at IS NULL AND ks.approved_exception='' AND ac.date_order IS NOT NULL AND got.date_order IS NOT NULL AND got.date_order>ac.date_order AND ks.state IN ('knows','believes','publicly_accepts')`,
      )
      .all(projectId);

    for (const l of leaks) {
      issues.push({
        severity: 'warning',
        kind: 'knowledge_leak',
        title: `${l.character_name} may know this too early`,
        eventId: l.appearance_event_id,
        referenceEventId: l.acquired_event_id,
        explanation: `“${l.subject} ${l.predicate}” is acquired at ${l.acquired_at}, after the character appears in ${l.appeared_at}. Add an approved exception if intentional.`,
      });
    }

    const threads = listThreads({ projectId });
    const links = listThreadLinks({ projectId });
    for (const t of threads) {
      const out = links.filter((l) => l.source_thread_id === t.id);
      const incoming = links.filter((l) => l.target_thread_id === t.id);

      if (t.type === 'clue' && !t.optional && !t.intentional_ambiguity && !t.future_installment && t.status !== 'abandoned' && !out.some((l) => l.type === 'pays_off' || l.type === 'reveals')) {
        issues.push({
          severity: 'note',
          kind: 'clue_without_payoff',
          title: `Clue has no linked reveal or payoff: ${t.title}`,
          threadId: t.id,
          explanation: 'No payoff path is recorded yet. An intentionally unresolved, atmospheric, or future-installment clue can be marked accordingly.',
        });
      }
      if (t.type === 'payoff' && !incoming.some((l) => l.type === 'pays_off' || l.type === 'reveals')) {
        issues.push({
          severity: 'warning',
          kind: 'payoff_without_groundwork',
          title: `Payoff has no linked groundwork: ${t.title}`,
          threadId: t.id,
          explanation: 'No clue or revelation is linked as its groundwork.',
        });
      }
      if (t.type === 'mystery' && !out.some((l) => l.type === 'reveals' || l.type === 'pays_off') && t.status !== 'unresolved' && !t.future_installment) {
        issues.push({
          severity: 'note',
          kind: 'mystery_path_missing',
          title: `Mystery has no resolution path: ${t.title}`,
          threadId: t.id,
          explanation: 'No planned revelation or payoff is linked. Mark intentional ambiguity or future installment when applicable.',
        });
      }
      if (t.earliest_reveal_event_id) {
        const earliest = byId.get(t.earliest_reveal_event_id);
        for (const l of out.filter((x) => x.type === 'reveals')) {
          const reveal = threads.find((x) => x.id === l.target_thread_id);
          const linkedEvent = reveal?.events?.find((x) => x.role === 'reveal' || x.role === 'appearance');
          if (earliest && linkedEvent && earliest.date_order !== null && linkedEvent.date_order !== null && linkedEvent.date_order < earliest.date_order) {
            issues.push({
              severity: 'warning',
              kind: 'premature_reveal',
              title: `Reveal may occur too early: ${reveal.title}`,
              threadId: reveal.id,
              eventId: linkedEvent.event_id,
              explanation: `The planned earliest reveal is ${earliest.title}, but the linked reveal is ordered earlier.`,
            });
          }
        }
      }
    }

    addStructuralIntegrityIssues(projectId, issues);
    return issues;
  }

  function impact(raw) {
    const v = z
      .object({
        projectId: uuid,
        entityId: uuid.optional(),
        eventId: uuid.optional(),
        threadId: uuid.optional(),
        sceneId: uuid.optional(),
      })
      .strict()
      .superRefine((x, ctx) => {
        if ([x.entityId, x.eventId, x.threadId, x.sceneId].filter(Boolean).length !== 1) {
          ctx.addIssue({ code: 'custom', message: 'Choose exactly one entity, event, thread, or scene to inspect' });
        }
      })
      .parse(raw);

    if (!hasProject.get(v.projectId)) throw Error('Project not found');
    const kind = v.entityId ? 'entity' : v.eventId ? 'event' : v.threadId ? 'thread' : 'scene';
    const id = v.entityId || v.eventId || v.threadId || v.sceneId;

    const rootSql = {
      entity: 'SELECT id,name AS title,type,deleted_at FROM entities WHERE id=? AND project_id=?',
      event: "SELECT id,title,'event' AS type,deleted_at FROM narrative_events WHERE id=? AND project_id=?",
      thread: 'SELECT id,title,type,deleted_at FROM narrative_threads WHERE id=? AND project_id=?',
      scene: "SELECT id,title,'scene' AS type,deleted_at FROM scenes WHERE id=? AND project_id=?",
    };
    const root = db.prepare(rootSql[kind]).get(id, v.projectId);
    if (!root) throw Error(`The ${kind} was not found in this project`);

    const found = new Map();
    const add = (type, row, relation) => {
      if (!row?.id || (row.id === id && type === kind)) return;
      const key = `${type}:${row.id}`;
      if (!found.has(key)) found.set(key, { type, id: row.id, title: row.title || row.name, detail: relation || '' });
    };
    const list = (sql, ...params) => db.prepare(sql).all(...params);

    if (kind === 'entity') {
      for (const r of list(
        'SELECT s.id,s.title,c.title AS chapter FROM scene_entity_refs x JOIN scenes s ON s.id=x.scene_id AND s.project_id=x.project_id JOIN chapters c ON c.id=s.chapter_id AND c.project_id=s.project_id WHERE x.project_id=? AND x.entity_id=? AND s.deleted_at IS NULL ORDER BY c.position,s.position LIMIT 200',
        v.projectId,
        id,
      )) {
        add('scene', { id: r.id, title: r.title }, `Referenced in ${r.chapter}`);
      }
      for (const r of list(
        'SELECT e.id,e.title FROM narrative_events e LEFT JOIN event_participants p ON p.event_id=e.id AND p.project_id=e.project_id WHERE e.project_id=? AND e.deleted_at IS NULL AND (e.entity_id=? OR p.entity_id=?) LIMIT 200',
        v.projectId,
        id,
        id,
      )) {
        add('event', r, 'Related event');
      }
      for (const r of list(
        "SELECT DISTINCT c.id,c.subject||' — '||c.predicate AS title FROM claim_entities x JOIN knowledge_claims c ON c.id=x.claim_id AND c.project_id=x.project_id WHERE x.project_id=? AND x.entity_id=? AND c.deleted_at IS NULL LIMIT 200",
        v.projectId,
        id,
      )) {
        add('claim', r, 'Knowledge claim');
      }
      for (const r of list(
        'SELECT t.id,t.title FROM thread_entities x JOIN narrative_threads t ON t.id=x.thread_id AND t.project_id=x.project_id WHERE x.project_id=? AND x.entity_id=? AND t.deleted_at IS NULL LIMIT 200',
        v.projectId,
        id,
      )) {
        add('thread', r, 'Narrative thread');
      }
      for (const r of list(
        "SELECT r.id,COALESCE(CASE WHEN r.source_id=? THEN b.name ELSE a.name END,'Relationship') AS title FROM relationships r JOIN entities a ON a.id=r.source_id AND a.project_id=r.project_id JOIN entities b ON b.id=r.target_id AND b.project_id=r.project_id WHERE r.project_id=? AND r.deleted_at IS NULL AND (r.source_id=? OR r.target_id=?) LIMIT 200",
        id,
        v.projectId,
        id,
        id,
      )) {
        add('relationship', r, 'Character or world connection');
      }
    } else if (kind === 'event') {
      for (const r of list(
        'SELECT e.id,e.name,e.type FROM event_participants p JOIN entities e ON e.id=p.entity_id AND e.project_id=p.project_id WHERE p.project_id=? AND p.event_id=? AND e.deleted_at IS NULL UNION SELECT e.id,e.name,e.type FROM narrative_events n JOIN entities e ON e.id=n.entity_id AND e.project_id=n.project_id WHERE n.project_id=? AND n.id=? AND e.deleted_at IS NULL',
        v.projectId,
        id,
        v.projectId,
        id,
      )) {
        add('entity', r, 'Participant or related entity');
      }
      for (const r of list(
        'SELECT t.id,t.title FROM thread_events x JOIN narrative_threads t ON t.id=x.thread_id AND t.project_id=x.project_id WHERE x.project_id=? AND x.event_id=? AND t.deleted_at IS NULL UNION SELECT t.id,t.title FROM narrative_threads t WHERE t.project_id=? AND t.deleted_at IS NULL AND (t.first_appearance_event_id=? OR t.earliest_reveal_event_id=?)',
        v.projectId,
        id,
        v.projectId,
        id,
        id,
      )) {
        add('thread', r, 'Clue, reveal, arc, or motif timing');
      }
      for (const r of list(
        "SELECT c.id,c.subject||' — '||c.predicate AS title FROM knowledge_claims c WHERE c.project_id=? AND c.deleted_at IS NULL AND c.audience_event_id=? UNION SELECT k.id,k.subject||' — '||k.predicate FROM knowledge_states s JOIN knowledge_claims k ON k.id=s.claim_id AND k.project_id=s.project_id WHERE s.project_id=? AND s.acquired_event_id=? AND k.deleted_at IS NULL",
        v.projectId,
        id,
        v.projectId,
        id,
      )) {
        add('claim', r, 'Audience reveal or character knowledge');
      }
      for (const r of list(
        'SELECT c.id,c.title FROM chronology_constraints x JOIN narrative_events c ON c.id=x.event_id AND c.project_id=x.project_id WHERE x.project_id=? AND (x.event_id=? OR x.reference_event_id=?)',
        v.projectId,
        id,
        id,
      )) {
        add('constraint', r, 'Chronology constraint');
      }
    } else if (kind === 'thread') {
      const rows = list(
        'WITH RECURSIVE chain(id,depth) AS (SELECT ?,0 UNION SELECT CASE WHEN l.source_thread_id=chain.id THEN l.target_thread_id ELSE l.source_thread_id END,chain.depth+1 FROM chain JOIN thread_links l ON l.project_id=? AND (l.source_thread_id=chain.id OR l.target_thread_id=chain.id) JOIN narrative_threads t ON t.id=CASE WHEN l.source_thread_id=chain.id THEN l.target_thread_id ELSE l.source_thread_id END AND t.project_id=l.project_id AND t.deleted_at IS NULL WHERE chain.depth<4) SELECT DISTINCT t.id,t.title,t.type,c.depth FROM chain c JOIN narrative_threads t ON t.id=c.id AND t.project_id=? WHERE c.id<>? ORDER BY c.depth LIMIT 200',
        id,
        v.projectId,
        v.projectId,
        id,
      );
      for (const r of rows) add('thread', r, `Linked narrative thread · depth ${r.depth}`);
      for (const r of list(
        'SELECT e.id,e.name,e.type FROM thread_entities x JOIN entities e ON e.id=x.entity_id AND e.project_id=x.project_id WHERE x.project_id=? AND x.thread_id=? AND e.deleted_at IS NULL LIMIT 200',
        v.projectId,
        id,
      )) {
        add('entity', r, 'Related character or world entry');
      }
      for (const r of list(
        'SELECT e.id,e.title FROM thread_events x JOIN narrative_events e ON e.id=x.event_id AND e.project_id=x.project_id WHERE x.project_id=? AND x.thread_id=? AND e.deleted_at IS NULL LIMIT 200',
        v.projectId,
        id,
      )) {
        add('event', r, 'Appearance or reveal point');
      }
    } else {
      const rows = list(
        'WITH RECURSIVE chain(id,depth) AS (SELECT ?,0 UNION SELECT CASE WHEN d.scene_id=chain.id THEN d.depends_on_scene_id ELSE d.scene_id END,chain.depth+1 FROM chain JOIN scene_dependencies d ON d.project_id=? AND (d.scene_id=chain.id OR d.depends_on_scene_id=chain.id) JOIN scenes s ON s.id=CASE WHEN d.scene_id=chain.id THEN d.depends_on_scene_id ELSE d.scene_id END AND s.project_id=d.project_id AND s.deleted_at IS NULL WHERE chain.depth<4 UNION SELECT CASE WHEN r.scene_id=chain.id THEN r.target_scene_id ELSE r.scene_id END,chain.depth+1 FROM chain JOIN scene_scene_refs r ON r.project_id=? AND (r.scene_id=chain.id OR r.target_scene_id=chain.id) JOIN scenes s ON s.id=CASE WHEN r.scene_id=chain.id THEN r.target_scene_id ELSE r.scene_id END AND s.project_id=r.project_id AND s.deleted_at IS NULL WHERE chain.depth<4) SELECT DISTINCT s.id,s.title,c.depth FROM chain c JOIN scenes s ON s.id=c.id AND s.project_id=? WHERE c.id<>? ORDER BY c.depth LIMIT 200',
        id,
        v.projectId,
        v.projectId,
        v.projectId,
        id,
      );
      for (const r of rows) add('scene', r, `Linked scene or dependency · depth ${r.depth}`);
      for (const r of list(
        'SELECT e.id,e.name,e.type FROM scene_entity_refs x JOIN entities e ON e.id=x.entity_id AND e.project_id=x.project_id WHERE x.project_id=? AND x.scene_id=? AND e.deleted_at IS NULL LIMIT 200',
        v.projectId,
        id,
      )) {
        add('entity', r, 'Referenced by this scene');
      }
    }

    return {
      root: { type: kind, id: root.id, title: root.title, subtype: root.type, archived: Boolean(root.deleted_at) },
      affected: [...found.values()].slice(0, 300),
      truncated: found.size > 300,
    };
  }

  return {
    saveEvent,
    listEvents,
    getEvent,
    archiveEvent,
    saveConstraint,
    listConstraints,
    deleteConstraint,
    checkTimeline,
    saveClaim,
    listClaims,
    getClaim,
    archiveClaim,
    saveKnowledgeState,
    deleteKnowledgeState,
    inspectKnowledge,
    saveThread,
    listThreads,
    archiveThread,
    saveThreadLink,
    listThreadLinks,
    deleteThreadLink,
    saveArcState,
    listArcStates,
    deleteArcState,
    integrity,
    impact,
  };
}

module.exports = {
  createNarrativeService,
  eventInput,
  constraintInput,
  claimInput,
  stateInput,
  threadInput,
  threadLinkInput,
  arcStateInput,
};
