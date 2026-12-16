import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Search,
  Plus,
  FolderOpen,
  Users,
  Globe2,
  CalendarDays,
  Network,
  ShieldCheck,
  Settings,
  Archive,
  ChevronRight,
  Feather,
  MoreHorizontal,
  HardDrive,
  PanelLeftClose,
  PanelLeftOpen,
  BookKey,
  Lightbulb,
  GitBranch,
  Heart,
  Pencil,
  Trash2,
  Menu,
  X,
} from 'lucide-react';
import Modal from './components/Modal.jsx';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import { contrastTextForHex, formatIpcError, formatLocalDate, humanize } from './components/formatters.js';

const WorldBible = lazy(() => import('./WorldBible.jsx'));
const GraphExplorer = lazy(() => import('./GraphExplorer.jsx'));
const NarrativeStudio = lazy(() => import('./NarrativeStudio.jsx'));
const WritingStudio = lazy(() => import('./WritingStudio.jsx'));

const nav = [
  {
    label: 'Workspace',
    items: [
      ['Overview', BookOpen],
      ['Chapter & Scene Editor', Feather],
      ['World Bible', Globe2],
      ['Characters', Users],
      ['Timeline', CalendarDays],
      ['Knowledge', BookKey],
      ['Mysteries and foreshadowing', Lightbulb],
      ['Story arcs', GitBranch],
      ['Themes and motifs', Heart],
      ['Graph explorer', Network],
      ['Continuity', ShieldCheck],
    ],
  },
  {
    label: 'Library',
    items: [
      ['Research notes', FolderOpen],
      ['Archive', Archive],
    ],
  },
];

const emptyProject = { title: '', description: '', genre: '', format: '', status: 'draft' };
const bibleRoutes = { Characters: 'character', Locations: 'location', Factions: 'faction', 'Lore and History': 'lore' };
const narrativeRoutes = {
  Timeline: 'timeline',
  Knowledge: 'knowledge',
  'Mysteries and foreshadowing': 'clues',
  'Story arcs': 'arcs',
  'Themes and motifs': 'themes',
};
const writingRoutes = new Set(['Chapter & Scene Editor', 'Writing studio']);
const auxRoutes = {
  'Research notes': { view: 'World Bible', type: 'lore' },
  Continuity: { view: 'Narrative', tab: 'integrity' },
  Archive: { view: 'Archive' },
};

function readSavedTheme() {
  try {
    const saved = localStorage.getItem('mythweave-palette');
    return {
      palette: !saved || saved === 'ink' ? 'forest' : saved,
      accent: localStorage.getItem('mythweave-accent') || '#c58662',
    };
  } catch {
    return { palette: 'forest', accent: '#c58662' };
  }
}

function readSoundPref() {
  try {
    return localStorage.getItem('mythweave-click-sound') === 'on';
  } catch {
    return false;
  }
}

