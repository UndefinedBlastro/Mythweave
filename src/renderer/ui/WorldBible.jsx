import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Tag, Link2, Archive, Clock3, X, Save, Trash2, RotateCcw, Pencil, FileText } from 'lucide-react';
import Modal from './components/Modal.jsx';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import FeedbackBanner from './components/FeedbackBanner.jsx';
import { formatIpcError, formatLocalDateTime, humanize } from './components/formatters.js';

const types = [
  ['character', 'Characters'],
  ['location', 'Locations'],
  ['faction', 'Factions'],
  ['event', 'Events'],
  ['world_rule', 'World rules'],
  ['object', 'Objects & artifacts'],
  ['culture', 'Cultures'],
  ['religion', 'Religions'],
  ['lore', 'Lore & history'],
];

const fields = {
  character: [
    'aliases',
    'biography',
    'age or age range',
    'appearance',
    'personality',
    'public persona',
    'private self',
    'goals and desires',
    'needs',
    'fears',
    'flaws',
    'wounds and formative experiences',
    'false beliefs',
    'core values',
    'contradictions',
    'secrets',
    'skills and limitations',
    'voice and dialogue',
    'initial state',
    'intended final state',
  ],
  location: ['description', 'geography', 'culture', 'historical changes', 'ownership', 'notable events', 'connected characters', 'secrets'],
  faction: ['ideology', 'objectives', 'methods', 'leadership', 'resources', 'allies', 'enemies', 'internal divisions', 'historical origins', 'secrets'],
  event: ['date or range', 'causes', 'effects', 'participants', 'location', 'competing accounts', 'consequences', 'current relevance'],
  world_rule: ['domain', 'constraints', 'exceptions', 'dependencies', 'consequences', 'affected scenes or entities'],
  object: ['properties', 'origin', 'limitations', 'ownership history', 'narrative importance', 'known users', 'related mysteries'],
  culture: ['customs', 'beliefs', 'social structures', 'historical development', 'internal disagreements', 'interactions'],
  religion: ['customs', 'beliefs', 'tenets', 'practices', 'historical development', 'internal disagreements', 'interactions'],
  lore: ['account or record', 'sources', 'provenance', 'bias or uncertainty', 'related history'],
};

const label = (type) => types.find(([key]) => key === type)?.[1] || type;
const blank = (type = 'character') => ({ type, name: '', summary: '', details: {}, canonStatus: 'canon', tags: '' });

