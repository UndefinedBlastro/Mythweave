import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Lightbulb,
  BookKey,
  GitBranch,
  Heart,
  Plus,
  Search,
  AlertTriangle,
  Check,
  Link2,
  Users,
  Clock3,
  ShieldCheck,
  Network,
  Pencil,
  Trash2,
} from 'lucide-react';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import FeedbackBanner from './components/FeedbackBanner.jsx';
import EntityPillPicker from './components/EntityPillPicker.jsx';
import { formatIpcError, humanize } from './components/formatters.js';

const tabs = [
  ['timeline', 'Timeline', CalendarDays],
  ['knowledge', 'Knowledge', BookKey],
  ['clues', 'Clues & payoffs', Lightbulb],
  ['arcs', 'Character arcs', GitBranch],
  ['themes', 'Themes & motifs', Heart],
  ['integrity', 'Continuity Inspector', ShieldCheck],
];

const dateKinds = ['exact', 'approximate', 'range', 'relative', 'unknown'];
const truthStates = [
  ['objective_fact', 'Objectively established fact'],
  ['author_fact', 'Author knows; unrevealed'],
  ['public_account', 'Publicly accepted account'],
  ['false_belief', 'False belief'],
  ['rumor', 'Rumor'],
  ['disputed_account', 'Disputed account'],
  ['author_hypothesis', 'Author hypothesis'],
  ['unresolved_mystery', 'Unresolved mystery'],
];
const states = ['knows', 'believes', 'suspects', 'misunderstands', 'conceals', 'falsely_believes', 'publicly_accepts'];
const threadStatuses = ['idea', 'planned', 'planted', 'reinforced', 'revealed', 'paid_off', 'abandoned', 'unresolved'];
const linkTypes = ['reinforces', 'raises', 'reveals', 'consequence', 'pays_off', 'depends_on', 'parallels', 'contradicts'];

const emptyEvent = {
  id: '',
  title: '',
  description: '',
  dateKind: 'unknown',
  dateLabel: '',
  dateOrder: '',
  rangeEnd: '',
  certainty: 'confirmed',
  scale: 'main_plot',
  entityId: '',
  participants: [],
  status: 'planned',
};

const emptyClaim = {
  id: '',
  subject: '',
  predicate: '',
  value: '',
  provenance: '',
  confidence: '',
  truthState: 'author_fact',
  timePeriod: '',
  subjectEntityId: '',
  relatedEntityIds: [],
  audienceEventId: '',
  audienceNote: '',
};

const emptyKnowledgeState = {
  id: '',
  claimId: '',
  characterId: '',
  state: 'knows',
  acquiredEventId: '',
  note: '',
  approvedException: '',
};

const emptyThread = (type = 'clue') => ({
  id: '',
  type,
  title: '',
  description: '',
  status: 'idea',
  explanation: '',
  intendedInterpretation: '',
  alternativeInterpretation: '',
  firstAppearanceEventId: '',
  earliestRevealEventId: '',
  optional: false,
  intentionalAmbiguity: false,
  futureInstallment: false,
  confidence: '',
  notes: '',
  entityIds: [],
  preservedEventRoles: [],
});

const emptyArc = {
  id: '',
  arcId: '',
  characterId: '',
  eventId: '',
  beliefBefore: '',
  challenge: '',
  choice: '',
  cost: '',
  change: '',
  unresolved: '',
};

const numeric = (s) => (s === '' || s == null ? null : Number(s));