export default function App() {
  const [projects, setProjects] = useState([]);
  const [active, setActive] = useState(null);
  const [overview, setOverview] = useState(null);
  const [view, setView] = useState('Overview');
  const [bibleType, setBibleType] = useState('all');
  const [worldBibleLabel, setWorldBibleLabel] = useState('World Bible');
  const [narrativeTab, setNarrativeTab] = useState('timeline');
  const [targetEntityId, setTargetEntityId] = useState(null);
  const [targetSceneId, setTargetSceneId] = useState(null);
  const [motionFlip, setMotionFlip] = useState(false);

  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [soundOn, setSoundOn] = useState(readSoundPref);
  const [theme, setTheme] = useState(readSavedTheme);
  const [form, setForm] = useState(emptyProject);
  const [toast, setToast] = useState('');
  const [integrity, setIntegrity] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [appVersion, setAppVersion] = useState('');
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);

  const searchRef = useRef(null);
  const audioRef = useRef(null);
  const toastTimerRef = useRef(null);
  const switcherRef = useRef(null);

  const notify = useCallback((message) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 3000);
  }, []);

  const refresh = useCallback(async () => {
    const rows = await window.mythweave.projects.list();
    setProjects(rows);
    setActive((prev) => {
      if (prev && rows.some((r) => r.id === prev.id)) {
        return rows.find((r) => r.id === prev.id);
      }
      return rows[0] || null;
    });
  }, []);

  const loadOverview = useCallback(async (projectId) => {
    if (!projectId || !window.mythweave?.projects?.overview) {
      setOverview(null);
      return;
    }
    try {
      const data = await window.mythweave.projects.overview({ projectId });
      setOverview(data);
    } catch {
      setOverview(null);
    }
  }, []);

  useEffect(() => {
    refresh()
      .catch((error) => notify(formatIpcError(error, 'Could not open the local project database.')))
      .finally(() => setLoadingProjects(false));
  }, [refresh, notify]);

  useEffect(() => {
    if (active?.id && view === 'Overview') {
      loadOverview(active.id);
    }
  }, [active?.id, view, loadOverview]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme.palette;
    document.documentElement.style.setProperty('--custom-accent', theme.accent);
    document.documentElement.style.setProperty('--text-on-accent', contrastTextForHex(theme.accent));
    try {
      localStorage.setItem('mythweave-palette', theme.palette);
      localStorage.setItem('mythweave-accent', theme.accent);
    } catch {
      // Ignore storage quota restrictions
    }
  }, [theme]);

  useEffect(() => {
    setMotionFlip((v) => !v);
  }, [view, narrativeTab, bibleType, active?.id]);

  useEffect(() => {
    if (settingsOpen) {
      window.mythweave.app
        .version()
        .then(setAppVersion)
        .catch(() => setAppVersion('Unavailable'));
    }
  }, [settingsOpen]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === 'Escape') {
        setProjectMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!projectMenuOpen) return undefined;
    const onPointerDown = (event) => {
      if (switcherRef.current && !switcherRef.current.contains(event.target)) {
        setProjectMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [projectMenuOpen]);

  useEffect(() => {
    const onClick = (e) => {
      if (!soundOn || !e.target.closest('button,[role="button"]')) return;
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        const ctx = audioRef.current || (audioRef.current = new Ctx());
        if (ctx.state === 'suspended') ctx.resume();
        const now = ctx.currentTime;
        const noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.018), ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
        const source = ctx.createBufferSource();
        const filter = ctx.createBiquadFilter();
        const tap = ctx.createGain();
        source.buffer = noise;
        filter.type = 'bandpass';
        filter.frequency.value = 1900;
        filter.Q.value = 0.8;
        tap.gain.setValueAtTime(0.016, now);
        tap.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
        source.connect(filter);
        filter.connect(tap);
        tap.connect(ctx.destination);
        source.start(now);
        source.stop(now + 0.02);
      } catch {
        // Ignore unsupported audio contexts
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [soundOn]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      audioRef.current?.close().catch(() => {});
    };
  }, []);

  const filtered = useMemo(() => projects.filter((p) => p.title.toLowerCase().includes(search.toLowerCase())), [projects, search]);

  function openProjectDialog(project = null) {
    setEditingProjectId(project?.id || null);
    setForm(
      project
        ? {
            title: project.title,
            description: project.description || '',
            genre: project.genre || '',
            format: project.format || '',
            status: project.status || 'draft',
          }
        : emptyProject,
    );
    setModal(true);
  }

  async function saveProject(event) {
    event.preventDefault();
    try {
      const project = editingProjectId
        ? await window.mythweave.projects.update({ id: editingProjectId, ...form })
        : await window.mythweave.projects.create({
            title: form.title,
            description: form.description,
            genre: form.genre,
            format: form.format,
          });
      setProjects((prev) => (editingProjectId ? prev.map((p) => (p.id === project.id ? project : p)) : [project, ...prev]));
      setActive(project);
      setForm(emptyProject);
      setEditingProjectId(null);
      setModal(false);
      notify(editingProjectId ? 'Project changes saved.' : 'Project created and saved locally.');
    } catch (error) {
      notify(formatIpcError(error, 'Could not save project.'));
    }
  }

  async function deleteProject() {
    if (!active) return;
    try {
      await window.mythweave.projects.delete({ id: active.id });
      const rows = await window.mythweave.projects.list();
      setProjects(rows);
      setActive(rows[0] || null);
      setView('Overview');
      setDeleteConfirm(false);
      notify('Project deleted.');
    } catch (error) {
      notify(formatIpcError(error, 'Could not delete project.'));
    }
  }

  async function makeBackup() {
    try {
      const result = await window.mythweave.backup.create();
      if (!result.canceled) notify(`Backup saved${result.fileName ? ` (${result.fileName})` : ''}.`);
    } catch (error) {
      notify(formatIpcError(error, 'Backup failed.'));
    }
  }

  async function checkIntegrity() {
    try {
      const result = await window.mythweave.backup.integrity();
      const summary = result.result.join(', ');
      setIntegrity(summary);
      notify(`Database check: ${summary}`);
    } catch (error) {
      notify(formatIpcError(error, 'Database check failed.'));
    }
  }

  async function restoreBackup() {
    try {
      const result = await window.mythweave.backup.restore();
      if (!result.canceled) notify('Restoring backup and restarting…');
    } catch (error) {
      notify(formatIpcError(error, 'Could not restore backup.'));
    }
  }

  function navigate(label, options = {}) {
    setMobileMenuOpen(false);
    setTargetEntityId(options.entityId || null);
    setTargetSceneId(options.sceneId || null);

    if (writingRoutes.has(label)) {
      setView('Writing studio');
      return;
    }
    if (label === 'World Bible') {
      setWorldBibleLabel('World Bible');
      setBibleType('all');
      setView('World Bible');
      return;
    }
    if (label === 'Characters') {
      setWorldBibleLabel('Characters');
      setBibleType('character');
      setView('Characters');
      return;
    }
    if (auxRoutes[label]) {
      const route = auxRoutes[label];
      if (route.type) {
        setBibleType(route.type);
        setWorldBibleLabel(label);
      }
      if (route.tab) setNarrativeTab(route.tab);
      setView(route.view);
      return;
    }
    if (bibleRoutes[label]) {
      setWorldBibleLabel(label);
      setBibleType(bibleRoutes[label]);
      setView('World Bible');
      return;
    }
    if (narrativeRoutes[label]) {
      setNarrativeTab(narrativeRoutes[label]);
      setView('Narrative');
      return;
    }
    setView(label);
  }

  const narrativeViewNames = {
    timeline: 'Timeline',
    knowledge: 'Knowledge',
    clues: 'Mysteries and foreshadowing',
    arcs: 'Story arcs',
    themes: 'Themes and motifs',
    integrity: 'Continuity Inspector',
  };
  const currentViewName =
    view === 'Narrative' ? narrativeViewNames[narrativeTab] || 'Narrative' : view === 'World Bible' ? worldBibleLabel : view;

  const isNavSelected = (label) =>
    writingRoutes.has(label)
      ? view === 'Writing studio'
      : label === 'World Bible'
        ? view === 'World Bible' && bibleType === 'all'
        : label === 'Characters'
          ? view === 'Characters'
          : auxRoutes[label]
            ? view === auxRoutes[label].view && (!auxRoutes[label].tab || narrativeTab === auxRoutes[label].tab)
            : bibleRoutes[label]
              ? view === 'World Bible' && bibleType === bibleRoutes[label]
              : narrativeRoutes[label]
                ? view === 'Narrative' && narrativeTab === narrativeRoutes[label]
                : view === label;

  const issueTotal = overview?.issueCounts?.total || 0;

  return (
    <div className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${mobileMenuOpen ? 'sidebar-mobile-open' : ''}`}>
      <div className="sidebar-scrim" role="presentation" onClick={() => setMobileMenuOpen(false)} />
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand">
          <div className="brand-mark">
            <Feather size={17} />
          </div>
          <div className="brand-name">
            <strong>Mythweave</strong>
            <span>Desktop Studio</span>
          </div>
          <button
            type="button"
            className="icon-button collapse"
            aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
            title={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
            onClick={() => setSidebarCollapsed((v) => !v)}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <div className="project-switcher" ref={switcherRef}>
          <button
            type="button"
            className="project-select"
            aria-expanded={projectMenuOpen}
            aria-haspopup="listbox"
            onClick={() => setProjectMenuOpen((v) => !v)}
          >
            <div className="project-monogram">{active?.title?.slice(0, 1)?.toUpperCase() || 'M'}</div>
            <div className="project-select-copy">
              <small>STORY PROJECT</small>
              <b>{active?.title || 'Choose a project'}</b>
            </div>
            <ChevronRight size={15} />
          </button>
          {projectMenuOpen && (
            <div className="project-menu" role="listbox" aria-label="Switch project">
              {projects.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  role="option"
                  aria-selected={active?.id === p.id}
                  className={active?.id === p.id ? 'active' : ''}
                  onClick={() => {
                    setActive(p);
                    setView('Overview');
                    setProjectMenuOpen(false);
                    setMobileMenuOpen(false);
                  }}
                >
                  <span>{p.title.slice(0, 1).toUpperCase()}</span>
                  {p.title}
                </button>
              ))}
              <button
                type="button"
                className="project-menu-new"
                onClick={() => {
                  setProjectMenuOpen(false);
                  openProjectDialog();
                }}
              >
                <Plus size={14} /> New project
              </button>
            </div>
          )}
        </div>

        <div className="nav-scroll">
          {nav.map((group) => (
            <section className="nav-group" key={group.label}>
              <div className="nav-heading">{group.label}</div>
              {group.items.map(([label, Icon]) => (
                <button
                  type="button"
                  key={label}
                  title={sidebarCollapsed ? label : undefined}
                  className={`nav-item ${isNavSelected(label) ? 'selected' : ''}`}
                  aria-current={isNavSelected(label) ? 'page' : undefined}
                  onClick={() => navigate(label)}
                >
                  <Icon size={17} />
                  <span>{label}</span>
                  {label === 'Continuity' && issueTotal > 0 && <i className="nav-dot" title={`${issueTotal} continuity items`} />}
                </button>
              ))}
            </section>
          ))}

          <section className="nav-group">
            <div className="nav-heading nav-heading-row">
              <span>Projects</span>
              <button type="button" aria-label="New project" title="New project" onClick={() => openProjectDialog()}>
                <Plus size={14} />
              </button>
            </div>
            {filtered.map((project) => (
              <button
                type="button"
                className={`nav-item project-link ${active?.id === project.id ? 'selected' : ''}`}
                key={project.id}
                onClick={() => {
                  setActive(project);
                  setView('Overview');
                  setMobileMenuOpen(false);
                }}
              >
                <span className="project-bullet" />
                <span>{project.title}</span>
              </button>
            ))}
          </section>
        </div>

        <div className="sidebar-bottom">
          <button
            type="button"
            className="nav-item"
            title={sidebarCollapsed ? 'Back up database' : undefined}
            onClick={makeBackup}
          >
            <HardDrive size={17} />
            <span>Back up database</span>
          </button>
          <button
            type="button"
            className="nav-item"
            title={sidebarCollapsed ? 'Check database' : undefined}
            onClick={checkIntegrity}
          >
            <ShieldCheck size={17} />
            <span>Check database</span>
          </button>
          <button
            type="button"
            className="nav-item"
            title={sidebarCollapsed ? 'Settings' : undefined}
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={17} />
            <span>Settings</span>
          </button>
          <div className="local-status">
            <span className="status-light" />
            <span>Stored on this device</span>
            <MoreHorizontal size={16} />
          </div>
        </div>
      </aside>

      <main className={`main-area ${motionFlip ? 'motion-enter' : ''}`}>
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-button mobile-menu-btn"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu size={18} />
            </button>
            <div className="breadcrumbs">
              <span>{active?.title || 'Mythweave'}</span>
              <ChevronRight size={14} />
              <b>{currentViewName}</b>
            </div>
          </div>
          <div className="top-actions">
            <label className="search-box">
              <Search size={15} />
              <input
                ref={searchRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter projects..."
                aria-label="Filter projects"
              />
              <kbd>Ctrl K</kbd>
            </label>
            <button type="button" className="avatar" title="Workspace settings" onClick={() => setSettingsOpen(true)}>
              W
            </button>
          </div>
        </header>

        {loadingProjects ? (
          <div className="view-loading">Opening local workspace…</div>
        ) : active ? (
          <Suspense fallback={<div className="view-loading">Loading workspace…</div>}>
            {view === 'Writing studio' ? (
              <WritingStudio key={active.id} project={active} initialSceneId={targetSceneId} />
            ) : view === 'Characters' ? (
              <WorldBible
                key={`${active.id}-characters`}
                project={active}
                initialType="character"
                fixedType
                initialEntityId={targetEntityId}
                onOpenScene={(sceneId) => navigate('Chapter & Scene Editor', { sceneId })}
              />
            ) : view === 'World Bible' ? (
              <WorldBible
                key={`${active.id}-${bibleType}`}
                project={active}
                initialType={bibleType}
                initialEntityId={targetEntityId}
                onOpenScene={(sceneId) => navigate('Chapter & Scene Editor', { sceneId })}
              />
            ) : view === 'Archive' ? (
              <WorldBible key={`${active.id}-archive`} project={active} archivedOnly />
            ) : view === 'Graph explorer' ? (
              <GraphExplorer
                key={active.id}
                project={active}
                onOpenEntity={(entityId) => navigate('World Bible', { entityId })}
              />
            ) : view === 'Narrative' ? (
              <NarrativeStudio key={active.id} project={active} initialTab={narrativeTab} onTabChange={setNarrativeTab} />
            ) : (
              <section className="content">
                <div className="eyebrow">
                  Project Overview <span className="eyebrow-sep">/</span> {active.status}
                </div>
                <div className="hero-row">
                  <div>
                    <h1>{active.title}</h1>
                    <p className="hero-subtitle">
                      {active.description || 'Your world, its people, and the stories that connect them.'}
                    </p>
                  </div>
                  <button type="button" className="primary-button" onClick={() => navigate('Chapter & Scene Editor')}>
                    <Feather size={16} /> Open writing studio
                  </button>
                </div>

                <div className="project-meta">
                  {active.genre && <span>{active.genre}</span>}
                  {active.format && <span>{active.format}</span>}
                  <span>Created {formatLocalDate(active.created_at)}</span>
                  <button type="button" className="text-button" onClick={() => openProjectDialog(active)}>
                    <Pencil size={13} /> Edit project
                  </button>
                  <button type="button" className="text-button danger-text" onClick={() => setDeleteConfirm(true)}>
                    <Trash2 size={13} /> Delete project
                  </button>
                </div>

                <div className="overview-stats">
                  <div className="stat-card">
                    <small>Manuscript</small>
                    <strong>{(overview?.counts?.words || 0).toLocaleString()} words</strong>
                    <span>
                      {overview?.counts?.chapters || 0} chapters · {overview?.counts?.scenes || 0} scenes
                    </span>
                  </div>
                  <div className="stat-card">
                    <small>World Bible</small>
                    <strong>{overview?.counts?.entities || 0} entries</strong>
                    <span>{overview?.counts?.characters || 0} characters recorded</span>
                  </div>
                  <div className="stat-card">
                    <small>Daily Goal</small>
                    <strong>
                      {(overview?.goal?.words_written || 0).toLocaleString()} / {(overview?.goal?.daily_word_goal || 0).toLocaleString()}
                    </strong>
                    <span>Words written today</span>
                  </div>
                  <div className="stat-card">
                    <small>Continuity</small>
                    <strong>{issueTotal === 0 ? 'All clear' : `${issueTotal} ${issueTotal === 1 ? 'note' : 'notes'}`}</strong>
                    <span>
                      {overview?.issueCounts?.error || 0} errors · {overview?.issueCounts?.warning || 0} warnings
                    </span>
                  </div>
                </div>

                <div className="section-title">
                  <div>
                    <h2>Your narrative workspace</h2>
                    <p>A calm place to develop the pieces of your story.</p>
                  </div>
                  <button type="button" className="subtle-button" onClick={() => openProjectDialog()}>
                    <Plus size={15} /> New project
                  </button>
                </div>

                <div className="workspace-grid">
                  <button type="button" className="workspace-card large" onClick={() => navigate('Chapter & Scene Editor')}>
                    <div className="card-icon amber">
                      <Feather size={18} />
                    </div>
                    <div className="card-copy">
                      <h3>Chapter &amp; scene editor</h3>
                      <p>Draft the story itself, alongside your worldbuilding.</p>
                    </div>
                    <ChevronRight size={16} />
                  </button>
                  <button type="button" className="workspace-card" onClick={() => navigate('World Bible')}>
                    <div className="card-icon sage">
                      <Globe2 size={17} />
                    </div>
                    <div className="card-copy">
                      <h3>World Bible</h3>
                      <p>Keep places, lore, and rules close at hand.</p>
                    </div>
                    <ChevronRight size={16} />
                  </button>
                  <button type="button" className="workspace-card" onClick={() => navigate('Characters')}>
                    <div className="card-icon lilac">
                      <Users size={17} />
                    </div>
                    <div className="card-copy">
                      <h3>Characters</h3>
                      <p>Give every voice a history and a reason.</p>
                    </div>
                    <ChevronRight size={16} />
                  </button>
                </div>

                <div className="lower-grid">
                  <div className="panel">
                    <div className="panel-heading">
                      <div>
                        <h3>Recently in your world</h3>
                        <p>Pick up where your imagination left off.</p>
                      </div>
                      <button type="button" className="text-button" onClick={() => navigate('World Bible')}>
                        View all <ChevronRight size={14} />
                      </button>
                    </div>

                    {overview?.recentScenes?.length || overview?.recentEntities?.length ? (
                      <div className="overview-list">
                        {overview.recentScenes.slice(0, 3).map((scene) => (
                          <button
                            type="button"
                            key={`scene-${scene.id}`}
                            className="overview-item"
                            onClick={() => navigate('Chapter & Scene Editor', { sceneId: scene.id })}
                          >
                            <div className="overview-item-main">
                              <b>{scene.title}</b>
                              <small>
                                Scene in {scene.chapter_title} · {humanize(scene.status)}
                              </small>
                            </div>
                            <span>{scene.word_count} words</span>
                          </button>
                        ))}
                        {overview.recentEntities.slice(0, 3).map((entity) => (
                          <button
                            type="button"
                            key={`ent-${entity.id}`}
                            className="overview-item"
                            onClick={() => navigate('World Bible', { entityId: entity.id })}
                          >
                            <div className="overview-item-main">
                              <b>{entity.name}</b>
                              <small>
                                {humanize(entity.type)}
                                {entity.summary ? ` · ${entity.summary}` : ''}
                              </small>
                            </div>
                            <span>{humanize(entity.canon_status)}</span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="empty-state">
                        <b>Your story is ready to take shape</b>
                        <p>Add a character, place, or first scene to begin building connections.</p>
                        <button type="button" className="text-button" onClick={() => navigate('Characters')}>
                          Add your first character <ChevronRight size={14} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="panel side-panel">
                    <div className="panel-heading">
                      <div>
                        <h3>Story pulse</h3>
                        <p>Active threads and continuity status.</p>
                      </div>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => navigate('Continuity')}
                        title="Open Continuity Inspector"
                      >
                        Inspect <ChevronRight size={14} />
                      </button>
                    </div>

                    {overview?.activeThreads?.length ? (
                      <div className="overview-list">
                        {overview.activeThreads.map((t) => (
                          <button
                            type="button"
                            key={t.id}
                            className="overview-item"
                            onClick={() =>
                              navigate(
                                ['theme', 'motif'].includes(t.type)
                                  ? 'Themes and motifs'
                                  : t.type === 'arc'
                                    ? 'Story arcs'
                                    : 'Mysteries and foreshadowing',
                              )
                            }
                          >
                            <div className="overview-item-main">
                              <b>{t.title}</b>
                              <small>
                                {humanize(t.type)} · {humanize(t.status)}
                              </small>
                            </div>
                            <ChevronRight size={14} />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <>
                        <div className="pulse-empty">
                          <span>01</span>
                          <div>
                            <b>Begin with a question</b>
                            <p>Themes give your story a reason to stay with the reader.</p>
                          </div>
                        </div>
                        <div className="pulse-empty">
                          <span>02</span>
                          <div>
                            <b>Follow a thread</b>
                            <p>Clues, secrets, and relationships will find their place here.</p>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {integrity && <p className="integrity-note">Database integrity: {integrity}</p>}
              </section>
            )}
          </Suspense>
        ) : (
          <section className="welcome">
            <div className="welcome-symbol">
              <Feather size={25} />
            </div>
            <div className="eyebrow">Local Narrative Studio</div>
            <h1>
              Every world starts
              <br />
              with a <em>what if.</em>
            </h1>
            <p>Create a private, local project and begin shaping the characters, places, and threads of your story.</p>
            <button type="button" className="primary-button" onClick={() => openProjectDialog()}>
              <Plus size={16} /> Create your first project
            </button>
            <small>Your work stays on this device.</small>
          </section>
        )}
      </main>

      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}

      <Modal
        open={modal}
        onClose={() => {
          setModal(false);
          setEditingProjectId(null);
        }}
        titleId="new-project-title"
      >
        <form onSubmit={saveProject}>
          <div className="eyebrow">{editingProjectId ? 'EDIT STORY PROJECT' : 'NEW STORY PROJECT'}</div>
          <h2 id="new-project-title">{editingProjectId ? 'Save your project details.' : 'Give your world a name.'}</h2>
          <p className="modal-lead">
            {editingProjectId ? 'Update the title and details for this story.' : 'You can fill in the rest whenever you’re ready.'}
          </p>
          <label>
            Project title
            <input
              autoFocus
              required
              maxLength={120}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. The Glass Meridian"
            />
          </label>
          <label>
            Short description
            <textarea
              rows={3}
              maxLength={4000}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="A note to your future self..."
            />
          </label>
          <div className="modal-row">
            <label>
              Genre
              <input
                maxLength={120}
                value={form.genre}
                onChange={(e) => setForm({ ...form, genre: e.target.value })}
                placeholder="Fantasy, mystery..."
              />
            </label>
            <label>
              Format
              <input
                maxLength={120}
                value={form.format}
                onChange={(e) => setForm({ ...form, format: e.target.value })}
                placeholder="Novel, game..."
              />
            </label>
          </div>
          {editingProjectId && (
            <label>
              Project status
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="draft">Draft</option>
                <option value="active">Active</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          )}
          <div className="modal-actions">
            <button
              type="button"
              className="subtle-button"
              onClick={() => {
                setModal(false);
                setEditingProjectId(null);
              }}
            >
              Cancel
            </button>
            <button className="primary-button" type="submit">
              {editingProjectId ? <Pencil size={15} /> : <Plus size={15} />} {editingProjectId ? 'Save changes' : 'Create project'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteConfirm && active)}
        eyebrow="DELETE STORY PROJECT"
        title={active ? `Delete “${active.title}”?` : 'Delete project?'}
        description="This permanently removes the project and its characters, notes, timeline, and manuscript from this device."
        confirmLabel="Delete project"
        cancelLabel="Keep project"
        danger
        icon={<Trash2 size={18} />}
        onConfirm={deleteProject}
        onCancel={() => setDeleteConfirm(false)}
      />

      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} showClose closeLabel="Close settings" titleId="settings-title">
        <div className="eyebrow">LOCAL WORKSPACE</div>
        <h2 id="settings-title">Settings</h2>
        <p className="modal-lead">Mythweave keeps your projects and manuscript on this device.</p>
        <div className="settings-detail">
          <span>Application version</span>
          <b>{appVersion || 'Loading…'}</b>
        </div>
        <div className="settings-detail">
          <span>Storage</span>
          <b>This device · SQLite</b>
        </div>
        <div className="settings-detail">
          <span>Click sounds</span>
          <button
            type="button"
            className={`sound-toggle ${soundOn ? 'on' : ''}`}
            role="switch"
            aria-checked={soundOn}
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              try {
                localStorage.setItem('mythweave-click-sound', next ? 'on' : 'off');
              } catch {
                // Ignore
              }
            }}
          >
            {soundOn ? 'On' : 'Off'}
          </button>
        </div>

        <div className="theme-customizer">
          <div className="theme-customizer-heading">
            <div>
              <b>Appearance</b>
              <small>Choose a palette and tune its accent.</small>
            </div>
            <input
              aria-label="Custom accent color"
              type="color"
              value={theme.accent}
              onChange={(e) => setTheme((t) => ({ ...t, accent: e.target.value }))}
            />
          </div>
          <div className="theme-options" role="group" aria-label="App theme">
            {[
              ['forest', 'Canopy'],
              ['obsidian', 'Obsidian'],
              ['slate', 'Slate'],
              ['plum', 'Dusk'],
              ['ocean', 'Ocean'],
              ['ember', 'Ember'],
              ['rosewood', 'Rosewood'],
              ['paper', 'Paper'],
              ['sepia', 'Vellum'],
              ['daylight', 'Ivory'],
            ].map(([id, label]) => (
              <button
                type="button"
                key={id}
                className={`theme-option ${theme.palette === id ? 'selected' : ''}`}
                aria-pressed={theme.palette === id}
                onClick={() => setTheme((t) => ({ ...t, palette: id }))}
              >
                <i className={`theme-swatch ${id}`} />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="subtle-button" onClick={makeBackup}>
            <HardDrive size={14} /> Create backup
          </button>
          <button type="button" className="subtle-button" onClick={restoreBackup}>
            <Archive size={14} /> Restore backup
          </button>
          <button type="button" className="subtle-button" onClick={checkIntegrity}>
            <ShieldCheck size={14} /> Check database
          </button>
        </div>
      </Modal>
    </div>
  );
}