export default function WorldBible({ project, initialType = 'all', archivedOnly = false, fixedType = false, initialEntityId = null, onOpenScene = null }) {
  const [entities, setEntities] = useState([]);
  const [allEntities, setAllEntities] = useState([]);
  const [tags, setTags] = useState([]);
  const [selected, setSelected] = useState(null);
  const [relationships, setRelationships] = useState([]);
  const [backlinks, setBacklinks] = useState([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filter, setFilter] = useState(initialType);
  const [tagFilter, setTagFilter] = useState('');
  const [editing, setEditing] = useState(null);
  const [showAllDetails, setShowAllDetails] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [error, setError] = useState('');

  const [editingRelId, setEditingRelId] = useState(null);
  const [linkTarget, setLinkTarget] = useState('');
  const [linkType, setLinkType] = useState('knows');
  const [linkDescription, setLinkDescription] = useState('');
  const [linkPublic, setLinkPublic] = useState('');
  const [linkTruth, setLinkTruth] = useState('');
  const [linkBelief, setLinkBelief] = useState('');
  const [linkStart, setLinkStart] = useState('');
  const [linkEnd, setLinkEnd] = useState('');
  const [linkDirected, setLinkDirected] = useState(true);

  const [history, setHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 180);
    return () => window.clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    try {
      const [items, tgs, all] = await Promise.all([
        window.mythweave.entities.list({
          projectId: project.id,
          type: filter === 'all' ? undefined : filter,
          search: debouncedSearch || undefined,
          tagId: tagFilter || undefined,
          archivedOnly,
        }),
        window.mythweave.tags.list({ projectId: project.id }),
        window.mythweave.entities.list({ projectId: project.id }),
      ]);
      setEntities(items);
      setTags(tgs);
      setAllEntities(all);
      setSelected((prev) => {
        const wantedId = prev?.id || initialEntityId;
        if (!wantedId) return null;
        return items.find((e) => e.id === wantedId) || all.find((e) => e.id === wantedId) || null;
      });
    } catch (e) {
      setError(formatIpcError(e, 'Could not load World Bible entries.'));
    }
  }, [project.id, filter, debouncedSearch, tagFilter, archivedOnly, initialEntityId]);

  useEffect(() => {
    load();
  }, [load]);

  const resetLinkForm = useCallback(() => {
    setEditingRelId(null);
    setLinkTarget('');
    setLinkType('knows');
    setLinkDescription('');
    setLinkPublic('');
    setLinkTruth('');
    setLinkBelief('');
    setLinkStart('');
    setLinkEnd('');
    setLinkDirected(true);
  }, []);

  useEffect(() => {
    resetLinkForm();
    if (!selected) {
      setRelationships([]);
      setBacklinks([]);
      return;
    }
    window.mythweave.relationships
      .list({ projectId: project.id })
      .then((all) => setRelationships(all.filter((r) => r.source_id === selected.id || r.target_id === selected.id)))
      .catch(() => setRelationships([]));
    if (window.mythweave.writing?.backlinks) {
      window.mythweave.writing
        .backlinks({ projectId: project.id, entityId: selected.id })
        .then(setBacklinks)
        .catch(() => setBacklinks([]));
    }
  }, [project.id, selected?.id, resetLinkForm]);

  const knownEntities = useMemo(() => allEntities.filter((e) => e.id !== selected?.id), [allEntities, selected]);

  const pageTitle = archivedOnly
    ? 'Archive'
    : initialType === 'character'
      ? 'Characters'
      : initialType === 'location'
        ? 'Locations'
        : initialType === 'faction'
          ? 'Factions'
          : initialType === 'lore'
            ? 'Lore & Research'
            : 'World Bible';

  const pageDescription = archivedOnly
    ? 'Restore archived entries to return them to your active world.'
    : initialType === 'character'
      ? 'Build character profiles, motivations, contradictions, and evolving relationships.'
      : initialType === 'lore'
        ? 'Collect historical records, research notes, sources, and uncertain accounts.'
        : 'A connected home for the people, places, rules, and histories in your world.';

  async function save(e) {
    e.preventDefault();
    try {
      const cleanedDetails = Object.fromEntries(
        Object.entries(editing.details || {}).filter(([, val]) =>
          Array.isArray(val) ? val.length > 0 : val !== '' && val !== null && val !== undefined,
        ),
      );
      const entity = await window.mythweave.entities.save({
        projectId: project.id,
        id: editing.id,
        type: editing.type,
        name: editing.name,
        summary: editing.summary || '',
        details: cleanedDetails,
        canonStatus: editing.canonStatus || 'canon',
        tags:
          typeof editing.tags === 'string'
            ? editing.tags
                .split(',')
                .map((v) => v.trim())
                .filter(Boolean)
            : editing.tags || [],
      });
      setEditing(null);
      setShowAllDetails(false);
      await load();
      setSelected(entity);
      setError('');
    } catch (err) {
      setError(formatIpcError(err, 'Could not save this entry.'));
    }
  }

  async function confirmArchive() {
    if (!archiveTarget) return;
    try {
      await window.mythweave.entities.archive({ projectId: project.id, id: archiveTarget.id });
      setArchiveTarget(null);
      setSelected(null);
      await load();
    } catch (e) {
      setError(formatIpcError(e, 'Could not archive entry.'));
    }
  }

  async function restore() {
    if (!selected) return;
    try {
      await window.mythweave.entities.restore({ projectId: project.id, id: selected.id });
      setSelected(null);
      await load();
    } catch (e) {
      setError(formatIpcError(e, 'Could not restore entry.'));
    }
  }

  async function saveRelationship(e) {
    e.preventDefault();
    if (!selected || !linkTarget) return;
    if (linkTarget === selected.id) {
      setError('An entry cannot connect to itself.');
      return;
    }
    if (linkStart && linkEnd && linkEnd < linkStart) {
      setError('End date cannot be earlier than start date.');
      return;
    }
    try {
      await window.mythweave.relationships.save({
        projectId: project.id,
        id: editingRelId || undefined,
        sourceId: selected.id,
        targetId: linkTarget,
        type: linkType,
        description: linkDescription,
        directed: linkDirected,
        publicPerception: linkPublic,
        underlyingTruth: linkTruth,
        beliefs: linkBelief ? { general: linkBelief } : {},
        startDate: linkStart,
        endDate: linkEnd,
      });
      resetLinkForm();
      const all = await window.mythweave.relationships.list({ projectId: project.id });
      setRelationships(all.filter((r) => r.source_id === selected.id || r.target_id === selected.id));
      setError('');
    } catch (err) {
      setError(formatIpcError(err, 'Could not save connection.'));
    }
  }

  function startEditRelationship(rel) {
    const otherId = rel.source_id === selected.id ? rel.target_id : rel.source_id;
    setEditingRelId(rel.id);
    setLinkTarget(otherId);
    setLinkType(rel.type);
    setLinkDescription(rel.description || '');
    setLinkPublic(rel.public_perception || '');
    setLinkTruth(rel.underlying_truth || '');
    setLinkBelief(rel.beliefs?.general || '');
    setLinkStart(rel.start_date || '');
    setLinkEnd(rel.end_date || '');
    setLinkDirected(Boolean(rel.directed));
  }

  async function deleteRelationship(id) {
    try {
      await window.mythweave.relationships.remove({ projectId: project.id, id });
      setRelationships((rows) => rows.filter((r) => r.id !== id));
      if (editingRelId === id) resetLinkForm();
    } catch (err) {
      setError(formatIpcError(err, 'Could not remove connection.'));
    }
  }

  async function openHistory() {
    try {
      const rows = await window.mythweave.entities.history({ projectId: project.id, id: selected.id });
      setHistory(rows);
      setShowHistory(true);
    } catch (e) {
      setError(formatIpcError(e, 'Could not load edit history.'));
    }
  }

  const editingFields = editing ? fields[editing.type] || [] : [];
  const visibleEditFields = showAllDetails || editingFields.length <= 6
    ? editingFields
    : editingFields.filter((key, idx) => idx < 6 || Boolean(editing?.details?.[key]));

  return (
    <div className={`bible-layout ${initialType === 'character' ? 'character-atlas' : ''}`}>
      <header className="module-header">
        <div>
          <div className="eyebrow">
            {archivedOnly
              ? 'Project Archive'
              : initialType === 'character'
                ? 'Character Atlas'
                : initialType === 'lore'
                  ? 'Research Library'
                  : 'Project Knowledge Base'}
          </div>
          <h1>{pageTitle}</h1>
          <p>{pageDescription}</p>
        </div>
        {!archivedOnly && (
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              setShowAllDetails(false);
              setEditing(blank(filter === 'all' ? 'character' : filter));
            }}
          >
            <Plus size={15} /> New {initialType === 'character' ? 'character' : 'entry'}
          </button>
        )}
      </header>

      <div className="bible-toolbar">
        <label className="module-search">
          <Search size={15} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${fixedType ? 'characters' : 'names, summaries, and details'}`}
          />
        </label>
        {!fixedType && (
          <label className="select-label">
            Type
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">All types</option>
              {types.map(([t, n]) => (
                <option value={t} key={t}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="select-label">
          <Tag size={13} />
          <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} aria-label="Filter by tag">
            <option value="">All tags</option>
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.entity_count})
              </option>
            ))}
          </select>
        </label>
        <span className="result-count">
          {entities.length} {entities.length === 1 ? 'entry' : 'entries'}
        </span>
      </div>

      <div className="bible-columns">
        <div className="entity-list" role="list">
          {entities.length ? (
            entities.map((entity) => (
              <button
                type="button"
                key={entity.id}
                className={`entity-row ${selected?.id === entity.id ? 'active' : ''}`}
                onClick={() => setSelected(entity)}
              >
                <span className={`type-glyph ${entity.type}`}>
                  {entity.type === 'character'
                    ? 'C'
                    : entity.type === 'location'
                      ? 'L'
                      : entity.type === 'faction'
                        ? 'F'
                        : entity.type === 'event'
                          ? 'E'
                          : entity.type === 'world_rule'
                            ? 'R'
                            : '•'}
                </span>
                <span className="entity-row-copy">
                  <b>{entity.name}</b>
                  <small>
                    {label(entity.type)}
                    {entity.summary ? ` · ${entity.summary}` : ''}
                  </small>
                  {entity.tags?.length > 0 && (
                    <span className="tag-list">
                      {entity.tags.filter(Boolean).map((tag) => (
                        <i key={tag}>{tag}</i>
                      ))}
                    </span>
                  )}
                </span>
              </button>
            ))
          ) : (
            <div className="list-empty">
              <b>{archivedOnly ? 'Archive is empty' : 'No entries yet'}</b>
              <p>{archivedOnly ? 'Entries you archive from the World Bible will appear here.' : 'Create the first piece of your project knowledge base.'}</p>
              {!archivedOnly && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setShowAllDetails(false);
                    setEditing(blank(filter === 'all' ? 'character' : filter));
                  }}
                >
                  Add an entry <Plus size={13} />
                </button>
              )}
            </div>
          )}
        </div>

        <section className="entity-detail">
          {selected ? (
            <>
              <div className="detail-top">
                <div>
                  <span className="detail-kind">
                    {label(selected.type)} · {humanize(selected.canon_status)}
                  </span>
                  <h2>{selected.name}</h2>
                  {selected.summary && <p>{selected.summary}</p>}
                </div>
                <div className="detail-actions">
                  {archivedOnly ? (
                    <button type="button" className="subtle-button" title="Restore entry" onClick={restore}>
                      <RotateCcw size={14} /> Restore
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="subtle-button"
                        title="Edit entry"
                        onClick={() => {
                          setShowAllDetails(false);
                          setEditing({
                            id: selected.id,
                            type: selected.type,
                            name: selected.name,
                            summary: selected.summary,
                            details: selected.details,
                            canonStatus: selected.canon_status,
                            tags: selected.tags?.join(', ') || '',
                          });
                        }}
                      >
                        <Pencil size={13} /> Edit
                      </button>
                      <button type="button" className="icon-button" title="Edit history" aria-label="Edit history" onClick={openHistory}>
                        <Clock3 size={16} />
                      </button>
                      <button
                        type="button"
                        className="icon-button danger"
                        title="Archive entry"
                        aria-label="Archive entry"
                        onClick={() => setArchiveTarget(selected)}
                      >
                        <Archive size={16} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {selected.tags?.length > 0 && (
                <div className="detail-tags">
                  {selected.tags.map((tag) => (
                    <span key={tag}>
                      <Tag size={12} />
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="detail-fields">
                {Object.entries(selected.details || {})
                  .filter(([, value]) => value !== '' && value != null && (!Array.isArray(value) || value.length > 0))
                  .map(([key, value]) => (
                    <div className="fact-block" key={key}>
                      <label>{key}</label>
                      <p>{Array.isArray(value) ? value.join(', ') : String(value)}</p>
                    </div>
                  ))}
              </div>

              {backlinks.length > 0 && (
                <div className="connections-block">
                  <div className="connections-title">
                    <h3>
                      <FileText size={15} /> Scene appearances
                    </h3>
                    <span>{backlinks.length}</span>
                  </div>
                  <div className="overview-list">
                    {backlinks.map((b) => (
                      <div key={b.scene_id} className="relationship-row">
                        <b>{b.chapter_title}</b>
                        <span>·</span>
                        {onOpenScene ? (
                          <button type="button" className="relationship-target" onClick={() => onOpenScene(b.scene_id)}>
                            {b.scene_title}
                          </button>
                        ) : (
                          <span>{b.scene_title}</span>
                        )}
                        <small>{b.occurrences} {b.occurrences === 1 ? 'reference' : 'references'} in manuscript</small>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="connections-block">
                <div className="connections-title">
                  <h3>
                    <Link2 size={15} /> Connections
                  </h3>
                  <span>{relationships.length}</span>
                </div>
                {relationships.length ? (
                  relationships.map((r) => {
                    const otherId = r.source_id === selected.id ? r.target_id : r.source_id;
                    const other = allEntities.find((e) => e.id === otherId);
                    return (
                      <div className="relationship-row" key={r.id}>
                        <b>{r.type}</b>
                        <span>{r.directed ? (r.source_id === selected.id ? '→' : '←') : '↔'}</span>
                        {other ? (
                          <button type="button" className="relationship-target" onClick={() => setSelected(other)}>
                            {other.name}
                          </button>
                        ) : (
                          <span>Archived entry</span>
                        )}
                        <div className="relationship-actions">
                          {!archivedOnly && other && (
                            <button
                              type="button"
                              className="relation-icon-btn"
                              title="Edit connection"
                              aria-label="Edit connection"
                              onClick={() => startEditRelationship(r)}
                            >
                              <Pencil size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="relation-icon-btn danger"
                            title="Remove connection"
                            aria-label="Remove connection"
                            onClick={() => deleteRelationship(r.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                        {r.description && <small>{r.description}</small>}
                        {(r.start_date || r.end_date) && (
                          <small>
                            <b>Dates:</b> {r.start_date || '?'} — {r.end_date || 'ongoing'}
                          </small>
                        )}
                        {r.public_perception && (
                          <small>
                            <b>Public:</b> {r.public_perception}
                          </small>
                        )}
                        {r.underlying_truth && (
                          <small>
                            <b>Underlying truth:</b> {r.underlying_truth}
                          </small>
                        )}
                        {Object.entries(r.beliefs || {}).map(([who, belief]) => (
                          <small key={who}>
                            <b>{who} believes:</b> {belief}
                          </small>
                        ))}
                      </div>
                    );
                  })
                ) : (
                  <p className="muted-copy">Connect this entry to another piece of your world.</p>
                )}

                {!archivedOnly && (
                  <form className="link-form" onSubmit={saveRelationship}>
                    <select
                      required
                      disabled={Boolean(editingRelId)}
                      value={linkTarget}
                      onChange={(e) => setLinkTarget(e.target.value)}
                      aria-label="Target entry"
                    >
                      <option value="">Choose an entry…</option>
                      {knownEntities.map((e) => (
                        <option value={e.id} key={e.id}>
                          {e.name} · {label(e.type)}
                        </option>
                      ))}
                    </select>
                    <input
                      value={linkType}
                      onChange={(e) => setLinkType(e.target.value)}
                      maxLength={80}
                      placeholder="Connection type (e.g. protects)"
                      required
                    />
                    <textarea
                      className="span-two"
                      rows={2}
                      value={linkDescription}
                      onChange={(e) => setLinkDescription(e.target.value)}
                      maxLength={4000}
                      placeholder="Description or context"
                    />
                    <input
                      value={linkPublic}
                      onChange={(e) => setLinkPublic(e.target.value)}
                      maxLength={2000}
                      placeholder="Public perception (optional)"
                    />
                    <input
                      value={linkTruth}
                      onChange={(e) => setLinkTruth(e.target.value)}
                      maxLength={4000}
                      placeholder="Underlying truth (optional)"
                    />
                    <input
                      className="span-two"
                      value={linkBelief}
                      onChange={(e) => setLinkBelief(e.target.value)}
                      maxLength={2000}
                      placeholder="What a party believes (optional)"
                    />
                    <label className="relation-date">
                      Start <input type="date" value={linkStart} onChange={(e) => setLinkStart(e.target.value)} />
                    </label>
                    <label className="relation-date">
                      End <input type="date" value={linkEnd} onChange={(e) => setLinkEnd(e.target.value)} />
                    </label>
                    <label className="direction-toggle span-two">
                      <input type="checkbox" checked={linkDirected} onChange={(e) => setLinkDirected(e.target.checked)} />
                      Directed connection
                    </label>
                    <div className="link-form-actions">
                      {editingRelId && (
                        <button type="button" className="quiet-button" onClick={resetLinkForm}>
                          Cancel edit
                        </button>
                      )}
                      <button type="submit" className="subtle-button" disabled={!linkTarget}>
                        <Plus size={14} /> {editingRelId ? 'Save connection' : 'Connect'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </>
          ) : (
            <div className="detail-placeholder">
              <b>Select an entry to explore its details</b>
              <p>Every world entry can carry its own tags, history, and connections.</p>
            </div>
          )}
        </section>
      </div>

      <FeedbackBanner error={error} onDismissError={() => setError('')} />

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        className="entity-modal"
        titleId="entity-modal-title"
      >
        {editing && (
          <form onSubmit={save}>
            <div className="eyebrow">WORLD BIBLE ENTRY</div>
            <h2 id="entity-modal-title">{editing.id ? 'Edit entry' : 'Create an entry'}</h2>
            <div className="modal-row">
              <label>
                Type
                <select
                  value={editing.type}
                  onChange={(e) => setEditing({ ...editing, type: e.target.value })}
                >
                  {types.map(([t, n]) => (
                    <option value={t} key={t}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Canon status
                <select
                  value={editing.canonStatus || 'canon'}
                  onChange={(e) => setEditing({ ...editing, canonStatus: e.target.value })}
                >
                  <option value="canon">Confirmed canon</option>
                  <option value="provisional">Provisional</option>
                  <option value="rumor">Rumor or account</option>
                  <option value="deprecated">Deprecated</option>
                </select>
              </label>
            </div>

            <label>
              Name
              <input
                autoFocus
                required
                maxLength={180}
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="Give this entry a name"
              />
            </label>
            <label>
              Short summary
              <textarea
                rows={2}
                maxLength={2000}
                value={editing.summary || ''}
                onChange={(e) => setEditing({ ...editing, summary: e.target.value })}
                placeholder="A concise description"
              />
            </label>

            {editingFields.length > 6 && (
              <div className="details-form-toggle">
                <span className="muted-copy">Detail fields</span>
                <button type="button" className="text-button" onClick={() => setShowAllDetails((v) => !v)}>
                  {showAllDetails ? 'Show key fields' : `Show all ${editingFields.length} fields`}
                </button>
              </div>
            )}

            <div className="details-form-grid">
              {visibleEditFields.map((key) => {
                const rawVal = editing.details?.[key];
                const strVal = Array.isArray(rawVal) ? rawVal.join(', ') : rawVal ?? '';
                return (
                  <label key={key}>
                    {key}
                    <textarea
                      rows={2}
                      value={strVal}
                      onChange={(e) =>
                        setEditing({ ...editing, details: { ...editing.details, [key]: e.target.value } })
                      }
                    />
                  </label>
                );
              })}
            </div>

            <label>
              Tags
              <input
                value={typeof editing.tags === 'string' ? editing.tags : (editing.tags || []).join(', ')}
                onChange={(e) => setEditing({ ...editing, tags: e.target.value })}
                placeholder="Separate tags with commas"
              />
            </label>

            <div className="modal-actions">
              <button type="button" className="subtle-button" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="primary-button">
                <Save size={14} /> Save entry
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={showHistory}
        onClose={() => setShowHistory(false)}
        showClose
        closeLabel="Close edit history"
        className="history-modal"
        titleId="history-modal-title"
      >
        <div className="eyebrow">EDIT HISTORY</div>
        <h2 id="history-modal-title">{selected?.name}</h2>
        <p className="modal-lead">Earlier saved versions of this entry.</p>
        {history.length ? (
          history.map((item) => (
            <details key={item.id} className="history-item">
              <summary>{formatLocalDateTime(item.created_at)}</summary>
              <pre>{JSON.stringify(item.snapshot, null, 2)}</pre>
            </details>
          ))
        ) : (
          <p className="muted-copy">No previous edits have been saved.</p>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        eyebrow="ARCHIVE ENTRY"
        title={archiveTarget ? `Archive “${archiveTarget.name}”?` : 'Archive entry?'}
        description="Its relationships and history remain recoverable from the Archive view."
        confirmLabel="Archive entry"
        cancelLabel="Keep active"
        icon={<Archive size={18} />}
        onConfirm={confirmArchive}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
}
