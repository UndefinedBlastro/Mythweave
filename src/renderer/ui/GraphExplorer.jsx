import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import cytoscape from 'cytoscape';
import { Network, Search, Maximize2, RefreshCw, Link2, RotateCcw, ArrowUpRight, Trash2 } from 'lucide-react';
import FeedbackBanner from './components/FeedbackBanner.jsx';
import { formatIpcError, humanize } from './components/formatters.js';

const palette = {
  character: '#d2b273',
  location: '#9caf8e',
  faction: '#bc9dc9',
  event: '#dc9779',
  world_rule: '#81b4b4',
  object: '#d4b77f',
  culture: '#b99a79',
  religion: '#a9a0d0',
  lore: '#8997aa',
};

function readGraphTheme() {
  const styles = getComputedStyle(document.documentElement);
  return {
    labelBg: styles.getPropertyValue('--graph-label-bg').trim() || '#141d18',
    labelText: styles.getPropertyValue('--graph-label-text').trim() || '#ebeee7',
    edgeLabel: styles.getPropertyValue('--graph-edge-label').trim() || '#b7beb0',
    edgeLine: styles.getPropertyValue('--graph-edge-line').trim() || '#546659',
    nodeBorder: styles.getPropertyValue('--graph-node-border').trim() || '#1d2a22',
    accent: styles.getPropertyValue('--accent').trim() || '#c58662',
  };
}

