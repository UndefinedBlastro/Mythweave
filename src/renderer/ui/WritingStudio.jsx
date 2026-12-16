import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import {
  BookOpen,
  Plus,
  Save,
  Search,
  ChevronDown,
  ChevronRight,
  Heading1,
  Heading2,
  Bold,
  Italic,
  Strikethrough,
  List,
  ListOrdered,
  Quote,
  Minus,
  Undo2,
  Redo2,
  Maximize2,
  Minimize2,
  History,
  Download,
  Link2,
  Clock3,
  CheckCircle2,
  AlertCircle,
  PanelRight,
  Target,
  X,
  CornerDownRight,
  FileText,
  PanelLeftClose,
  Pencil,
  Trash2,
} from 'lucide-react';
import { EntityReference, SceneReference } from './ReferenceNodes.js';
import Modal from './components/Modal.jsx';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import PromptDialog from './components/PromptDialog.jsx';
import FeedbackBanner from './components/FeedbackBanner.jsx';
import { formatIpcError, formatLocalDateTime } from './components/formatters.js';

const EMPTY = { type: 'doc', content: [{ type: 'paragraph' }] };
const extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: false, HTMLAttributes: { rel: 'noreferrer noopener' } },
  }),
  Placeholder.configure({ placeholder: 'The first line is always the hardest. Start anywhere…' }),
  EntityReference,
  SceneReference,
];
const statuses = ['idea', 'planned', 'drafting', 'revising', 'complete', 'archived'];
const words = (s = '') => (s.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) || []).length;

function collectMatches(doc, query, caseSensitive) {
  if (!doc || !query) return [];
  const needle = caseSensitive ? query : query.toLowerCase();
  const matches = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    const haystack = caseSensitive ? node.text : node.text.toLowerCase();
    let start = 0;
    while (true) {
      const index = haystack.indexOf(needle, start);
      if (index < 0) break;
      matches.push({ from: pos + index, to: pos + index + query.length, node });
      start = index + query.length;
    }
  });
  return matches;
}