export default function NarrativeStudio({ project, initialTab = 'timeline', onTabChange = () => {} }) {
  const [tab, setTab] = useState(initialTab);
  const [events, setEvents] = useState([]);
  const [entities, setEntities] = useState([]);
  const [claims, setClaims] = useState([]);
  const [threads, setThreads] = useState([]);
  const [links, setLinks] = useState([]);
  const [constraints, setConstraints] = useState([]);
  const [issues, setIssues] = useState([]);
  const [arcStates, setArcStates] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [impactReport, setImpactReport] = useState(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const [eventForm, setEventForm] = useState(emptyEvent);
  const [constraintForm, setConstraintForm] = useState({
    kind: 'before',
    eventId: '',
    referenceEventId: '',
    characterId: '',
    minimumAge: '',
    birthOrder: '',
    explanation: '',
    intentional: false,
  });
  const [claimForm, setClaimForm] = useState(emptyClaim);
  const [knowledgeForm, setKnowledgeForm] = useState(emptyKnowledgeState);
  const [inspectChar, setInspectChar] = useState('');
  const [inspectPoint, setInspectPoint] = useState('');
  const [inspection, setInspection] = useState(null);
  const [threadForm, setThreadForm] = useState(() => emptyThread(initialTab === 'themes' ? 'theme' : initialTab === 'arcs' ? 'arc' : 'clue'));
  const [threadAdditionalEvent, setThreadAdditionalEvent] = useState('');
  const [threadEventRole, setThreadEventRole] = useState('appearance');
  const [threadLinkForm, setThreadLinkForm] = useState({
    sourceThreadId: '',
    targetThreadId: '',
    type: 'pays_off',
    description: '',
    intentional: false,
  });
  const [arcForm, setArcForm] = useState(emptyArc);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [claimSearch, setClaimSearch] = useState('');
  const [threadSearch, setThreadSearch] = useState('');

  const noticeTimerRef = useRef(null);
  const tabRefs = useRef([]);
  const impactRef = useRef(null);

  const showNotice = useCallback((msg) => {
    setNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(''), 2600);
  }, []);

  useEffect(() => () => noticeTimerRef.current && window.clearTimeout(noticeTimerRef.current), []);

  const load = useCallback(async () => {
    try {
      const [ev, ent, cl, th, ln, con, arc, report] = await Promise.all([
        window.mythweave.timeline.events({ projectId: project.id }),
        window.mythweave.entities.list({ projectId: project.id }),
        window.mythweave.knowledge.claims({ projectId: project.id }),
        window.mythweave.threads.list({ projectId: project.id }),
        window.mythweave.threads.links({ projectId: project.id }),
        window.mythweave.timeline.constraints({ projectId: project.id }),
        window.mythweave.arcs.states({ projectId: project.id }),
        window.mythweave.narrative.integrity({ projectId: project.id }),
      ]);
      setEvents(ev);
      setEntities(ent);
      setClaims(cl);
      setThreads(th);
      setLinks(ln);
      setConstraints(con);
      setArcStates(arc);
      setIssues(report);
    } catch (e) {
      setError(formatIpcError(e, 'Could not load narrative data.'));
    }
  }, [project.id]);

  useEffect(() => {
    setTab(initialTab);
    setThreadForm(emptyThread(initialTab === 'themes' ? 'theme' : initialTab === 'arcs' ? 'arc' : 'clue'));
    load();
  }, [project.id, initialTab, load]);

  const refreshInspection = useCallback(() => {
    if (tab !== 'knowledge') return;
    window.mythweave.knowledge
      .inspect({ projectId: project.id, characterId: inspectChar || null, pointEventId: inspectPoint || null })
      .then(setInspection)
      .catch((e) => setError(formatIpcError(e, 'Could not inspect knowledge state.')));
  }, [project.id, tab, inspectChar, inspectPoint]);

  useEffect(() => {
    refreshInspection();
  }, [refreshInspection, claims]);

  const visibleEvents = useMemo(
    () =>
      events.filter(
        (e) =>
          (filter === 'all' || e.scale === filter) &&
          (!search || `${e.title} ${e.description} ${e.date_label}`.toLowerCase().includes(search.toLowerCase())),
      ),
    [events, filter, search],
  );

  const visibleClaims = useMemo(
    () =>
      claims.filter(
        (c) =>
          !claimSearch ||
          `${c.subject} ${c.predicate} ${c.value} ${c.provenance}`.toLowerCase().includes(claimSearch.toLowerCase()),
      ),
    [claims, claimSearch],
  );

  const visibleThreads = useMemo(
    () =>
      threads.filter((t) => {
        const matchesTab =
          tab === 'themes'
            ? ['theme', 'motif'].includes(t.type)
            : tab === 'arcs'
              ? t.type === 'arc'
              : ['clue', 'mystery', 'revelation', 'payoff'].includes(t.type);
        if (!matchesTab) return false;
        if (!threadSearch) return true;
        return `${t.title} ${t.description} ${t.intended_interpretation}`.toLowerCase().includes(threadSearch.toLowerCase());
      }),
    [threads, tab, threadSearch],
  );

  const run = (fn) => async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await fn();
      await load();
      refreshInspection();
      showNotice('Saved locally.');
    } catch (err) {
      setError(formatIpcError(err, 'Could not save this item.'));
    }
  };

  const saveEvent = run(async () => {
    const participantIds = new Set(eventForm.participants);
    if (eventForm.entityId) participantIds.add(eventForm.entityId);
    const participants = [...participantIds].map((entityId) => ({ entityId, role: 'participant' }));
    await window.mythweave.timeline.saveEvent({
      projectId: project.id,
      id: eventForm.id || undefined,
      title: eventForm.title,
      description: eventForm.description,
      dateKind: eventForm.dateKind,
      dateLabel: eventForm.dateLabel,
      dateOrder: numeric(eventForm.dateOrder),
      rangeEnd: numeric(eventForm.rangeEnd),
      certainty: eventForm.certainty,
      scale: eventForm.scale,
      entityId: eventForm.entityId || null,
      participants,
      status: eventForm.status,
    });
    setEventForm(emptyEvent);
  });

  const saveConstraint = run(async () => {
    await window.mythweave.timeline.saveConstraint({
      projectId: project.id,
      ...constraintForm,
      referenceEventId: constraintForm.referenceEventId || null,
      characterId: constraintForm.characterId || null,
      minimumAge: numeric(constraintForm.minimumAge),
      birthOrder: numeric(constraintForm.birthOrder),
    });
    setConstraintForm({
      ...constraintForm,
      eventId: '',
      referenceEventId: '',
      characterId: '',
      minimumAge: '',
      birthOrder: '',
      explanation: '',
      intentional: false,
    });
  });

  const saveClaim = run(async () => {
    await window.mythweave.knowledge.saveClaim({
      projectId: project.id,
      id: claimForm.id || undefined,
      subject: claimForm.subject,
      predicate: claimForm.predicate,
      value: claimForm.value,
      provenance: claimForm.provenance,
      confidence: numeric(claimForm.confidence),
      truthState: claimForm.truthState,
      timePeriod: claimForm.timePeriod,
      subjectEntityId: claimForm.subjectEntityId || null,
      relatedEntityIds: claimForm.relatedEntityIds,
      audienceEventId: claimForm.audienceEventId || null,
      audienceNote: claimForm.audienceNote,
    });
    setClaimForm(emptyClaim);
  });

  const saveKnowledge = run(async () => {
    await window.mythweave.knowledge.saveState({
      projectId: project.id,
      id: knowledgeForm.id || undefined,
      claimId: knowledgeForm.claimId,
      characterId: knowledgeForm.characterId,
      state: knowledgeForm.state,
      acquiredEventId: knowledgeForm.acquiredEventId || null,
      note: knowledgeForm.note,
      approvedException: knowledgeForm.approvedException,
    });
    setKnowledgeForm(emptyKnowledgeState);
  });

  const saveThread = run(async () => {
    const mergedRoles = new Map();
    for (const r of threadForm.preservedEventRoles || []) {
      mergedRoles.set(`${r.eventId}:${r.role}`, r);
    }
    if (threadForm.firstAppearanceEventId) {
      mergedRoles.set(`${threadForm.firstAppearanceEventId}:first_appearance`, {
        eventId: threadForm.firstAppearanceEventId,
        role: 'first_appearance',
      });
    }
    if (threadAdditionalEvent) {
      mergedRoles.set(`${threadAdditionalEvent}:${threadEventRole}`, {
        eventId: threadAdditionalEvent,
        role: threadEventRole,
      });
    }
    await window.mythweave.threads.save({
      projectId: project.id,
      id: threadForm.id || undefined,
      type: threadForm.type,
      title: threadForm.title,
      description: threadForm.description,
      status: threadForm.status,
      explanation: threadForm.explanation,
      intendedInterpretation: threadForm.intendedInterpretation,
      alternativeInterpretation: threadForm.alternativeInterpretation,
      firstAppearanceEventId: threadForm.firstAppearanceEventId || null,
      earliestRevealEventId: threadForm.earliestRevealEventId || null,
      optional: Boolean(threadForm.optional),
      intentionalAmbiguity: Boolean(threadForm.intentionalAmbiguity),
      futureInstallment: Boolean(threadForm.futureInstallment),
      confidence: numeric(threadForm.confidence),
      notes: threadForm.notes,
      entityIds: threadForm.entityIds,
      eventRoles: [...mergedRoles.values()],
    });
    setThreadForm(emptyThread(tab === 'themes' ? 'theme' : tab === 'arcs' ? 'arc' : 'clue'));
    setThreadAdditionalEvent('');
  });

  const saveThreadLink = run(async () => {
    await window.mythweave.threads.saveLink({ projectId: project.id, ...threadLinkForm });
    setThreadLinkForm({ ...threadLinkForm, sourceThreadId: '', targetThreadId: '', description: '', intentional: false });
  });

  const saveArc = run(async () => {
    await window.mythweave.arcs.saveState({
      projectId: project.id,
      id: arcForm.id || undefined,
      arcId: arcForm.arcId,
      characterId: arcForm.characterId,
      eventId: arcForm.eventId || null,
      beliefBefore: arcForm.beliefBefore,
      challenge: arcForm.challenge,
      choice: arcForm.choice,
      cost: arcForm.cost,
      change: arcForm.change,
      unresolved: arcForm.unresolved,
    });
    setArcForm(emptyArc);
  });

  const runIntegrity = async () => {
    try {
      setIssues(await window.mythweave.narrative.integrity({ projectId: project.id }));
      setImpactReport(null);
      showNotice('Integrity report refreshed.');
    } catch (e) {
      setError(formatIpcError(e, 'Could not run continuity checks.'));
    }
  };

  const traceImpact = async (issue) => {
    const target = issue.threadId
      ? { threadId: issue.threadId }
      : issue.eventId
        ? { eventId: issue.eventId }
        : issue.sceneId
          ? { sceneId: issue.sceneId }
          : issue.entityId
            ? { entityId: issue.entityId }
            : null;
    if (!target) return;
    setImpactLoading(true);
    setImpactReport(null);
    try {
      const report = await window.mythweave.narrative.impact({ projectId: project.id, ...target });
      setImpactReport(report);
      window.setTimeout(() => impactRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }), 20);
    } catch (e) {
      setError(formatIpcError(e, 'Could not trace this story impact.'));
    } finally {
      setImpactLoading(false);
    }
  };

  const removeStaleLink = async (linkId) => {
    try {
      await window.mythweave.threads.deleteLink({ projectId: project.id, id: linkId });
      await load();
      showNotice('Stale thread link removed.');
    } catch (e) {
      setError(formatIpcError(e, 'Could not remove stale link.'));
    }
  };

  const executeDelete = async () => {
    if (!confirmDelete) return;
    const { kind, id } = confirmDelete;
    setConfirmDelete(null);
    try {
      if (kind === 'event') await window.mythweave.timeline.archiveEvent({ projectId: project.id, id });
      else if (kind === 'constraint') await window.mythweave.timeline.deleteConstraint({ projectId: project.id, id });
      else if (kind === 'claim') await window.mythweave.knowledge.archiveClaim({ projectId: project.id, id });
      else if (kind === 'knowledgeState') await window.mythweave.knowledge.deleteState({ projectId: project.id, id });
      else if (kind === 'thread') await window.mythweave.threads.archive({ projectId: project.id, id });
      else if (kind === 'threadLink') await window.mythweave.threads.deleteLink({ projectId: project.id, id });
      else if (kind === 'arcState') await window.mythweave.arcs.deleteState({ projectId: project.id, id });
      await load();
      refreshInspection();
      showNotice('Item removed.');
    } catch (e) {
      setError(formatIpcError(e, 'Could not remove item.'));
    }
  };

  const selectTab = (id) => {
    setTab(id);
    onTabChange(id);
    setThreadForm(emptyThread(id === 'themes' ? 'theme' : id === 'arcs' ? 'arc' : 'clue'));
  };

  const handleTabKeyDown = (event, index) => {
    let next = null;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    if (next === null) return;
    event.preventDefault();
    const [nextId] = tabs[next];
    selectTab(nextId);
    tabRefs.current[next]?.focus();
  };

  const eventSelect = (value, onChange, includeBlank = true) => (
    <select value={value} onChange={onChange}>
      {includeBlank && <option value="">Choose a story point…</option>}
      {events.map((ev) => (
        <option key={ev.id} value={ev.id}>
          {ev.title}
          {ev.date_label ? ` · ${ev.date_label}` : ''}
        </option>
      ))}
    </select>
  );

  const entitySelect = (value, onChange, typesAllowed) => (
    <select value={value} onChange={onChange}>
      <option value="">Choose an entity…</option>
      {entities
        .filter((e) => !typesAllowed || typesAllowed.includes(e.type))
        .map((e) => (
          <option key={e.id} value={e.id}>
            {e.name} · {humanize(e.type)}
          </option>
        ))}
    </select>
  );

  const editThread = (t) => {
    const extraRoles = (t.events || []).filter((ev) => ev.role !== 'first_appearance');
    const firstExtra = extraRoles[0];
    setThreadForm({
      id: t.id,
      type: t.type,
      title: t.title,
      description: t.description || '',
      status: t.status,
      explanation: t.explanation || '',
      intendedInterpretation: t.intended_interpretation || '',
      alternativeInterpretation: t.alternative_interpretation || '',
      firstAppearanceEventId: t.first_appearance_event_id || '',
      earliestRevealEventId: t.earliest_reveal_event_id || '',
      optional: Boolean(t.optional),
      intentionalAmbiguity: Boolean(t.intentional_ambiguity),
      futureInstallment: Boolean(t.future_installment),
      confidence: t.confidence ?? '',
      notes: t.notes || '',
      entityIds: (t.entities || []).map((x) => x.entity_id),
      preservedEventRoles: extraRoles.slice(1).map((ev) => ({ eventId: ev.event_id, role: ev.role })),
    });
    setThreadAdditionalEvent(firstExtra?.event_id || '');
    setThreadEventRole(firstExtra?.role || 'appearance');
  };

  const cardThread = (t) => (
    <article className="nar-card" key={t.id}>
      <div className="nar-card-head">
        <span className={`thread-chip ${t.type}`}>{humanize(t.type)}</span>
        <span className="status-chip">{humanize(t.status)}</span>
        <div className="nar-card-actions">
          <button type="button" className="relation-icon-btn" title="Edit thread" aria-label={`Edit ${t.title}`} onClick={() => editThread(t)}>
            <Pencil size={13} />
          </button>
          <button
            type="button"
            className="relation-icon-btn danger"
            title="Archive thread"
            aria-label={`Archive ${t.title}`}
            onClick={() => setConfirmDelete({ kind: 'thread', id: t.id, title: t.title })}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
      <h3>{t.title}</h3>
      {t.description && <p>{t.description}</p>}
      {t.intended_interpretation && (
        <div className="nar-fact">
          <b>Intended interpretation</b>
          {t.intended_interpretation}
        </div>
      )}
      {t.alternative_interpretation && (
        <div className="nar-fact">
          <b>Alternative reading</b>
          {t.alternative_interpretation}
        </div>
      )}
      {t.explanation && (
        <div className="nar-fact">
          <b>Underlying explanation</b>
          {t.explanation}
        </div>
      )}
      <div className="nar-card-foot">
        {t.events?.map((e) => (
          <span key={`${e.event_id}-${e.role}`}>
            <Clock3 size={11} />
            {e.title} ({humanize(e.role)})
          </span>
        ))}
        {t.entities?.map((e) => (
          <span key={e.entity_id}>
            <Users size={11} />
            {e.name}
          </span>
        ))}
        {t.optional === 1 && <i>optional</i>}
        {t.intentional_ambiguity === 1 && <i>intentional ambiguity</i>}
        {t.future_installment === 1 && <i>future installment</i>}
      </div>
    </article>
  );

  const continuityReportBlock = (
    <div className="narrative-report">
      <div className="nar-panel-heading">
        <div>
          <h2>Continuity report</h2>
          <p>Chronology, knowledge, clue paths, and scene dependencies. Findings never change your canon.</p>
        </div>
        <button type="button" className="subtle-button" onClick={runIntegrity}>
          <Check size={13} /> Recheck
        </button>
      </div>
      <div className="report-issues">
        {issues.map((issue, i) => (
          <article key={`${issue.kind}-${i}`} className={`report-issue ${issue.severity}`}>
            <AlertTriangle size={14} />
            <div>
              <b>{issue.title}</b>
              <p>{issue.explanation}</p>
            </div>
            <span>{issue.severity}</span>
            {issue.kind === 'broken_thread_link' && issue.linkId ? (
              <button type="button" className="tiny-action" onClick={() => removeStaleLink(issue.linkId)}>
                <Trash2 size={12} /> Remove stale link
              </button>
            ) : (
              (issue.threadId || issue.eventId || issue.sceneId || issue.entityId) && (
                <button type="button" className="tiny-action" disabled={impactLoading} onClick={() => traceImpact(issue)}>
                  <Network size={12} />
                  {impactLoading ? 'Tracing…' : 'Trace impact'}
                </button>
              )
            )}
          </article>
        ))}
        {!issues.length && (
          <div className="all-clear">
            <Check size={15} /> No rule-based issues found in the current project.
          </div>
        )}
      </div>
      {impactReport && (
        <section className="impact-report" ref={impactRef}>
          <div className="nar-panel-heading">
            <div>
              <h3>Impact from {impactReport.root.title}</h3>
              <p>
                {impactReport.root.type}
                {impactReport.root.subtype ? ` · ${humanize(impactReport.root.subtype)}` : ''} · connected items up to four links away
              </p>
            </div>
            <button type="button" className="quiet-button" onClick={() => setImpactReport(null)}>
              Clear
            </button>
          </div>
          {impactReport.affected.length ? (
            <div className="impact-list">
              {impactReport.affected.map((item) => (
                <div className="impact-item" key={`${item.type}-${item.id}`}>
                  <span>{humanize(item.type)}</span>
                  <b>{item.title}</b>
                  <small>{item.detail}</small>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted-copy">No linked story content was found for this item.</p>
          )}
          {impactReport.truncated && <small className="impact-limit">Showing the first 300 linked items.</small>}
        </section>
      )}
    </div>
  );

  return (
    <section className="narrative-page">
      <header className="module-header">
        <div>
          <div className="eyebrow">Story Intelligence · {project.title}</div>
          <h1>{tabs.find(([id]) => id === tab)?.[1]}</h1>
          <p>Chronology, knowledge, and narrative threads in one connected workspace.</p>
        </div>
        <button type="button" className="subtle-button" onClick={runIntegrity}>
          <Check size={14} /> Run continuity checks
        </button>
      </header>

      <nav className="nar-tabs" role="tablist" aria-label="Narrative workspace">
        {tabs.map(([id, name, Icon], index) => (
          <button
            type="button"
            key={id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            id={`narrative-tab-${id}`}
            role="tab"
            aria-selected={tab === id}
            aria-controls={`narrative-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            className={tab === id ? 'active' : ''}
            onClick={() => selectTab(id)}
            onKeyDown={(e) => handleTabKeyDown(e, index)}
          >
            <Icon size={15} />
            {name}
          </button>
        ))}
      </nav>

      <div id={`narrative-panel-${tab}`} role="tabpanel" aria-labelledby={`narrative-tab-${tab}`}>
        {tab === 'timeline' && (
          <div className="nar-content">
            <div className="nar-layout">
              <section className="nar-panel">
                <div className="nar-panel-heading">
                  <div>
                    <h2>Chronology</h2>
                    <p>Events remain in your chosen order; uncertain dates stay visible as uncertain.</p>
                  </div>
                  <label className="module-search">
                    <Search size={14} />
                    <input placeholder="Search events" value={search} onChange={(e) => setSearch(e.target.value)} />
                  </label>
                </div>
                <div className="nar-filter-row">
                  <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by scale">
                    <option value="all">All scales</option>
                    {['world', 'civilization', 'political', 'biography', 'main_plot', 'arc', 'chapter_scene'].map((x) => (
                      <option key={x} value={x}>
                        {humanize(x)}
                      </option>
                    ))}
                  </select>
                  <span className="tabular">
                    {visibleEvents.length} {visibleEvents.length === 1 ? 'event' : 'events'}
                  </span>
                </div>
                <div className="timeline-list">
                  {visibleEvents.map((ev) => (
                    <article className="timeline-event" key={ev.id}>
                      <div className="timeline-rail">
                        <i />
                        <span />
                      </div>
                      <div className="timeline-event-card">
                        <div className="nar-card-head">
                          <span className="event-date">
                            {ev.date_label || 'Date unknown'}
                            {ev.date_kind !== 'unknown' && <small>{humanize(ev.date_kind)}</small>}
                          </span>
                          <span className={`certainty-chip ${ev.certainty}`}>{humanize(ev.certainty)}</span>
                          <span className="scale-chip">{humanize(ev.scale)}</span>
                          <div className="nar-card-actions">
                            <button
                              type="button"
                              className="relation-icon-btn"
                              title="Edit event"
                              aria-label={`Edit ${ev.title}`}
                              onClick={() =>
                                setEventForm({
                                  id: ev.id,
                                  title: ev.title,
                                  description: ev.description || '',
                                  dateKind: ev.date_kind,
                                  dateLabel: ev.date_label || '',
                                  dateOrder: ev.date_order ?? '',
                                  rangeEnd: ev.range_end ?? '',
                                  certainty: ev.certainty,
                                  scale: ev.scale,
                                  entityId: ev.entity_id || '',
                                  participants: (ev.participants || []).map((p) => p.entity_id),
                                  status: ev.status,
                                })
                              }
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="relation-icon-btn danger"
                              title="Archive event"
                              aria-label={`Archive ${ev.title}`}
                              onClick={() => setConfirmDelete({ kind: 'event', id: ev.id, title: ev.title })}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                        <h3>{ev.title}</h3>
                        {ev.description && <p>{ev.description}</p>}
                        <div className="nar-card-foot">
                          {ev.entity_id && (
                            <span>
                              <Link2 size={11} />
                              {entities.find((e) => e.id === ev.entity_id)?.name || 'Linked entity'}
                            </span>
                          )}
                          {ev.participants?.map((p) => (
                            <span key={p.entity_id}>
                              <Users size={11} />
                              {p.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    </article>
                  ))}
                  {!visibleEvents.length && (
                    <div className="nar-empty">
                      <CalendarDays size={21} />
                      <b>No events on this timeline yet</b>
                      <span>Add a dated or uncertain event to start the chronology.</span>
                    </div>
                  )}
                </div>

                <div className="constraint-box">
                  <div className="nar-panel-heading">
                    <div>
                      <h2>Chronology constraints</h2>
                      <p>Record before, during, and minimum-age rules.</p>
                    </div>
                    <span className="tabular">{constraints.length} rules</span>
                  </div>
                  {constraints.map((c) => (
                    <div key={c.id} className="constraint-row">
                      <div>
                        <b>
                          {c.kind === 'before'
                            ? `${c.event_title} before ${c.reference_title}`
                            : c.kind === 'during'
                              ? `${c.event_title} during ${c.reference_title}`
                              : `${c.character_name} is at least ${c.minimum_age} at ${c.event_title}`}
                        </b>
                        {c.explanation && <small>{c.explanation}</small>}
                        {c.intentional === 1 && <i>intentional exception</i>}
                      </div>
                      <button
                        type="button"
                        className="relation-icon-btn danger"
                        title="Remove constraint"
                        aria-label="Remove constraint"
                        onClick={() => setConfirmDelete({ kind: 'constraint', id: c.id, title: 'this chronology constraint' })}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                  <form className="nar-form nar-form-grid" onSubmit={saveConstraint}>
                    <select
                      value={constraintForm.kind}
                      onChange={(e) => setConstraintForm({ ...constraintForm, kind: e.target.value })}
                      aria-label="Constraint type"
                    >
                      <option value="before">Event A before B</option>
                      <option value="during">Event A during B</option>
                      <option value="age_at_least">Minimum character age</option>
                    </select>
                    {eventSelect(constraintForm.eventId, (e) => setConstraintForm({ ...constraintForm, eventId: e.target.value }))}
                    {constraintForm.kind !== 'age_at_least'
                      ? eventSelect(constraintForm.referenceEventId, (e) =>
                          setConstraintForm({ ...constraintForm, referenceEventId: e.target.value }),
                        )
                      : entitySelect(
                          constraintForm.characterId,
                          (e) => setConstraintForm({ ...constraintForm, characterId: e.target.value }),
                          ['character'],
                        )}
                    {constraintForm.kind === 'age_at_least' && (
                      <>
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          placeholder="Minimum age"
                          value={constraintForm.minimumAge}
                          onChange={(e) => setConstraintForm({ ...constraintForm, minimumAge: e.target.value })}
                        />
                        <input
                          type="number"
                          step="any"
                          placeholder="Birth order in project calendar"
                          value={constraintForm.birthOrder}
                          onChange={(e) => setConstraintForm({ ...constraintForm, birthOrder: e.target.value })}
                        />
                      </>
                    )}
                    <input
                      className="span-two"
                      placeholder="Why this constraint matters"
                      value={constraintForm.explanation}
                      onChange={(e) => setConstraintForm({ ...constraintForm, explanation: e.target.value })}
                    />
                    <label className="checkbox-inline span-two">
                      <input
                        type="checkbox"
                        checked={constraintForm.intentional}
                        onChange={(e) => setConstraintForm({ ...constraintForm, intentional: e.target.checked })}
                      />
                      Intentional exception (skip in continuity checks)
                    </label>
                    <button type="submit" className="subtle-button">
                      <Plus size={13} /> Add constraint
                    </button>
                  </form>
                </div>
              </section>

              <aside className="nar-panel nar-create">
                <h2>{eventForm.id ? 'Edit timeline event' : 'Add a timeline event'}</h2>
                <p>Use a numeric order for comparisons, in your project’s chosen calendar units.</p>
                <form className="nar-form" onSubmit={saveEvent}>
                  <label>
                    Event title
                    <input
                      required
                      maxLength={180}
                      value={eventForm.title}
                      onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })}
                      placeholder="A turning point, birth, treaty…"
                    />
                  </label>
                  <label>
                    Description
                    <textarea
                      rows={3}
                      maxLength={4000}
                      value={eventForm.description}
                      onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })}
                    />
                  </label>
                  <div className="nar-form-grid">
                    <label>
                      Date kind
                      <select value={eventForm.dateKind} onChange={(e) => setEventForm({ ...eventForm, dateKind: e.target.value })}>
                        {dateKinds.map((x) => (
                          <option key={x} value={x}>
                            {humanize(x)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Calendar label
                      <input
                        maxLength={120}
                        value={eventForm.dateLabel}
                        onChange={(e) => setEventForm({ ...eventForm, dateLabel: e.target.value })}
                        placeholder="e.g. Winter 8"
                      />
                    </label>
                    <label>
                      Order
                      <input
                        type="number"
                        step="any"
                        value={eventForm.dateOrder}
                        onChange={(e) => setEventForm({ ...eventForm, dateOrder: e.target.value })}
                        placeholder="Optional numeric order"
                      />
                    </label>
                    {eventForm.dateKind === 'range' && (
                      <label>
                        Range end
                        <input
                          type="number"
                          step="any"
                          value={eventForm.rangeEnd}
                          onChange={(e) => setEventForm({ ...eventForm, rangeEnd: e.target.value })}
                        />
                      </label>
                    )}
                    <label>
                      Certainty
                      <select value={eventForm.certainty} onChange={(e) => setEventForm({ ...eventForm, certainty: e.target.value })}>
                        {['confirmed', 'probable', 'uncertain', 'disputed'].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Scale
                      <select value={eventForm.scale} onChange={(e) => setEventForm({ ...eventForm, scale: e.target.value })}>
                        {['world', 'civilization', 'political', 'biography', 'main_plot', 'arc', 'chapter_scene'].map((x) => (
                          <option key={x} value={x}>
                            {humanize(x)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="span-two">
                      Related entity
                      {entitySelect(eventForm.entityId, (e) => setEventForm({ ...eventForm, entityId: e.target.value }))}
                    </label>
                  </div>
                  <label>
                    Participants
                    <EntityPillPicker
                      entities={entities}
                      selectedIds={eventForm.participants}
                      onChange={(participants) => setEventForm((prev) => ({ ...prev, participants }))}
                    />
                  </label>
                  <div className="nar-form-actions">
                    <button type="submit" className="primary-button">
                      <Plus size={14} /> {eventForm.id ? 'Update event' : 'Save event'}
                    </button>
                    {eventForm.id && (
                      <button type="button" className="quiet-button" onClick={() => setEventForm(emptyEvent)}>
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              </aside>
            </div>
          </div>
        )}

        {tab === 'knowledge' && (
          <div className="nar-content nar-layout">
            <section className="nar-panel">
              <div className="nar-panel-heading">
                <div>
                  <h2>Knowledge ledger</h2>
                  <p>Track what is true, what is believed, and what the audience has been told.</p>
                </div>
                <label className="module-search">
                  <Search size={14} />
                  <input placeholder="Search claims" value={claimSearch} onChange={(e) => setClaimSearch(e.target.value)} />
                </label>
              </div>
              <form className="nar-form nar-form-grid" onSubmit={saveClaim}>
                <label>
                  Subject
                  <input
                    required
                    maxLength={180}
                    value={claimForm.subject}
                    onChange={(e) => setClaimForm({ ...claimForm, subject: e.target.value })}
                    placeholder="Who or what is the claim about?"
                  />
                </label>
                <label>
                  Predicate
                  <input
                    required
                    maxLength={180}
                    value={claimForm.predicate}
                    onChange={(e) => setClaimForm({ ...claimForm, predicate: e.target.value })}
                    placeholder="knows, caused, belongs to…"
                  />
                </label>
                <label className="span-two">
                  Value / claim
                  <input
                    value={claimForm.value}
                    maxLength={4000}
                    onChange={(e) => setClaimForm({ ...claimForm, value: e.target.value })}
                    placeholder="The detail asserted, believed, or disputed"
                  />
                </label>
                <label>
                  Truth / account state
                  <select value={claimForm.truthState} onChange={(e) => setClaimForm({ ...claimForm, truthState: e.target.value })}>
                    {truthStates.map(([id, text]) => (
                      <option key={id} value={id}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Confidence (optional)
                  <input
                    type="number"
                    min="0"
                    max="1"
                    step="0.05"
                    value={claimForm.confidence}
                    onChange={(e) => setClaimForm({ ...claimForm, confidence: e.target.value })}
                    placeholder="0–1"
                  />
                </label>
                <label>
                  Subject entity
                  {entitySelect(claimForm.subjectEntityId, (e) => setClaimForm({ ...claimForm, subjectEntityId: e.target.value }))}
                </label>
                <label>
                  First audience reveal
                  {eventSelect(claimForm.audienceEventId, (e) => setClaimForm({ ...claimForm, audienceEventId: e.target.value }))}
                </label>
                <label>
                  Time period
                  <input
                    maxLength={180}
                    value={claimForm.timePeriod}
                    onChange={(e) => setClaimForm({ ...claimForm, timePeriod: e.target.value })}
                    placeholder="When does it apply?"
                  />
                </label>
                <label>
                  Provenance / source
                  <input
                    value={claimForm.provenance}
                    maxLength={3000}
                    onChange={(e) => setClaimForm({ ...claimForm, provenance: e.target.value })}
                    placeholder="Source, bias, or evidence"
                  />
                </label>
                <label className="span-two">
                  Related entities
                  <EntityPillPicker
                    entities={entities}
                    selectedIds={claimForm.relatedEntityIds}
                    onChange={(relatedEntityIds) => setClaimForm((prev) => ({ ...prev, relatedEntityIds }))}
                  />
                </label>
                <div className="nar-form-actions span-two">
                  <button type="submit" className="primary-button">
                    <Plus size={14} /> {claimForm.id ? 'Update claim' : 'Save claim'}
                  </button>
                  {claimForm.id && (
                    <button type="button" className="quiet-button" onClick={() => setClaimForm(emptyClaim)}>
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              <div className="claim-list">
                {visibleClaims.map((c) => (
                  <article className="nar-card" key={c.id}>
                    <div className="nar-card-head">
                      <span className={`thread-chip ${c.truth_state}`}>{humanize(c.truth_state)}</span>
                      {c.audience_event_id && (
                        <span className="status-chip">
                          Audience: {events.find((e) => e.id === c.audience_event_id)?.title || 'planned reveal'}
                        </span>
                      )}
                      <div className="nar-card-actions">
                        <button
                          type="button"
                          className="relation-icon-btn"
                          title="Edit claim"
                          aria-label={`Edit ${c.subject}`}
                          onClick={() =>
                            setClaimForm({
                              id: c.id,
                              subject: c.subject,
                              predicate: c.predicate,
                              value: c.value || '',
                              provenance: c.provenance || '',
                              confidence: c.confidence ?? '',
                              truthState: c.truth_state,
                              timePeriod: c.time_period || '',
                              subjectEntityId: c.entities?.find((x) => x.role === 'subject')?.entity_id || '',
                              relatedEntityIds: (c.entities || []).filter((x) => x.role === 'related').map((x) => x.entity_id),
                              audienceEventId: c.audience_event_id || '',
                              audienceNote: c.audience_note || '',
                            })
                          }
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="relation-icon-btn danger"
                          title="Archive claim"
                          aria-label={`Archive ${c.subject}`}
                          onClick={() => setConfirmDelete({ kind: 'claim', id: c.id, title: `${c.subject} ${c.predicate}` })}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                    <h3>
                      {c.subject} <span className="claim-predicate">{c.predicate}</span>
                    </h3>
                    <p>{c.value || 'No value recorded'}</p>
                    {c.provenance && (
                      <div className="nar-fact">
                        <b>Provenance</b>
                        {c.provenance}
                      </div>
                    )}
                    {c.entities?.length > 0 && (
                      <div className="nar-card-foot">
                        {c.entities.map((e) => (
                          <span key={`${e.entity_id}-${e.role}`}>
                            <Link2 size={11} />
                            {e.name} · {e.role}
                          </span>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      className="tiny-action"
                      onClick={() => setKnowledgeForm({ ...knowledgeForm, claimId: c.id })}
                    >
                      <BookKey size={12} /> Track who knows this
                    </button>
                  </article>
                ))}
                {!visibleClaims.length && (
                  <div className="nar-empty">
                    <BookKey size={21} />
                    <b>No knowledge claims yet</b>
                    <span>Add an objective fact, rumor, belief, or unresolved mystery.</span>
                  </div>
                )}
              </div>
            </section>

            <aside className="nar-panel nar-create">
              <h2>Knowledge at a story point</h2>
              <p>Inspect what a character could know by an event, and what has reached the audience.</p>
              <div className="nar-form">
                <label>
                  Character
                  {entitySelect(inspectChar, (e) => setInspectChar(e.target.value), ['character'])}
                </label>
                <label>
                  Story point
                  {eventSelect(inspectPoint, (e) => setInspectPoint(e.target.value))}
                </label>
              </div>
              <div className="inspection-section">
                <h3>Character knowledge ({inspection?.characterStates?.length || 0})</h3>
                {inspection?.characterStates?.map((s, i) => (
                  <div className="knowledge-row" key={s.id || i}>
                    <span className={`state-dot ${s.state}`} />
                    <div>
                      <b>
                        {s.character_name ? `${s.character_name}: ` : ''}
                        {s.subject} {s.predicate}
                      </b>
                      <small>
                        {humanize(s.state)} {s.acquired_title ? `· since ${s.acquired_title}` : ''}
                      </small>
                      {s.value && <p>{s.value}</p>}
                      {s.approved_exception && <i>Approved exception: {s.approved_exception}</i>}
                    </div>
                    {s.id && (
                      <div className="nar-card-actions">
                        <button
                          type="button"
                          className="relation-icon-btn"
                          title="Edit knowledge state"
                          aria-label="Edit knowledge state"
                          onClick={() =>
                            setKnowledgeForm({
                              id: s.id,
                              claimId: s.claim_id,
                              characterId: s.character_id,
                              state: s.state,
                              acquiredEventId: s.acquired_event_id || '',
                              note: s.note || '',
                              approvedException: s.approved_exception || '',
                            })
                          }
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          className="relation-icon-btn danger"
                          title="Remove knowledge state"
                          aria-label="Remove knowledge state"
                          onClick={() =>
                            setConfirmDelete({ kind: 'knowledgeState', id: s.id, title: `${s.character_name} — ${s.subject}` })
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="inspection-section">
                <h3>Audience knows ({inspection?.audienceClaims?.length || 0})</h3>
                {inspection?.audienceClaims?.map((c) => (
                  <div className="knowledge-row" key={c.id}>
                    <span className="state-dot audience" />
                    <div>
                      <b>
                        {c.subject} {c.predicate}
                      </b>
                      <small>Revealed at {c.revealed_at || 'unknown point'}</small>
                      <p>{c.value}</p>
                    </div>
                  </div>
                ))}
              </div>

              <form className="nar-form knowledge-state-form" onSubmit={saveKnowledge}>
                <h3>{knowledgeForm.id ? 'Edit character state' : 'Record a character’s state'}</h3>
                <select
                  required
                  disabled={Boolean(knowledgeForm.id)}
                  value={knowledgeForm.claimId}
                  onChange={(e) => setKnowledgeForm({ ...knowledgeForm, claimId: e.target.value })}
                  aria-label="Claim"
                >
                  <option value="">Choose a claim…</option>
                  {claims.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.subject} — {c.predicate}
                    </option>
                  ))}
                </select>
                <select
                  required
                  disabled={Boolean(knowledgeForm.id)}
                  value={knowledgeForm.characterId}
                  onChange={(e) => setKnowledgeForm({ ...knowledgeForm, characterId: e.target.value })}
                  aria-label="Character"
                >
                  <option value="">Choose a character…</option>
                  {entities
                    .filter((e) => e.type === 'character')
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                </select>
                <select
                  value={knowledgeForm.state}
                  onChange={(e) => setKnowledgeForm({ ...knowledgeForm, state: e.target.value })}
                  aria-label="Knowledge state"
                >
                  {states.map((s) => (
                    <option key={s} value={s}>
                      {humanize(s)}
                    </option>
                  ))}
                </select>
                {eventSelect(knowledgeForm.acquiredEventId, (e) =>
                  setKnowledgeForm({ ...knowledgeForm, acquiredEventId: e.target.value }),
                )}
                <textarea
                  rows={2}
                  value={knowledgeForm.note}
                  onChange={(e) => setKnowledgeForm({ ...knowledgeForm, note: e.target.value })}
                  placeholder="Why do they know or believe this?"
                />
                <input
                  value={knowledgeForm.approvedException}
                  onChange={(e) => setKnowledgeForm({ ...knowledgeForm, approvedException: e.target.value })}
                  placeholder="Intentional exception (optional)"
                />
                <div className="nar-form-actions">
                  <button type="submit" className="subtle-button">
                    <Plus size={13} /> {knowledgeForm.id ? 'Update knowledge state' : 'Save knowledge state'}
                  </button>
                  {knowledgeForm.id && (
                    <button type="button" className="quiet-button" onClick={() => setKnowledgeForm(emptyKnowledgeState)}>
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            </aside>
          </div>
        )}

        {['clues', 'arcs', 'themes'].includes(tab) && (
          <div className="nar-content">
            <div className="nar-layout">
              <section className="nar-panel">
                <div className="nar-panel-heading">
                  <div>
                    <h2>
                      {tab === 'clues' ? 'Foreshadowing map' : tab === 'arcs' ? 'Arc milestones' : 'Themes across the story'}
                    </h2>
                    <p>
                      {tab === 'clues'
                        ? 'Link clues to mysteries, revelations, consequences, and payoffs.'
                        : tab === 'arcs'
                          ? 'Record turning points, choices, costs, and changes.'
                          : 'Connect thematic questions and motifs to plot threads.'}
                    </p>
                  </div>
                  <label className="module-search">
                    <Search size={14} />
                    <input placeholder="Search threads" value={threadSearch} onChange={(e) => setThreadSearch(e.target.value)} />
                  </label>
                </div>
                <div className="thread-chain">
                  {links.map((l) => (
                    <div key={l.id} className="thread-link-row">
                      <b>{l.source_title}</b>
                      <span>— {humanize(l.type)} →</span>
                      <b>{l.target_title}</b>
                      <button
                        type="button"
                        className="relation-icon-btn danger"
                        style={{ marginLeft: 'auto' }}
                        title="Remove thread link"
                        aria-label="Remove thread link"
                        onClick={() => setConfirmDelete({ kind: 'threadLink', id: l.id, title: `${l.source_title} → ${l.target_title}` })}
                      >
                        <Trash2 size={12} />
                      </button>
                      {l.description && <small>{l.description}</small>}
                    </div>
                  ))}
                </div>
                <div className="nar-thread-list">
                  {visibleThreads.map(cardThread)}
                  {!visibleThreads.length && (
                    <div className="nar-empty">
                      <Lightbulb size={21} />
                      <b>No {tab === 'themes' ? 'themes' : tab === 'arcs' ? 'arcs' : 'clues'} yet</b>
                      <span>Start with one thread. Its details and links can evolve as the story takes shape.</span>
                    </div>
                  )}
                </div>

                {tab === 'arcs' && (
                  <div className="arc-state-list">
                    <h3>Character turning points</h3>
                    {arcStates.map((s) => (
                      <article className="arc-state-card" key={s.id}>
                        <div className="nar-card-head">
                          <span className="thread-chip arc">{s.arc_title}</span>
                          <span>{s.character_name}</span>
                          <small>{s.event_title || 'No timeline point'}</small>
                          <div className="nar-card-actions">
                            <button
                              type="button"
                              className="relation-icon-btn"
                              title="Edit milestone"
                              aria-label="Edit milestone"
                              onClick={() =>
                                setArcForm({
                                  id: s.id,
                                  arcId: s.arc_id,
                                  characterId: s.character_id,
                                  eventId: s.event_id || '',
                                  beliefBefore: s.belief_before || '',
                                  challenge: s.challenge || '',
                                  choice: s.choice || '',
                                  cost: s.cost || '',
                                  change: s.change || '',
                                  unresolved: s.unresolved || '',
                                })
                              }
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="relation-icon-btn danger"
                              title="Remove milestone"
                              aria-label="Remove milestone"
                              onClick={() =>
                                setConfirmDelete({ kind: 'arcState', id: s.id, title: `${s.character_name} milestone` })
                              }
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                        <div className="arc-columns">
                          {[
                            ['Before', s.belief_before],
                            ['Challenge', s.challenge],
                            ['Choice', s.choice],
                            ['Cost', s.cost],
                            ['Change', s.change],
                            ['Unresolved', s.unresolved],
                          ]
                            .filter((x) => x[1])
                            .map(([name, value]) => (
                              <div key={name}>
                                <b>{name}</b>
                                <p>{value}</p>
                              </div>
                            ))}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <aside className="nar-panel nar-create">
                <h2>
                  {threadForm.id
                    ? `Edit ${humanize(threadForm.type)}`
                    : tab === 'themes'
                      ? 'Add a theme or motif'
                      : tab === 'arcs'
                        ? 'Create a character arc'
                        : 'Add a narrative thread'}
                </h2>
                <form className="nar-form" onSubmit={saveThread}>
                  <label>
                    Kind
                    <select value={threadForm.type} onChange={(e) => setThreadForm({ ...threadForm, type: e.target.value })}>
                      {(tab === 'themes' ? ['theme', 'motif'] : tab === 'arcs' ? ['arc'] : ['clue', 'mystery', 'revelation', 'payoff']).map(
                        (x) => (
                          <option key={x} value={x}>
                            {humanize(x)}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label>
                    Title
                    <input
                      required
                      maxLength={180}
                      value={threadForm.title}
                      onChange={(e) => setThreadForm({ ...threadForm, title: e.target.value })}
                      placeholder="A thread to follow"
                    />
                  </label>
                  <label>
                    Description
                    <textarea
                      rows={3}
                      maxLength={4000}
                      value={threadForm.description}
                      onChange={(e) => setThreadForm({ ...threadForm, description: e.target.value })}
                    />
                  </label>
                  <label>
                    Status
                    <select value={threadForm.status} onChange={(e) => setThreadForm({ ...threadForm, status: e.target.value })}>
                      {threadStatuses.map((x) => (
                        <option key={x} value={x}>
                          {humanize(x)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Related entities
                    <EntityPillPicker
                      entities={entities}
                      selectedIds={threadForm.entityIds}
                      onChange={(entityIds) => setThreadForm((prev) => ({ ...prev, entityIds }))}
                    />
                  </label>
                  {tab === 'clues' && (
                    <>
                      <label>
                        Intended interpretation
                        <textarea
                          rows={2}
                          value={threadForm.intendedInterpretation}
                          onChange={(e) => setThreadForm({ ...threadForm, intendedInterpretation: e.target.value })}
                        />
                      </label>
                      <label>
                        Alternative interpretation
                        <textarea
                          rows={2}
                          value={threadForm.alternativeInterpretation}
                          onChange={(e) => setThreadForm({ ...threadForm, alternativeInterpretation: e.target.value })}
                        />
                      </label>
                      <label>
                        Underlying explanation
                        <textarea
                          rows={2}
                          value={threadForm.explanation}
                          onChange={(e) => setThreadForm({ ...threadForm, explanation: e.target.value })}
                        />
                      </label>
                      <label>
                        First appearance
                        {eventSelect(threadForm.firstAppearanceEventId, (e) =>
                          setThreadForm({ ...threadForm, firstAppearanceEventId: e.target.value }),
                        )}
                      </label>
                      <label>
                        Earliest acceptable reveal
                        {eventSelect(threadForm.earliestRevealEventId, (e) =>
                          setThreadForm({ ...threadForm, earliestRevealEventId: e.target.value }),
                        )}
                      </label>
                      <label>
                        Additional linked event (optional)
                        <div className="nar-form-grid">
                          {eventSelect(threadAdditionalEvent, (e) => setThreadAdditionalEvent(e.target.value))}
                          <select value={threadEventRole} onChange={(e) => setThreadEventRole(e.target.value)}>
                            <option value="appearance">Appearance</option>
                            <option value="reveal">Reveal</option>
                            <option value="payoff">Payoff</option>
                          </select>
                        </div>
                      </label>
                      <div className="flag-row">
                        <label>
                          <input
                            type="checkbox"
                            checked={threadForm.optional}
                            onChange={(e) => setThreadForm({ ...threadForm, optional: e.target.checked })}
                          />
                          Optional clue
                        </label>
                        <label>
                          <input
                            type="checkbox"
                            checked={threadForm.intentionalAmbiguity}
                            onChange={(e) => setThreadForm({ ...threadForm, intentionalAmbiguity: e.target.checked })}
                          />
                          Intentional ambiguity
                        </label>
                        <label>
                          <input
                            type="checkbox"
                            checked={threadForm.futureInstallment}
                            onChange={(e) => setThreadForm({ ...threadForm, futureInstallment: e.target.checked })}
                          />
                          Future installment
                        </label>
                      </div>
                    </>
                  )}
                  {tab === 'arcs' && (
                    <label>
                      Notes
                      <textarea
                        rows={3}
                        value={threadForm.notes}
                        onChange={(e) => setThreadForm({ ...threadForm, notes: e.target.value })}
                      />
                    </label>
                  )}
                  {tab === 'themes' && (
                    <>
                      <label>
                        Intended interpretation
                        <textarea
                          rows={3}
                          value={threadForm.intendedInterpretation}
                          onChange={(e) => setThreadForm({ ...threadForm, intendedInterpretation: e.target.value })}
                        />
                      </label>
                      <label>
                        Related motif or evidence
                        <textarea
                          rows={2}
                          value={threadForm.notes}
                          onChange={(e) => setThreadForm({ ...threadForm, notes: e.target.value })}
                        />
                      </label>
                    </>
                  )}
                  <div className="nar-form-actions">
                    <button type="submit" className="primary-button">
                      <Plus size={14} /> {threadForm.id ? `Update ${humanize(threadForm.type)}` : `Save ${humanize(threadForm.type)}`}
                    </button>
                    {threadForm.id && (
                      <button
                        type="button"
                        className="quiet-button"
                        onClick={() => {
                          setThreadForm(emptyThread(tab === 'themes' ? 'theme' : tab === 'arcs' ? 'arc' : 'clue'));
                          setThreadAdditionalEvent('');
                        }}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>

                <div className="thread-link-editor">
                  <h3>
                    <Link2 size={14} /> Link story threads
                  </h3>
                  <form className="nar-form" onSubmit={saveThreadLink}>
                    <select
                      required
                      value={threadLinkForm.sourceThreadId}
                      onChange={(e) => setThreadLinkForm({ ...threadLinkForm, sourceThreadId: e.target.value })}
                      aria-label="Source thread"
                    >
                      <option value="">Source thread…</option>
                      {threads.map((t) => (
                        <option value={t.id} key={t.id}>
                          {t.title} · {t.type}
                        </option>
                      ))}
                    </select>
                    <select
                      required
                      value={threadLinkForm.type}
                      onChange={(e) => setThreadLinkForm({ ...threadLinkForm, type: e.target.value })}
                      aria-label="Link type"
                    >
                      {linkTypes.map((x) => (
                        <option value={x} key={x}>
                          {humanize(x)}
                        </option>
                      ))}
                    </select>
                    <select
                      required
                      value={threadLinkForm.targetThreadId}
                      onChange={(e) => setThreadLinkForm({ ...threadLinkForm, targetThreadId: e.target.value })}
                      aria-label="Destination thread"
                    >
                      <option value="">Destination thread…</option>
                      {threads
                        .filter((t) => t.id !== threadLinkForm.sourceThreadId)
                        .map((t) => (
                          <option value={t.id} key={t.id}>
                            {t.title} · {t.type}
                          </option>
                        ))}
                    </select>
                    <input
                      value={threadLinkForm.description}
                      onChange={(e) => setThreadLinkForm({ ...threadLinkForm, description: e.target.value })}
                      maxLength={2000}
                      placeholder="Link context"
                    />
                    <label className="checkbox-inline">
                      <input
                        type="checkbox"
                        checked={threadLinkForm.intentional}
                        onChange={(e) => setThreadLinkForm({ ...threadLinkForm, intentional: e.target.checked })}
                      />
                      Intentional link
                    </label>
                    <button type="submit" className="subtle-button">
                      <Plus size={13} /> Add link
                    </button>
                  </form>
                </div>

                {tab === 'arcs' && (
                  <div className="thread-link-editor">
                    <h3>{arcForm.id ? 'Edit turning point' : 'Record a turning point'}</h3>
                    <form className="nar-form" onSubmit={saveArc}>
                      <select
                        required
                        value={arcForm.arcId}
                        onChange={(e) => setArcForm({ ...arcForm, arcId: e.target.value })}
                        aria-label="Story arc"
                      >
                        <option value="">Choose arc…</option>
                        {threads
                          .filter((t) => t.type === 'arc')
                          .map((t) => (
                            <option value={t.id} key={t.id}>
                              {t.title}
                            </option>
                          ))}
                      </select>
                      {entitySelect(arcForm.characterId, (e) => setArcForm({ ...arcForm, characterId: e.target.value }), ['character'])}
                      {eventSelect(arcForm.eventId, (e) => setArcForm({ ...arcForm, eventId: e.target.value }))}
                      {[
                        ['beliefBefore', 'What they believed before'],
                        ['challenge', 'What challenges it'],
                        ['choice', 'The choice'],
                        ['cost', 'What it costs'],
                        ['change', 'How they change'],
                        ['unresolved', 'What remains unresolved'],
                      ].map(([key, placeholder]) => (
                        <textarea
                          key={key}
                          rows={2}
                          value={arcForm[key]}
                          onChange={(e) => setArcForm({ ...arcForm, [key]: e.target.value })}
                          placeholder={placeholder}
                        />
                      ))}
                      <div className="nar-form-actions">
                        <button type="submit" className="subtle-button">
                          <Plus size={13} /> {arcForm.id ? 'Update milestone' : 'Save milestone'}
                        </button>
                        {arcForm.id && (
                          <button type="button" className="quiet-button" onClick={() => setArcForm(emptyArc)}>
                            Cancel
                          </button>
                        )}
                      </div>
                    </form>
                  </div>
                )}
              </aside>
            </div>
            {continuityReportBlock}
          </div>
        )}

        {tab === 'integrity' && (
          <div className="nar-content integrity-workspace">
            <div className="integrity-intro">
              <ShieldCheck size={20} />
              <div>
                <b>Review the story before it drifts</b>
                <p>
                  Checks are deterministic and local. Review each flag, then decide whether to update the story or mark the situation
                  intentional.
                </p>
              </div>
            </div>
            {continuityReportBlock}
          </div>
        )}
      </div>

      <FeedbackBanner error={error} notice={notice} onDismissError={() => setError('')} />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        eyebrow="REMOVE NARRATIVE ITEM"
        title={confirmDelete ? `Remove “${confirmDelete.title}”?` : 'Remove item?'}
        description="This removes the item from active narrative views and continuity reports."
        confirmLabel="Remove"
        cancelLabel="Keep"
        danger
        icon={<Trash2 size={18} />}
        onConfirm={executeDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </section>
  );
}