export default function GraphExplorer({ project, onOpenEntity }) {
  const container = useRef(null);
  const cy = useRef(null);
  const noticeTimer = useRef(null);

  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  const [focus, setFocus] = useState(null);
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [entities, setEntities] = useState([]);
  const [connectTarget, setConnectTarget] = useState('');
  const [relation, setRelation] = useState('knows');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const showNotice = useCallback((text) => {
    setNotice(text);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2500);
  }, []);

  useEffect(() => () => noticeTimer.current && window.clearTimeout(noticeTimer.current), []);

  const load = useCallback(
    async (id) => {
      try {
        const data = await window.mythweave.graph.load({ projectId: project.id, focusId: id || undefined });
        setNodes(data.nodes);
        setEdges(data.edges);
        setFocus(id || null);
      } catch (e) {
        setError(formatIpcError(e, 'Could not load graph data.'));
      }
    },
    [project.id],
  );

  useEffect(() => {
    window.mythweave.entities
      .list({ projectId: project.id })
      .then(setEntities)
      .catch((e) => setError(formatIpcError(e, 'Could not load entities.')));
    load();
  }, [project.id, load]);

  const visibleNodes = useMemo(
    () => (typeFilter === 'all' ? nodes : nodes.filter((n) => n.type === typeFilter || n.id === focus || n.id === selected?.id)),
    [nodes, typeFilter, focus, selected?.id],
  );

  const visibleEdges = useMemo(() => {
    const ids = new Set(visibleNodes.map((n) => n.id));
    return edges.filter((e) => ids.has(e.source_id) && ids.has(e.target_id));
  }, [edges, visibleNodes]);

  const applyGraphStyle = useCallback((instance) => {
    if (!instance) return;
    const theme = readGraphTheme();
    instance.style([
      {
        selector: 'node',
        style: {
          'background-color': (el) => palette[el.data('type')] || '#b3aa91',
          label: 'data(label)',
          color: theme.labelText,
          'font-size': 11,
          'font-family': 'system-ui, sans-serif',
          'text-wrap': 'wrap',
          'text-max-width': 110,
          'text-valign': 'bottom',
          'text-margin-y': 8,
          'text-background-color': theme.labelBg,
          'text-background-opacity': 0.88,
          'text-background-padding': 2,
          width: 34,
          height: 34,
          'border-width': 1.5,
          'border-color': theme.nodeBorder,
        },
      },
      {
        selector: 'node:selected',
        style: {
          'border-width': 3,
          'border-color': theme.accent,
          'overlay-opacity': 0,
        },
      },
      {
        selector: 'edge',
        style: {
          width: 1.6,
          'line-color': theme.edgeLine,
          'target-arrow-color': theme.edgeLine,
          'target-arrow-shape': (el) => (el.data('directed') ? 'triangle' : 'none'),
          'curve-style': 'bezier',
          label: 'data(label)',
          'font-size': 9,
          color: theme.edgeLabel,
          'text-background-color': theme.labelBg,
          'text-background-opacity': 0.9,
          'text-background-padding': 2,
        },
      },
      {
        selector: ':selected',
        style: {
          'overlay-color': theme.accent,
          'overlay-opacity': 0.14,
        },
      },
    ]);
  }, []);

  useEffect(() => {
    if (!container.current) return undefined;
    const elements = [
      ...visibleNodes.map((n) => ({ data: { id: n.id, label: n.name, type: n.type, summary: n.summary } })),
      ...visibleEdges.map((e) => ({
        data: { id: e.id, source: e.source_id, target: e.target_id, label: e.type, directed: e.directed },
      })),
    ];
    if (cy.current) {
      cy.current.destroy();
      cy.current = null;
    }

    const instance = cytoscape({
      container: container.current,
      elements,
      layout: { name: 'cose', animate: false, fit: true, padding: 45, nodeRepulsion: 6500, idealEdgeLength: 115 },
      minZoom: 0.25,
      maxZoom: 2,
      wheelSensitivity: 0.18,
    });
    applyGraphStyle(instance);
    instance.on('tap', 'node', (event) => {
      const n = event.target;
      setSelected({ id: n.id(), name: n.data('label'), type: n.data('type'), summary: n.data('summary') });
      setConnectTarget('');
    });
    cy.current = instance;

    const observer = new ResizeObserver(() => {
      instance.resize();
    });
    observer.observe(container.current);

    const themeObserver = new MutationObserver(() => applyGraphStyle(instance));
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });

    return () => {
      observer.disconnect();
      themeObserver.disconnect();
      instance.destroy();
      cy.current = null;
    };
  }, [visibleNodes, visibleEdges, applyGraphStyle]);

  const matched = useMemo(
    () => (query.trim() ? visibleNodes.filter((n) => n.name.toLowerCase().includes(query.toLowerCase())) : []),
    [visibleNodes, query],
  );

  const selectedEdges = useMemo(() => {
    if (!selected) return [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    return edges
      .filter((e) => e.source_id === selected.id || e.target_id === selected.id)
      .map((e) => {
        const otherId = e.source_id === selected.id ? e.target_id : e.source_id;
        return {
          id: e.id,
          type: e.type,
          arrow: e.directed ? (e.source_id === selected.id ? '→' : '←') : '↔',
          otherId,
          otherNode: byId.get(otherId) || null,
          otherName: byId.get(otherId)?.name || 'Entry',
        };
      });
  }, [selected, edges, nodes]);

  function focusNode(id) {
    setSelected(nodes.find((n) => n.id === id) || null);
    load(id);
  }

  async function connect(e) {
    e.preventDefault();
    if (!selected || !connectTarget) return;
    try {
      await window.mythweave.relationships.save({
        projectId: project.id,
        sourceId: selected.id,
        targetId: connectTarget,
        type: relation,
        description: '',
        directed: true,
      });
      setConnectTarget('');
      await load(focus || selected.id);
      showNotice('Connection saved.');
    } catch (err) {
      setError(formatIpcError(err, 'Could not save connection.'));
    }
  }

  async function removeConnection(id) {
    try {
      await window.mythweave.relationships.remove({ projectId: project.id, id });
      await load(focus);
      showNotice('Connection removed.');
    } catch (err) {
      setError(formatIpcError(err, 'Could not remove connection.'));
    }
  }

  return (
    <div className="graph-page">
      <header className="module-header">
        <div>
          <div className="eyebrow">Narrative Connections</div>
          <h1>Graph explorer</h1>
          <p>Explore the relationships and connections in your project.</p>
        </div>
        <button type="button" className="subtle-button" onClick={() => load(focus)}>
          <RefreshCw size={14} /> Refresh
        </button>
      </header>

      <div className="graph-toolbar">
        <label className="module-search">
          <Search size={15} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a node in this view" />
          {query && matched.length > 0 && (
            <select aria-label="Search results" onChange={(e) => e.target.value && focusNode(e.target.value)} value="">
              <option value="">{matched.length} found</option>
              {matched.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          )}
        </label>
        <label className="select-label">
          Type
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter nodes by type">
            <option value="all">All types</option>
            {Object.keys(palette).map((t) => (
              <option key={t} value={t}>
                {humanize(t)}
              </option>
            ))}
          </select>
        </label>
        <span className="graph-scope">
          {focus ? 'Focused neighborhood · up to 2 hops' : 'Recent entries · up to 60 nodes'}
        </span>
        {focus && (
          <button type="button" className="subtle-button" onClick={() => load(null)}>
            <RotateCcw size={14} /> Recent view
          </button>
        )}
        <button type="button" className="subtle-button" onClick={() => cy.current?.fit(undefined, 45)}>
          <Maximize2 size={14} /> Fit view
        </button>
      </div>

      <div className="graph-layout">
        <div className="graph-canvas-wrap">
          <div className="graph-legend">
            {Object.entries(palette)
              .slice(0, 7)
              .map(([type, color]) => (
                <span key={type}>
                  <i style={{ background: color }} />
                  {humanize(type)}
                </span>
              ))}
          </div>
          <div className="cy-canvas" ref={container}>
            {!visibleNodes.length && (
              <div className="graph-empty">
                <Network size={24} />
                <b>No connected world yet</b>
                <p>Add World Bible entries and connect them to see the story structure emerge.</p>
              </div>
            )}
          </div>
          <div className="graph-count tabular">
            {visibleNodes.length} {visibleNodes.length === 1 ? 'node' : 'nodes'} <span>·</span> {visibleEdges.length}{' '}
            {visibleEdges.length === 1 ? 'connection' : 'connections'}
          </div>
        </div>

        <aside className="graph-inspector">
          {selected ? (
            <>
              <span className="detail-kind">{humanize(selected.type)}</span>
              <h2>{selected.name}</h2>
              <p className="inspector-summary">{selected.summary || 'No summary added yet.'}</p>
              <div className="inspector-actions">
                <button type="button" className="subtle-button" onClick={() => load(selected.id)}>
                  <Network size={14} /> Focus neighborhood
                </button>
                {onOpenEntity && (
                  <button type="button" className="quiet-button" onClick={() => onOpenEntity(selected.id)}>
                    <ArrowUpRight size={14} /> Open entry
                  </button>
                )}
              </div>

              {selectedEdges.length > 0 && (
                <>
                  <div className="inspector-divider" />
                  <h3>Connections ({selectedEdges.length})</h3>
                  <div className="graph-connections-list">
                    {selectedEdges.map((edge) => (
                      <div key={edge.id} className="graph-connection-chip">
                        <button
                          type="button"
                          className="graph-connection-target"
                          onClick={() => edge.otherNode && focusNode(edge.otherNode.id)}
                        >
                          <b>{edge.type}</b> {edge.arrow} {edge.otherName}
                        </button>
                        <button
                          type="button"
                          className="relation-icon-btn danger"
                          title="Remove connection"
                          aria-label={`Remove ${edge.type} connection`}
                          onClick={() => removeConnection(edge.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div className="inspector-divider" />
              <h3>
                <Link2 size={14} /> Create a connection
              </h3>
              <form className="graph-connect" onSubmit={connect}>
                <select value={connectTarget} onChange={(e) => setConnectTarget(e.target.value)} required>
                  <option value="">Connect to…</option>
                  {entities
                    .filter((e) => e.id !== selected.id)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} · {humanize(e.type)}
                      </option>
                    ))}
                </select>
                <input
                  required
                  value={relation}
                  onChange={(e) => setRelation(e.target.value)}
                  maxLength={80}
                  placeholder="Connection type"
                />
                <button type="submit" className="primary-button" disabled={!connectTarget}>
                  <Link2 size={14} /> Save connection
                </button>
              </form>
            </>
          ) : (
            <div className="inspector-placeholder">
              <b>Choose a node</b>
              <p>Select any node to inspect it and grow a focused neighborhood.</p>
            </div>
          )}
          <div className="graph-hint">
            <b>Reading this graph</b>
            <p>
              Nodes are lore entries. Lines show recorded relationships; arrows mark directed connections. Use “Focus neighborhood” to
              expand around a selected entry.
            </p>
          </div>
        </aside>
      </div>

      <FeedbackBanner error={error} notice={notice} onDismissError={() => setError('')} />
    </div>
  );
}