export default function WritingStudio({ project, initialSceneId = null }) {
  const [chapters, setChapters] = useState([]);
  const [scenes, setScenes] = useState([]);
  const [allScenes, setAllScenes] = useState([]);
  const [entities, setEntities] = useState([]);
  const [goal, setGoal] = useState({ daily_word_goal: 500, words_written: 0 });
  const [activeChapter, setActiveChapter] = useState('');
  const [activeSceneId, setActiveSceneId] = useState('');
  const [openTabs, setOpenTabs] = useState([]);
  const [sceneMeta, setSceneMeta] = useState(null);
  const [recovery, setRecovery] = useState(null);
  const [savingState, setSavingState] = useState('saved');
  const [wordCount, setWordCount] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [focusMode, setFocusMode] = useState(false);
  const [rightOpen, setRightOpen] = useState(true);
  const [selectedEntity, setSelectedEntity] = useState(null);
  const [backlinks, setBacklinks] = useState([]);
  const [loreSearch, setLoreSearch] = useState('');
  const [chapterTitle, setChapterTitle] = useState('');
  const [sceneTitle, setSceneTitle] = useState('');
  const [sceneStatus, setSceneStatus] = useState('planned');
  const [revisionNote, setRevisionNote] = useState('');
  const [snapshots, setSnapshots] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [goalInput, setGoalInput] = useState('500');
  const [goalEditing, setGoalEditing] = useState(false);
  const [exportMenu, setExportMenu] = useState(false);
  const [exportChapter, setExportChapter] = useState('');
  const [dependencies, setDependencies] = useState([]);
  const [dependencyTarget, setDependencyTarget] = useState('');
  const [dependencyType, setDependencyType] = useState('prerequisite');
  const [dependencyNote, setDependencyNote] = useState('');
  const [sceneRefTarget, setSceneRefTarget] = useState('');
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [matchCount, setMatchCount] = useState(0);

  const [chapterDialog, setChapterDialog] = useState(null);
  const [confirmState, setConfirmState] = useState(null);

  const editorRef = useRef(null);
  const activeRef = useRef('');
  const activeChapterRef = useRef('');
  const sceneStatusRef = useRef('planned');
  const revisionNoteRef = useRef('');
  const sceneMetaRef = useRef(null);
  const savedMetaSnapshotRef = useRef({ title: '', summary: '' });
  const dirtyRef = useRef(false);
  const recoveryPending = useRef(null);
  const recoveryRunning = useRef(null);
  const recoveryDebounceRef = useRef(null);
  const saveTimer = useRef(null);
  const saveQueueRef = useRef(Promise.resolve());
  const noticeTimer = useRef(null);
  const loadToken = useRef(0);
  const paused = useRef(false);
  const updateHandler = useRef(null);
  const exportWrapRef = useRef(null);
  const findInputRef = useRef(null);

  activeChapterRef.current = activeChapter;
  sceneStatusRef.current = sceneStatus;
  revisionNoteRef.current = revisionNote;
  sceneMetaRef.current = sceneMeta;

  const showNotice = useCallback((msg) => {
    setNotice(msg);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2000);
  }, []);

  useEffect(() => () => noticeTimer.current && window.clearTimeout(noticeTimer.current), []);

  const editor = useEditor({
    extensions,
    content: EMPTY,
    immediatelyRender: false,
    editorProps: { attributes: { class: 'mythweave-prose', spellcheck: 'true', 'aria-label': 'Manuscript editor' } },
    onUpdate: ({ editor: e }) => updateHandler.current?.(e),
  });
  editorRef.current = editor;

  useEffect(() => {
    if (!replaceOpen || !editor || !findText) {
      setMatchCount(0);
      return;
    }
    setMatchCount(collectMatches(editor.state.doc, findText, matchCase).length);
  }, [replaceOpen, findText, matchCase, wordCount, editor]);

  useEffect(() => {
    if (replaceOpen) findInputRef.current?.focus();
  }, [replaceOpen]);

  const loadWorkspace = useCallback(
    async (preferredChapterId = null, preferredSceneId = null) => {
      try {
        const [c, ent, g, allProjectScenes] = await Promise.all([
          window.mythweave.writing.chapters({ projectId: project.id }),
          window.mythweave.entities.list({ projectId: project.id }),
          window.mythweave.writing.goal({ projectId: project.id }),
          window.mythweave.writing.scenes({ projectId: project.id }),
        ]);
        setChapters(c);
        setEntities(ent);
        setGoal(g);
        setGoalInput(String(g.daily_word_goal));
        setAllScenes(allProjectScenes);

        if (preferredSceneId) {
          const target = allProjectScenes.find((s) => s.id === preferredSceneId);
          if (target) {
            setActiveChapter(target.chapter_id);
            activeChapterRef.current = target.chapter_id;
            setScenes(allProjectScenes.filter((s) => s.chapter_id === target.chapter_id));
            activeRef.current = target.id;
            setActiveSceneId(target.id);
            setOpenTabs((prev) => (prev.includes(target.id) ? prev : [...prev, target.id]));
            return;
          }
        }

        if (c.length) {
          const currentChapter = preferredChapterId || activeChapterRef.current;
          const wanted = currentChapter && c.some((x) => x.id === currentChapter) ? currentChapter : c[0].id;
          setActiveChapter(wanted);
          activeChapterRef.current = wanted;
          const s = allProjectScenes.filter((x) => x.chapter_id === wanted);
          setScenes(s);
          if ((!activeRef.current || !s.some((x) => x.id === activeRef.current)) && s.length) {
            activeRef.current = s[0].id;
            setActiveSceneId(s[0].id);
            setOpenTabs((prev) => (prev.includes(s[0].id) ? prev : [...prev, s[0].id]));
          } else if (!s.length) {
            activeRef.current = '';
            setActiveSceneId('');
            setSceneMeta(null);
          }
        } else {
          setScenes([]);
          setActiveChapter('');
          activeChapterRef.current = '';
          activeRef.current = '';
          setActiveSceneId('');
          setSceneMeta(null);
        }
      } catch (e) {
        setError(formatIpcError(e, 'Could not load the writing workspace.'));
      }
    },
    [project.id],
  );

  useEffect(() => {
    loadWorkspace(null, initialSceneId);
  }, [loadWorkspace, initialSceneId]);

  useEffect(() => {
    if (!activeChapter) return;
    window.mythweave.writing
      .scenes({ projectId: project.id, chapterId: activeChapter })
      .then(setScenes)
      .catch((e) => setError(formatIpcError(e, 'Could not load scenes.')));
  }, [project.id, activeChapter]);

  const filteredEntities = useMemo(
    () => entities.filter((e) => `${e.name} ${e.summary}`.toLowerCase().includes(loreSearch.toLowerCase())),
    [entities, loreSearch],
  );

  const refreshDependencies = useCallback(
    async (id) => {
      if (!id) return;
      try {
        setDependencies(await window.mythweave.writing.dependencies({ projectId: project.id, sceneId: id }));
      } catch (e) {
        setError(formatIpcError(e, 'Could not load dependencies.'));
      }
    },
    [project.id],
  );

  const stageLatest = useCallback(() => {
    if (recoveryRunning.current) return recoveryRunning.current;
    recoveryRunning.current = (async () => {
      try {
        while (recoveryPending.current) {
          const payload = recoveryPending.current;
          recoveryPending.current = null;
          await window.mythweave.writing.stageRecovery(payload);
          setSavingState('recovery');
        }
      } finally {
        recoveryRunning.current = null;
      }
    })();
    return recoveryRunning.current;
  }, []);

  const performSave = useCallback(
    async (manual = false, overrides = {}) => {
      const id = activeRef.current;
      const e = editorRef.current;
      if (!id || !e) return null;
      clearTimeout(saveTimer.current);
      clearTimeout(recoveryDebounceRef.current);

      const contentJson = JSON.stringify(e.getJSON());
      const nextStatus = overrides.status ?? sceneStatusRef.current;
      const nextRevision = overrides.revisionNote ?? revisionNoteRef.current;
      const chapterId = activeChapterRef.current;
      const meta = sceneMetaRef.current;
      const savedSnap = savedMetaSnapshotRef.current;

      try {
        if (recoveryPending.current || recoveryRunning.current) await stageLatest();
        setSavingState('saving');

        if (
          meta &&
          meta.title?.trim() &&
          (meta.title.trim() !== savedSnap.title || (meta.summary || '') !== savedSnap.summary)
        ) {
          await window.mythweave.writing.updateScene({
            projectId: project.id,
            sceneId: id,
            title: meta.title.trim(),
            summary: meta.summary || '',
            status: nextStatus,
          });
          savedMetaSnapshotRef.current = { title: meta.title.trim(), summary: meta.summary || '' };
        }

        const saved = await window.mythweave.writing.saveScene({
          projectId: project.id,
          sceneId: id,
          contentJson,
          revisionNote: nextRevision,
          status: nextStatus,
          manual,
        });
        dirtyRef.current = false;
        setSceneMeta(saved);
        savedMetaSnapshotRef.current = { title: saved.title, summary: saved.summary || '' };
        setWordCount(saved.word_count);
        setCharCount(saved.character_count);
        setRecovery(null);
        setSavingState('saved');
        showNotice(manual ? 'Manuscript saved.' : 'All changes saved.');
        const [updatedGoal, updatedChapters, updatedAllScenes] = await Promise.all([
          window.mythweave.writing.goal({ projectId: project.id }),
          window.mythweave.writing.chapters({ projectId: project.id }),
          window.mythweave.writing.scenes({ projectId: project.id }),
        ]);
        setGoal(updatedGoal);
        setChapters(updatedChapters);
        setAllScenes(updatedAllScenes);
        if (chapterId) setScenes(updatedAllScenes.filter((x) => x.chapter_id === chapterId));
        return saved;
      } catch (err) {
        setSavingState('error');
        setError(`Autosave did not finish: ${formatIpcError(err)}. Your recovery copy is kept when available.`);
        return null;
      }
    },
    [project.id, stageLatest, showNotice],
  );

  const saveCurrent = useCallback(
    (manual = false, overrides = {}) => {
      const next = saveQueueRef.current.then(() => performSave(manual, overrides));
      saveQueueRef.current = next.catch(() => null);
      return next;
    },
    [performSave],
  );

  updateHandler.current = (e) => {
    if (paused.current) return;
    const id = activeRef.current;
    if (!id) return;
    const text = e.getText();
    setWordCount(words(text));
    setCharCount(text.length);
    dirtyRef.current = true;
    setSavingState('staging');

    clearTimeout(recoveryDebounceRef.current);
    recoveryDebounceRef.current = window.setTimeout(() => {
      if (!editorRef.current || activeRef.current !== id) return;
      recoveryPending.current = {
        projectId: project.id,
        sceneId: id,
        contentJson: JSON.stringify(editorRef.current.getJSON()),
      };
      stageLatest().catch((err) => {
        setSavingState('error');
        setError(`Could not stage recovery text: ${formatIpcError(err)}`);
      });
    }, 250);

    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => saveCurrent(false), 950);
  };

  const activateScene = useCallback(
    async (id) => {
      if (!id || id === activeRef.current) return;
      if (dirtyRef.current) await saveCurrent(false);
      try {
        const target = await window.mythweave.writing.getScene({ projectId: project.id, sceneId: id });
        if (!target) return;
        if (target.chapter_id !== activeChapterRef.current) {
          const rows = await window.mythweave.writing.scenes({ projectId: project.id, chapterId: target.chapter_id });
          setScenes(rows);
          setActiveChapter(target.chapter_id);
          activeChapterRef.current = target.chapter_id;
        }
        setOpenTabs((t) => (t.includes(id) ? t : [...t, id]));
        activeRef.current = id;
        setActiveSceneId(id);
      } catch (err) {
        setError(formatIpcError(err, 'Could not open scene.'));
      }
    },
    [saveCurrent, project.id],
  );

  useEffect(() => {
    if (!activeSceneId || !editor) return;
    const token = ++loadToken.current;
    dirtyRef.current = false;
    setRecovery(null);
    setSavingState('loading');
    window.mythweave.writing
      .getScene({ projectId: project.id, sceneId: activeSceneId })
      .then((scene) => {
        if (token !== loadToken.current || !scene) return;
        paused.current = true;
        editor.commands.setContent(JSON.parse(scene.has_recovery ? scene.recovery_content : scene.content_json), {
          emitUpdate: false,
        });
        paused.current = false;
        setSceneMeta(scene);
        savedMetaSnapshotRef.current = { title: scene.title, summary: scene.summary || '' };
        setWordCount(scene.word_count);
        setCharCount(scene.character_count);
        setRevisionNote(scene.revision_note);
        setSceneStatus(scene.status);
        if (scene.has_recovery) setRecovery({ contentJson: scene.recovery_content, capturedAt: scene.recovery_at });
        setSavingState('saved');
        refreshDependencies(activeSceneId);
      })
      .catch((e) => {
        paused.current = false;
        setError(formatIpcError(e, 'Could not load scene.'));
        setSavingState('error');
      });
  }, [activeSceneId, project.id, editor, refreshDependencies]);

  useEffect(() => {
    if (!selectedEntity) {
      setBacklinks([]);
      return;
    }
    window.mythweave.writing
      .backlinks({ projectId: project.id, entityId: selectedEntity.id })
      .then(setBacklinks)
      .catch(() => setBacklinks([]));
  }, [project.id, selectedEntity?.id]);

  useEffect(() => {
    const flush = () => {
      const id = activeRef.current;
      const e = editorRef.current;
      if (id && e && dirtyRef.current) {
        window.mythweave.writing.flushRecoverySync({
          projectId: project.id,
          sceneId: id,
          contentJson: JSON.stringify(e.getJSON()),
        });
      }
    };
    window.addEventListener('beforeunload', flush);
    const visibility = () => {
      if (document.visibilityState === 'hidden' && dirtyRef.current) flush();
    };
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', visibility);
      clearTimeout(saveTimer.current);
      clearTimeout(recoveryDebounceRef.current);
    };
  }, [project.id]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (activeRef.current) {
          e.preventDefault();
          saveCurrent(true);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        if (activeRef.current) {
          e.preventDefault();
          setReplaceOpen(true);
        }
      } else if (e.key === 'Escape') {
        if (exportMenu) setExportMenu(false);
        else if (replaceOpen) setReplaceOpen(false);
        else if (focusMode) setFocusMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saveCurrent, exportMenu, replaceOpen, focusMode]);

  useEffect(() => {
    if (!exportMenu) return undefined;
    const onPointerDown = (e) => {
      if (exportWrapRef.current && !exportWrapRef.current.contains(e.target)) {
        setExportMenu(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [exportMenu]);

  const pickChapter = async (id) => {
    if (id === activeChapter) return;
    if (dirtyRef.current) await saveCurrent(false);
    setActiveChapter(id);
    activeChapterRef.current = id;
    activeRef.current = '';
    setActiveSceneId('');
    setSceneMeta(null);
    setSelectedEntity(null);
  };

  const createChapter = async (e) => {
    e.preventDefault();
    try {
      if (dirtyRef.current) await saveCurrent(false);
      const c = await window.mythweave.writing.createChapter({
        projectId: project.id,
        title: chapterTitle.trim() || `Chapter ${chapters.length + 1}`,
      });
      setChapterTitle('');
      activeRef.current = '';
      setActiveSceneId('');
      setSceneMeta(null);
      await loadWorkspace(c.id);
    } catch (err) {
      setError(formatIpcError(err, 'Could not create chapter.'));
    }
  };

  const handleChapterDialogSubmit = async (title) => {
    const dialog = chapterDialog;
    setChapterDialog(null);
    try {
      if (dialog.mode === 'create') {
        if (dirtyRef.current) await saveCurrent(false);
        const c = await window.mythweave.writing.createChapter({ projectId: project.id, title });
        activeRef.current = '';
        setActiveSceneId('');
        setSceneMeta(null);
        await loadWorkspace(c.id);
      } else if (dialog.mode === 'rename' && dialog.chapter) {
        await window.mythweave.writing.updateChapter({
          projectId: project.id,
          id: dialog.chapter.id,
          title,
          summary: dialog.chapter.summary || '',
          status: dialog.chapter.status || 'planned',
        });
        await loadWorkspace(activeChapterRef.current);
      }
    } catch (err) {
      setError(formatIpcError(err, 'Could not save chapter.'));
    }
  };

  const createScene = async (e) => {
    e.preventDefault();
    if (!activeChapter) {
      setError('Create or choose a chapter first.');
      return;
    }
    try {
      if (dirtyRef.current) await saveCurrent(false);
      const s = await window.mythweave.writing.createScene({
        projectId: project.id,
        chapterId: activeChapter,
        title: sceneTitle.trim() || `Scene ${scenes.length + 1}`,
      });
      setSceneTitle('');
      await loadWorkspace(activeChapter);
      await activateScene(s.id);
    } catch (err) {
      setError(formatIpcError(err, 'Could not create scene.'));
    }
  };

  const recoverDraft = async () => {
    if (!recovery || !editor) return;
    try {
      paused.current = true;
      editor.commands.setContent(JSON.parse(recovery.contentJson), { emitUpdate: false });
      paused.current = false;
      setRecovery(null);
      dirtyRef.current = true;
      setSavingState('staging');
      recoveryPending.current = { projectId: project.id, sceneId: activeRef.current, contentJson: recovery.contentJson };
      await stageLatest();
      await saveCurrent(true);
    } catch (e) {
      paused.current = false;
      setError(formatIpcError(e, 'Could not recover draft.'));
    }
  };

  const discardDraft = async () => {
    try {
      await window.mythweave.writing.discardRecovery({ projectId: project.id, sceneId: activeSceneId });
      if (sceneMeta?.content_json && editor) {
        paused.current = true;
        editor.commands.setContent(JSON.parse(sceneMeta.content_json), { emitUpdate: false });
        paused.current = false;
        setWordCount(sceneMeta.word_count);
        setCharCount(sceneMeta.character_count);
        dirtyRef.current = false;
      }
      setRecovery(null);
      setSavingState('saved');
    } catch (e) {
      paused.current = false;
      setError(formatIpcError(e, 'Could not discard recovery copy.'));
    }
  };

  const insertEntity = (entity) => {
    if (!editor) return;
    editor.chain().focus().insertContent({ type: 'entityReference', attrs: { refId: entity.id, label: entity.name } }).run();
    setSelectedEntity(entity);
  };

  const insertScene = (scene) => {
    if (!editor || !scene || scene.id === activeSceneId) return;
    editor.chain().focus().insertContent({ type: 'sceneReference', attrs: { refId: scene.id, label: scene.title } }).run();
    setSceneRefTarget('');
  };

  const createSnapshot = async () => {
    try {
      await saveCurrent(true);
      setSnapshots(await window.mythweave.writing.snapshots({ projectId: project.id, sceneId: activeSceneId }));
      setHistoryOpen(true);
    } catch (e) {
      setError(formatIpcError(e, 'Could not load draft history.'));
    }
  };

  const handleConfirm = async () => {
    const action = confirmState;
    setConfirmState(null);
    if (!action) return;
    try {
      if (action.kind === 'snapshot') {
        const scene = await window.mythweave.writing.restoreSnapshot({
          projectId: project.id,
          sceneId: activeSceneId,
          snapshotId: action.id,
        });
        paused.current = true;
        editor.commands.setContent(JSON.parse(scene.content_json), { emitUpdate: false });
        paused.current = false;
        setSceneMeta(scene);
        savedMetaSnapshotRef.current = { title: scene.title, summary: scene.summary || '' };
        setWordCount(scene.word_count);
        setCharCount(scene.character_count);
        setHistoryOpen(false);
        setSavingState('saved');
        showNotice('Snapshot restored.');
      } else if (action.kind === 'archiveChapter') {
        await window.mythweave.writing.archiveChapter({ projectId: project.id, id: action.id });
        const chapterSceneIds = new Set(allScenes.filter((s) => s.chapter_id === action.id).map((s) => s.id));
        setOpenTabs((tabs) => tabs.filter((id) => !chapterSceneIds.has(id)));
        if (activeChapterRef.current === action.id) {
          activeChapterRef.current = '';
          activeRef.current = '';
          setActiveSceneId('');
          setSceneMeta(null);
        }
        await loadWorkspace();
        showNotice('Chapter archived.');
      } else if (action.kind === 'archiveScene') {
        await window.mythweave.writing.archiveScene({ projectId: project.id, sceneId: action.id });
        setOpenTabs((tabs) => tabs.filter((id) => id !== action.id));
        if (activeRef.current === action.id) {
          activeRef.current = '';
          setActiveSceneId('');
          setSceneMeta(null);
        }
        await loadWorkspace(activeChapterRef.current);
        showNotice('Scene archived.');
      }
    } catch (e) {
      setError(formatIpcError(e, 'Action could not be completed.'));
    }
  };

  const saveDependency = async (e) => {
    e.preventDefault();
    try {
      await window.mythweave.writing.saveDependency({
        projectId: project.id,
        sceneId: activeSceneId,
        targetSceneId: dependencyTarget,
        type: dependencyType,
        description: dependencyNote,
      });
      setDependencyTarget('');
      setDependencyNote('');
      refreshDependencies(activeSceneId);
    } catch (err) {
      setError(formatIpcError(err, 'Could not save scene dependency.'));
    }
  };

  const deleteDependency = async (id) => {
    try {
      await window.mythweave.writing.deleteDependency({ projectId: project.id, id });
      refreshDependencies(activeSceneId);
    } catch (err) {
      setError(formatIpcError(err, 'Could not remove scene dependency.'));
    }
  };

  const saveGoal = async (e) => {
    e.preventDefault();
    try {
      setGoal(await window.mythweave.writing.setGoal({ projectId: project.id, dailyWordGoal: Number(goalInput) }));
      setGoalEditing(false);
    } catch (err) {
      setError(formatIpcError(err, 'Could not save writing goal.'));
    }
  };

  const exportManuscript = async (format) => {
    try {
      if (dirtyRef.current) await saveCurrent(false);
      const result = await window.mythweave.writing.export({
        projectId: project.id,
        chapterId: exportChapter || null,
        format,
      });
      if (!result.canceled) showNotice(`Exported ${result.fileName}`);
      setExportMenu(false);
    } catch (e) {
      setError(formatIpcError(e, 'Could not export manuscript.'));
    }
  };

  const runReplace = (all = false) => {
    if (!editor || !findText) return;
    const matches = collectMatches(editor.state.doc, findText, matchCase);
    const items = all ? matches : matches.slice(0, 1);
    const tr = editor.state.tr;
    for (const m of items.reverse()) {
      if (replaceText) tr.replaceWith(m.from, m.to, editor.schema.text(replaceText, m.node.marks));
      else tr.delete(m.from, m.to);
    }
    if (items.length) {
      editor.view.dispatch(tr);
      showNotice(`Replaced ${items.length} ${items.length === 1 ? 'match' : 'matches'}.`);
    } else {
      showNotice('No matches found.');
    }
  };

  const saveStateIcon =
    savingState === 'saved' ? <CheckCircle2 size={13} /> : savingState === 'error' ? <AlertCircle size={13} /> : <Clock3 size={13} />;
  const activeScene = scenes.find((s) => s.id === activeSceneId) || allScenes.find((s) => s.id === activeSceneId);
  const selectedEntityFull = selectedEntity && entities.find((e) => e.id === selectedEntity.id);
  const archivedRefs = sceneMeta?.references?.filter((r) => r.archived) || [];

  return (
    <div className={`writing-page ${focusMode ? 'focus-mode' : ''}`}>
      {!focusMode && (
        <aside className="writing-outline" aria-label="Manuscript outline">
          <div className="writing-brand">
            <BookOpen size={16} />
            <span>MANUSCRIPT</span>
            <button type="button" title="Focus mode" aria-label="Enter focus mode" onClick={() => setFocusMode(true)}>
              <PanelLeftClose size={14} />
            </button>
          </div>
          <div className="outline-project">{project.title}</div>
          <div className="outline-section-heading">
            <span>CHAPTERS</span>
            <button
              type="button"
              title="Add chapter"
              aria-label="Add chapter"
              onClick={() => setChapterDialog({ mode: 'create', initialValue: `Chapter ${chapters.length + 1}` })}
            >
              <Plus size={14} />
            </button>
          </div>
          <div className="outline-list">
            {chapters.map((c, i) => (
              <div className="chapter-block" key={c.id}>
                <div className="chapter-row-wrap">
                  <button
                    type="button"
                    className={`chapter-row ${activeChapter === c.id ? 'current' : ''}`}
                    onClick={() => pickChapter(c.id)}
                  >
                    <span className="chapter-index tabular">{String(i + 1).padStart(2, '0')}</span>
                    <span>{c.title}</span>
                    <small className="tabular">{c.word_count}</small>
                  </button>
                  <div className="outline-row-actions">
                    <button
                      type="button"
                      className="outline-icon-btn"
                      title="Rename chapter"
                      aria-label={`Rename ${c.title}`}
                      onClick={() => setChapterDialog({ mode: 'rename', chapter: c, initialValue: c.title })}
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      className="outline-icon-btn danger"
                      title="Archive chapter"
                      aria-label={`Archive ${c.title}`}
                      onClick={() => setConfirmState({ kind: 'archiveChapter', id: c.id, title: c.title })}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                {activeChapter === c.id && (
                  <div className="scene-outline">
                    {scenes.map((s, j) => (
                      <div className="scene-row-wrap" key={s.id}>
                        <button
                          type="button"
                          className={`scene-row ${activeSceneId === s.id ? 'current' : ''}`}
                          onClick={() => activateScene(s.id)}
                        >
                          <span className="scene-mark tabular">{j + 1}</span>
                          <span>{s.title}</span>
                          {s.has_recovery === 1 && <i title="Recovery draft available" />}
                        </button>
                        <div className="outline-row-actions">
                          <button
                            type="button"
                            className="outline-icon-btn danger"
                            title="Archive scene"
                            aria-label={`Archive ${s.title}`}
                            onClick={() => setConfirmState({ kind: 'archiveScene', id: s.id, title: s.title })}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>
                    ))}
                    <form className="add-scene-form" onSubmit={createScene}>
                      <input value={sceneTitle} onChange={(e) => setSceneTitle(e.target.value)} placeholder="New scene title" />
                      <button type="submit" aria-label="Add scene">
                        <Plus size={13} />
                      </button>
                    </form>
                  </div>
                )}
              </div>
            ))}
          </div>
          <form className="add-chapter-form" onSubmit={createChapter}>
            <input value={chapterTitle} onChange={(e) => setChapterTitle(e.target.value)} placeholder="New chapter title" />
            <button type="submit" aria-label="Add chapter">
              <Plus size={14} />
            </button>
          </form>
          <div className="outline-footer">
            <Target size={14} />
            <span>Daily goal</span>
            {goalEditing ? (
              <form onSubmit={saveGoal}>
                <input
                  type="number"
                  min="0"
                  max="100000"
                  value={goalInput}
                  onChange={(e) => setGoalInput(e.target.value)}
                  aria-label="Daily word goal"
                />
                <button type="submit">Set</button>
              </form>
            ) : (
              <button type="button" className="tabular" onClick={() => setGoalEditing(true)}>
                {goal.words_written || 0} / {goal.daily_word_goal || 0}
              </button>
            )}
          </div>
        </aside>
      )}

      <main className="writing-main">
        <header className="writing-topbar">
          <div className="writing-crumb">
            <button
              type="button"
              onClick={() => setFocusMode(!focusMode)}
              title={focusMode ? 'Exit focus mode (Esc)' : 'Enter focus mode'}
              aria-label={focusMode ? 'Exit focus mode' : 'Enter focus mode'}
            >
              {focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
            <span>{activeChapter ? chapters.find((c) => c.id === activeChapter)?.title : 'No chapter selected'}</span>
            <ChevronRight size={13} />
            <b>{activeScene?.title || 'Choose a scene'}</b>
          </div>
          <div className="writing-top-actions">
            <span className={`save-state ${savingState}`} aria-live="polite">
              {saveStateIcon}
              {savingState === 'saved'
                ? 'Saved locally'
                : savingState === 'staging'
                  ? 'Securing recovery copy…'
                  : savingState === 'recovery'
                    ? 'Recovery copy secured'
                    : savingState === 'saving'
                      ? 'Saving…'
                      : savingState === 'loading'
                        ? 'Loading…'
                        : 'Save needs attention'}
            </span>
            <button type="button" className="subtle-button" onClick={() => saveCurrent(true)} disabled={!activeSceneId}>
              <Save size={14} /> Save
            </button>
            <div className="export-wrap" ref={exportWrapRef}>
              <button
                type="button"
                className="subtle-button"
                aria-expanded={exportMenu}
                onClick={() => setExportMenu((v) => !v)}
              >
                <Download size={14} /> Export <ChevronDown size={12} />
              </button>
              {exportMenu && (
                <div className="export-menu">
                  <label>
                    Export scope
                    <select value={exportChapter} onChange={(e) => setExportChapter(e.target.value)}>
                      <option value="">Entire manuscript</option>
                      {chapters.map((c) => (
                        <option value={c.id} key={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  {[
                    ['md', 'Markdown (.md)'],
                    ['txt', 'Plain text (.txt)'],
                    ['html', 'HTML (.html)'],
                  ].map(([f, l]) => (
                    <button type="button" key={f} onClick={() => exportManuscript(f)}>
                      {l}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </header>

        {openTabs.length > 1 && (
          <div className="editor-tabs" role="tablist" aria-label="Open scenes">
            {openTabs.map((id) => {
              const s = allScenes.find((x) => x.id === id);
              if (!s) return null;
              return (
                <div key={id} className={`editor-tab ${id === activeSceneId ? 'active' : ''}`}>
                  <button type="button" className="editor-tab-btn" onClick={() => activateScene(id)}>
                    {s.title}
                  </button>
                  <button
                    type="button"
                    className="editor-tab-close"
                    aria-label={`Close ${s.title} tab`}
                    onClick={() => {
                      const remaining = openTabs.filter((x) => x !== id);
                      setOpenTabs(remaining);
                      if (id === activeSceneId) {
                        const next = remaining[0];
                        if (next) activateScene(next);
                        else {
                          activeRef.current = '';
                          setActiveSceneId('');
                          setSceneMeta(null);
                        }
                      }
                    }}
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {recovery && (
          <div className="recovery-banner" role="alert">
            <AlertCircle size={15} />
            <div>
              <b>Unfinished recovery draft found</b>
              <span>Captured {formatLocalDateTime(recovery.capturedAt)}. Restore it or discard it.</span>
            </div>
            <button type="button" className="subtle-button" onClick={recoverDraft}>
              Restore draft
            </button>
            <button type="button" className="quiet-button" onClick={discardDraft}>
              Discard
            </button>
          </div>
        )}

        {archivedRefs.length > 0 && (
          <div className="recovery-banner" role="status">
            <AlertCircle size={15} />
            <div>
              <b>Archived lore referenced</b>
              <span>
                This scene links to archived entries ({archivedRefs.map((r) => r.name).join(', ')}). Remove the inline chip or restore them
                from Archive.
              </span>
            </div>
          </div>
        )}

        {activeSceneId ? (
          <>
            <div className="editor-toolbar">
              <div className="toolbar-group">
                <button
                  type="button"
                  title="Heading 1"
                  aria-label="Heading 1"
                  onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
                  className={editor?.isActive('heading', { level: 1 }) ? 'active' : ''}
                >
                  <Heading1 size={16} />
                </button>
                <button
                  type="button"
                  title="Heading 2"
                  aria-label="Heading 2"
                  onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
                  className={editor?.isActive('heading', { level: 2 }) ? 'active' : ''}
                >
                  <Heading2 size={16} />
                </button>
                <span className="toolbar-divider" />
                <button
                  type="button"
                  title="Bold"
                  aria-label="Bold"
                  onClick={() => editor?.chain().focus().toggleBold().run()}
                  className={editor?.isActive('bold') ? 'active' : ''}
                >
                  <Bold size={15} />
                </button>
                <button
                  type="button"
                  title="Italic"
                  aria-label="Italic"
                  onClick={() => editor?.chain().focus().toggleItalic().run()}
                  className={editor?.isActive('italic') ? 'active' : ''}
                >
                  <Italic size={15} />
                </button>
                <button
                  type="button"
                  title="Strikethrough"
                  aria-label="Strikethrough"
                  onClick={() => editor?.chain().focus().toggleStrike().run()}
                  className={editor?.isActive('strike') ? 'active' : ''}
                >
                  <Strikethrough size={15} />
                </button>
                <span className="toolbar-divider" />
                <button
                  type="button"
                  title="Bulleted list"
                  aria-label="Bulleted list"
                  onClick={() => editor?.chain().focus().toggleBulletList().run()}
                  className={editor?.isActive('bulletList') ? 'active' : ''}
                >
                  <List size={15} />
                </button>
                <button
                  type="button"
                  title="Numbered list"
                  aria-label="Numbered list"
                  onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                  className={editor?.isActive('orderedList') ? 'active' : ''}
                >
                  <ListOrdered size={15} />
                </button>
                <button
                  type="button"
                  title="Block quote"
                  aria-label="Block quote"
                  onClick={() => editor?.chain().focus().toggleBlockquote().run()}
                  className={editor?.isActive('blockquote') ? 'active' : ''}
                >
                  <Quote size={15} />
                </button>
                <button
                  type="button"
                  title="Scene break"
                  aria-label="Scene break"
                  onClick={() => editor?.chain().focus().setHorizontalRule().run()}
                >
                  <Minus size={15} />
                </button>
                <span className="toolbar-divider" />
                <button type="button" title="Undo" aria-label="Undo" onClick={() => editor?.chain().focus().undo().run()}>
                  <Undo2 size={15} />
                </button>
                <button type="button" title="Redo" aria-label="Redo" onClick={() => editor?.chain().focus().redo().run()}>
                  <Redo2 size={15} />
                </button>
              </div>
              <div className="toolbar-group">
                <button
                  type="button"
                  title="Search and replace (Ctrl+F)"
                  aria-label="Search and replace"
                  className={replaceOpen ? 'active' : ''}
                  onClick={() => setReplaceOpen((v) => !v)}
                >
                  <Search size={14} />
                </button>
                <button type="button" title="Draft history" aria-label="Draft history" onClick={createSnapshot}>
                  <History size={14} />
                </button>
                <button
                  type="button"
                  title="Toggle lore panel"
                  aria-label="Toggle lore panel"
                  className={rightOpen ? 'active' : ''}
                  onClick={() => setRightOpen((v) => !v)}
                >
                  <PanelRight size={15} />
                </button>
              </div>
            </div>

            {replaceOpen && (
              <div className="replace-bar">
                <input ref={findInputRef} value={findText} onChange={(e) => setFindText(e.target.value)} placeholder="Find text" />
                <input value={replaceText} onChange={(e) => setReplaceText(e.target.value)} placeholder="Replace with" />
                <label className="checkbox-inline">
                  <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
                  Match case
                </label>
                {findText && (
                  <span className="replace-match-count">
                    {matchCount} {matchCount === 1 ? 'match' : 'matches'}
                  </span>
                )}
                <button type="button" className="subtle-button" onClick={() => runReplace(false)} disabled={!matchCount}>
                  Replace next
                </button>
                <button type="button" className="subtle-button" onClick={() => runReplace(true)} disabled={!matchCount}>
                  Replace all
                </button>
                <button type="button" className="quiet-button" aria-label="Close find and replace" onClick={() => setReplaceOpen(false)}>
                  <X size={14} />
                </button>
              </div>
            )}

            <div className={`writing-workbench ${rightOpen && !focusMode ? 'with-inspector' : ''}`}>
              <div className="editor-scroll">
                <div className="scene-heading">
                  <input
                    aria-label="Scene title"
                    value={sceneMeta?.title || ''}
                    onChange={(e) => setSceneMeta((m) => ({ ...m, title: e.target.value }))}
                    onBlur={async (e) => {
                      const trimmed = e.target.value.trim();
                      if (!trimmed) {
                        setError('Scene title cannot be empty.');
                        return;
                      }
                      if (trimmed === savedMetaSnapshotRef.current.title) return;
                      try {
                        const updated = await window.mythweave.writing.updateScene({
                          projectId: project.id,
                          sceneId: activeSceneId,
                          title: trimmed,
                          summary: sceneMeta?.summary || '',
                          status: sceneStatusRef.current,
                        });
                        setSceneMeta(updated);
                        savedMetaSnapshotRef.current = { title: updated.title, summary: updated.summary || '' };
                        setScenes((rows) => rows.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)));
                        setAllScenes((rows) => rows.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)));
                      } catch (err) {
                        setError(formatIpcError(err, 'Could not update scene title.'));
                      }
                    }}
                  />
                  <textarea
                    aria-label="Scene summary"
                    value={sceneMeta?.summary || ''}
                    onChange={(e) => setSceneMeta((m) => ({ ...m, summary: e.target.value }))}
                    onBlur={async () => {
                      if (!sceneMeta?.title?.trim()) return;
                      if ((sceneMeta.summary || '') === savedMetaSnapshotRef.current.summary) return;
                      try {
                        const updated = await window.mythweave.writing.updateScene({
                          projectId: project.id,
                          sceneId: activeSceneId,
                          title: sceneMeta.title.trim(),
                          summary: sceneMeta.summary || '',
                          status: sceneStatusRef.current,
                        });
                        setSceneMeta(updated);
                        savedMetaSnapshotRef.current = { title: updated.title, summary: updated.summary || '' };
                      } catch (err) {
                        setError(formatIpcError(err, 'Could not update scene summary.'));
                      }
                    }}
                    placeholder="Scene summary"
                    rows={1}
                  />
                  <div className="scene-meta-row tabular">
                    <select
                      aria-label="Scene status"
                      value={sceneStatus}
                      onChange={(e) => {
                        const next = e.target.value;
                        setSceneStatus(next);
                        sceneStatusRef.current = next;
                        dirtyRef.current = true;
                        setSavingState('saving');
                        saveCurrent(false, { status: next });
                      }}
                    >
                      {statuses.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <span>{wordCount.toLocaleString()} words</span>
                    <span>{charCount.toLocaleString()} characters</span>
                    <button type="button" onClick={() => setRightOpen(true)}>
                      <Clock3 size={12} /> {dependencies.length} dependencies
                    </button>
                  </div>
                </div>

                <EditorContent editor={editor} />

                <label className="revision-note">
                  Revision note
                  <input
                    value={revisionNote}
                    onChange={(e) => {
                      setRevisionNote(e.target.value);
                      revisionNoteRef.current = e.target.value;
                      dirtyRef.current = true;
                    }}
                    onBlur={() => {
                      if (dirtyRef.current) saveCurrent(false);
                    }}
                    placeholder="What are you revising in this pass?"
                  />
                </label>
              </div>

              {rightOpen && !focusMode && (
                <aside className="lore-inspector" aria-label="Story context inspector">
                  <div className="inspector-tabs">
                    <b>Story context</b>
                    <span>LOCAL</span>
                  </div>
                  <label className="module-search">
                    <Search size={13} />
                    <input
                      value={loreSearch}
                      onChange={(e) => setLoreSearch(e.target.value)}
                      placeholder="Find characters, places, lore"
                    />
                  </label>
                  {selectedEntityFull ? (
                    <div className="selected-lore">
                      <button type="button" className="lore-back" onClick={() => setSelectedEntity(null)}>
                        ‹ All lore
                      </button>
                      <span className="detail-kind">{selectedEntityFull.type.replace('_', ' ')}</span>
                      <h2>{selectedEntityFull.name}</h2>
                      <p>{selectedEntityFull.summary}</p>
                      {Object.entries(selectedEntityFull.details || {})
                        .filter(([, v]) => v)
                        .slice(0, 8)
                        .map(([k, v]) => (
                          <div className="lore-fact" key={k}>
                            <b>{k}</b>
                            <p>{Array.isArray(v) ? v.join(', ') : String(v)}</p>
                          </div>
                        ))}
                      <button type="button" className="subtle-button insert-ref" onClick={() => insertEntity(selectedEntityFull)}>
                        <Link2 size={13} /> Insert structured reference
                      </button>
                      <div className="backlinks">
                        <b>Referenced by {backlinks.length} scenes</b>
                        {backlinks.map((b) => (
                          <button type="button" key={b.scene_id} onClick={() => activateScene(b.scene_id)}>
                            <FileText size={12} />
                            {b.chapter_title} · {b.scene_title}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="lore-list">
                        {filteredEntities.slice(0, 100).map((ent) => (
                          <div key={ent.id} className="lore-row">
                            <button type="button" className="lore-row-main" onClick={() => setSelectedEntity(ent)}>
                              <span className="lore-type-mark">{ent.type.slice(0, 1).toUpperCase()}</span>
                              <span>
                                <b>{ent.name}</b>
                                <small>{ent.type.replace('_', ' ')}</small>
                              </span>
                            </button>
                            <button
                              type="button"
                              className="lore-insert-btn"
                              title={`Insert reference to ${ent.name}`}
                              aria-label={`Insert reference to ${ent.name}`}
                              onClick={() => insertEntity(ent)}
                            >
                              <Plus size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                      {!filteredEntities.length && (
                        <div className="lore-empty">World Bible entries you create will appear here for reference while drafting.</div>
                      )}
                    </>
                  )}

                  <div className="scene-ref-panel">
                    <h3>Insert scene link</h3>
                    <div className="nar-form-grid">
                      <select
                        aria-label="Target scene for reference"
                        value={sceneRefTarget}
                        onChange={(e) => setSceneRefTarget(e.target.value)}
                      >
                        <option value="">Choose scene…</option>
                        {allScenes
                          .filter((s) => s.id !== activeSceneId)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.title}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        className="subtle-button"
                        disabled={!sceneRefTarget}
                        onClick={() => insertScene(allScenes.find((s) => s.id === sceneRefTarget))}
                      >
                        <Plus size={12} /> Insert link
                      </button>
                    </div>
                    {sceneMeta?.linkedScenes?.length > 0 && (
                      <div className="scene-ref-list" style={{ marginTop: 8 }}>
                        {sceneMeta.linkedScenes.map((ls) => (
                          <div key={ls.target_scene_id} className="scene-ref-row">
                            <span>§ {ls.title}</span>
                            <small>×{ls.occurrences}</small>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="dependency-panel">
                    <h3>Scene dependencies</h3>
                    {dependencies.map((d) => (
                      <div key={d.id} className="dependency-item">
                        <CornerDownRight size={12} />
                        <span>
                          {d.type}: {d.scene_id === activeSceneId ? d.target_title : d.scene_title}
                        </span>
                        <button
                          type="button"
                          className="outline-icon-btn danger"
                          title="Remove dependency"
                          aria-label="Remove dependency"
                          onClick={() => deleteDependency(d.id)}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    ))}
                    <form onSubmit={saveDependency}>
                      <select value={dependencyTarget} onChange={(e) => setDependencyTarget(e.target.value)} aria-label="Linked scene">
                        <option value="">Linked scene…</option>
                        {allScenes
                          .filter((s) => s.id !== activeSceneId)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.title}
                            </option>
                          ))}
                      </select>
                      <select value={dependencyType} onChange={(e) => setDependencyType(e.target.value)} aria-label="Dependency type">
                        <option value="prerequisite">Prerequisite</option>
                        <option value="consequence">Consequence</option>
                        <option value="parallel">Parallel</option>
                      </select>
                      <input
                        value={dependencyNote}
                        onChange={(e) => setDependencyNote(e.target.value)}
                        placeholder="Why is it linked?"
                      />
                      <button type="submit" className="subtle-button" disabled={!dependencyTarget}>
                        <Plus size={12} /> Link
                      </button>
                    </form>
                  </div>
                </aside>
              )}
            </div>
          </>
        ) : (
          <div className="writing-empty">
            <h2>{chapters.length ? 'Choose or add a scene to begin' : 'Start with a chapter'}</h2>
            <p>Draft directly in Mythweave. Each change is staged for recovery before autosave updates the manuscript.</p>
            {!chapters.length && (
              <button
                type="button"
                className="primary-button"
                onClick={() =>
                  window.mythweave.writing
                    .createChapter({ projectId: project.id, title: 'Chapter One' })
                    .then((c) => loadWorkspace(c.id))
                    .catch((e) => setError(formatIpcError(e, 'Could not create chapter.')))
                }
              >
                <Plus size={14} /> Create first chapter
              </button>
            )}
          </div>
        )}

        <footer className="writing-statusbar tabular">
          <span className={`save-state ${savingState}`}>
            {saveStateIcon}
            {savingState === 'saved'
              ? 'All changes saved locally'
              : savingState === 'staging'
                ? 'Saving recovery copy…'
                : savingState === 'recovery'
                  ? 'Recovery copy secured'
                  : savingState === 'saving'
                    ? 'Autosaving…'
                    : savingState === 'loading'
                      ? 'Loading scene…'
                      : 'Save needs attention'}
          </span>
          <span>{wordCount.toLocaleString()} words</span>
          <button type="button" onClick={() => setGoalEditing(true)}>
            <Target size={12} />
            {goal.words_written || 0} / {goal.daily_word_goal || 0} today
          </button>
          {activeScene?.status && <span>{activeScene.status}</span>}
        </footer>
      </main>

      <FeedbackBanner error={error} notice={notice} onDismissError={() => setError('')} />

      <Modal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        showClose
        closeLabel="Close draft history"
        className="writer-history"
        titleId="draft-history-title"
      >
        <div className="eyebrow">DRAFT HISTORY</div>
        <h2 id="draft-history-title">{sceneMeta?.title}</h2>
        <p className="modal-lead">Snapshots are stored locally. Restoring preserves the current draft as a checkpoint.</p>
        {snapshots.map((s) => (
          <div key={s.id} className="snapshot-row">
            <div>
              <b>{s.label}</b>
              <small>
                {formatLocalDateTime(s.created_at)} · {s.word_count} words
              </small>
            </div>
            <button
              type="button"
              className="subtle-button"
              onClick={() =>
                setConfirmState({
                  kind: 'snapshot',
                  id: s.id,
                  title: 'Restore this draft snapshot?',
                  description: 'Current text will be saved as a checkpoint before restoration.',
                })
              }
            >
              Restore
            </button>
          </div>
        ))}
        {!snapshots.length && <p className="muted-copy">No snapshots yet. Manual saves create checkpoints.</p>}
      </Modal>

      <PromptDialog
        open={Boolean(chapterDialog)}
        eyebrow={chapterDialog?.mode === 'rename' ? 'RENAME CHAPTER' : 'NEW CHAPTER'}
        title={chapterDialog?.mode === 'rename' ? 'Rename chapter' : 'Add a chapter'}
        label="Chapter title"
        placeholder="e.g. Chapter One: The Crossing"
        initialValue={chapterDialog?.initialValue || ''}
        submitLabel={chapterDialog?.mode === 'rename' ? 'Save title' : 'Create chapter'}
        onSubmit={handleChapterDialogSubmit}
        onCancel={() => setChapterDialog(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        eyebrow={
          confirmState?.kind === 'snapshot'
            ? 'RESTORE SNAPSHOT'
            : confirmState?.kind === 'archiveChapter'
              ? 'ARCHIVE CHAPTER'
              : 'ARCHIVE SCENE'
        }
        title={confirmState?.kind === 'snapshot' ? confirmState.title : `Archive “${confirmState?.title || ''}”?`}
        description={
          confirmState?.description ||
          'Archived chapters and scenes are removed from active manuscript views and continuity checks.'
        }
        confirmLabel={confirmState?.kind === 'snapshot' ? 'Restore snapshot' : 'Archive'}
        danger={confirmState?.kind !== 'snapshot'}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
