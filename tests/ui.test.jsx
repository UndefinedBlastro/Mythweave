import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import App from '../src/renderer/ui/App.jsx';
import WorldBible from '../src/renderer/ui/WorldBible.jsx';
import NarrativeStudio from '../src/renderer/ui/NarrativeStudio.jsx';
import WritingStudio from '../src/renderer/ui/WritingStudio.jsx';
import { contrastTextForHex } from '../src/renderer/ui/components/formatters.js';

function buildMockApi() {
  const project = {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'The Salt Archive',
    description: 'A sea-bound mystery.',
    genre: 'Mystery',
    format: 'Novel',
    status: 'active',
    created_at: '2026-12-01 10:00:00',
    updated_at: '2026-12-01 10:00:00',
  };
  const entities = [
    {
      id: '22222222-2222-4222-8222-222222222222',
      project_id: project.id,
      type: 'character',
      name: 'Ilyan',
      summary: 'Archivist of the tidal vault.',
      canon_status: 'canon',
      details: { secrets: 'Holds the second key.' },
      tags: ['archivist'],
      updated_at: '2026-12-01 10:00:00',
    },
  ];
  const chapters = [{ id: '33333333-3333-4333-8333-333333333333', project_id: project.id, title: 'Chapter One', word_count: 12 }];
  const scenes = [
    {
      id: '44444444-4444-4444-8444-444444444444',
      project_id: project.id,
      chapter_id: chapters[0].id,
      chapter_title: 'Chapter One',
      title: 'The Tide Gate',
      summary: 'Arrival at dusk',
      status: 'drafting',
      revision_note: '',
      word_count: 12,
      character_count: 60,
      content_json: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Salt clung to the iron.' }] }] }),
      has_recovery: 0,
      references: [],
      linkedScenes: [],
    },
  ];

  return {
    projects: {
      list: vi.fn(async () => [project]),
      create: vi.fn(async (input) => ({ ...project, id: '99999999-9999-4999-8999-999999999999', ...input })),
      update: vi.fn(async (input) => ({ ...project, ...input })),
      delete: vi.fn(async () => ({ deleted: true })),
      overview: vi.fn(async () => ({
        counts: { entities: 1, characters: 1, chapters: 1, scenes: 1, words: 12 },
        goal: { daily_word_goal: 500, words_written: 12 },
        recentEntities: entities,
        recentScenes: scenes,
        activeThreads: [{ id: '55555555-5555-4555-8555-555555555555', type: 'clue', title: 'Rusted seal', status: 'planted' }],
        issueCounts: { total: 0, error: 0, warning: 0, note: 0 },
      })),
    },
    entities: {
      list: vi.fn(async () => entities),
      save: vi.fn(async (input) => ({ ...entities[0], ...input, id: input.id || '66666666-6666-4666-8666-666666666666' })),
      archive: vi.fn(async () => ({ archived: true })),
      restore: vi.fn(async () => ({ restored: true })),
      history: vi.fn(async () => []),
    },
    relationships: {
      list: vi.fn(async () => []),
      save: vi.fn(async (input) => input),
      remove: vi.fn(async () => ({ deleted: true })),
    },
    tags: { list: vi.fn(async () => []) },
    graph: { load: vi.fn(async () => ({ nodes: [], edges: [] })) },
    timeline: {
      events: vi.fn(async () => []),
      saveEvent: vi.fn(async (input) => input),
      archiveEvent: vi.fn(async () => ({ archived: true })),
      constraints: vi.fn(async () => []),
      saveConstraint: vi.fn(async (input) => input),
      deleteConstraint: vi.fn(async () => ({ deleted: true })),
      check: vi.fn(async () => []),
    },
    knowledge: {
      claims: vi.fn(async () => []),
      saveClaim: vi.fn(async (input) => input),
      archiveClaim: vi.fn(async () => ({ archived: true })),
      saveState: vi.fn(async (input) => input),
      deleteState: vi.fn(async () => ({ deleted: true })),
      inspect: vi.fn(async () => ({ characterStates: [], audienceClaims: [] })),
    },
    threads: {
      list: vi.fn(async () => []),
      save: vi.fn(async (input) => input),
      archive: vi.fn(async () => ({ archived: true })),
      links: vi.fn(async () => []),
      saveLink: vi.fn(async (input) => input),
      deleteLink: vi.fn(async () => ({ deleted: true })),
    },
    arcs: {
      states: vi.fn(async () => []),
      saveState: vi.fn(async (input) => input),
      deleteState: vi.fn(async () => ({ deleted: true })),
    },
    narrative: {
      integrity: vi.fn(async () => []),
      impact: vi.fn(async () => ({ root: { type: 'scene', title: 'The Tide Gate' }, affected: [], truncated: false })),
    },
    writing: {
      chapters: vi.fn(async () => chapters),
      createChapter: vi.fn(async (input) => ({ id: '77777777-7777-4777-8777-777777777777', ...input })),
      updateChapter: vi.fn(async (input) => input),
      archiveChapter: vi.fn(async () => ({ archived: true })),
      scenes: vi.fn(async () => scenes),
      createScene: vi.fn(async (input) => ({ ...scenes[0], id: '88888888-8888-4888-8888-888888888888', ...input })),
      updateScene: vi.fn(async (input) => ({ ...scenes[0], ...input })),
      archiveScene: vi.fn(async () => ({ archived: true })),
      getScene: vi.fn(async () => scenes[0]),
      saveScene: vi.fn(async (input) => ({ ...scenes[0], ...input })),
      stageRecovery: vi.fn(async () => ({ staged: true })),
      flushRecoverySync: vi.fn(() => true),
      discardRecovery: vi.fn(async () => ({ discarded: true })),
      snapshots: vi.fn(async () => []),
      restoreSnapshot: vi.fn(async () => scenes[0]),
      backlinks: vi.fn(async () => []),
      dependencies: vi.fn(async () => []),
      saveDependency: vi.fn(async () => []),
      deleteDependency: vi.fn(async () => ({ deleted: true })),
      goal: vi.fn(async () => ({ daily_word_goal: 500, words_written: 12 })),
      setGoal: vi.fn(async (input) => ({ daily_word_goal: input.dailyWordGoal, words_written: 12 })),
      export: vi.fn(async () => ({ canceled: true })),
    },
    backup: {
      create: vi.fn(async () => ({ canceled: true })),
      integrity: vi.fn(async () => ({ result: ['ok'] })),
      restore: vi.fn(async () => ({ canceled: true })),
    },
    app: { version: vi.fn(async () => '0.1.0') },
  };
}

describe('Mythweave UI flows & accessibility', () => {
  beforeEach(() => {
    window.mythweave = buildMockApi();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders live project overview stats, recent items, and accessible delete dialog', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'The Salt Archive' })).toBeInTheDocument());
    await waitFor(() => expect(screen.getAllByText('12 words').length).toBeGreaterThan(0));
    expect(screen.getByText('The Tide Gate')).toBeInTheDocument();
    expect(screen.getByText('Rusted seal')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Delete project/i }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep project' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('supports switching across dark and light editorial themes in Settings', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'The Salt Archive' })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Obsidian' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vellum' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ivory' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rosewood' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Vellum' }));
    expect(document.documentElement.dataset.theme).toBe('sepia');
  });

  it('uses an accessible confirmation dialog instead of window.confirm in World Bible', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    render(<WorldBible project={{ id: '11111111-1111-4111-8111-111111111111', title: 'The Salt Archive' }} />);
    await waitFor(() => expect(screen.getByText('Ilyan')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Ilyan/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Archive entry' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Archive entry' }));

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('supports WAI-ARIA keyboard tab navigation in Narrative Studio', async () => {
    render(<NarrativeStudio project={{ id: '11111111-1111-4111-8111-111111111111', title: 'The Salt Archive' }} />);
    const timelineTab = await screen.findByRole('tab', { name: /Timeline/i });
    expect(timelineTab).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(timelineTab, { key: 'ArrowRight' });
    const knowledgeTab = screen.getByRole('tab', { name: /Knowledge/i });
    expect(knowledgeTab).toHaveAttribute('aria-selected', 'true');
  });

  it('uses an in-app PromptDialog instead of window.prompt to add a chapter in Writing Studio', async () => {
    const promptSpy = vi.spyOn(window, 'prompt');
    render(<WritingStudio project={{ id: '11111111-1111-4111-8111-111111111111', title: 'The Salt Archive' }} />);
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Add chapter' }).length).toBeGreaterThan(0));

    const addButtons = screen.getAllByRole('button', { name: 'Add chapter' });
    fireEvent.click(addButtons[0]);

    expect(promptSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const input = screen.getByLabelText('Chapter title');
    fireEvent.change(input, { target: { value: 'Chapter Two' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create chapter' }));

    await waitFor(() =>
      expect(window.mythweave.writing.createChapter).toHaveBeenCalledWith({
        projectId: '11111111-1111-4111-8111-111111111111',
        title: 'Chapter Two',
      }),
    );
  });

  it('computes accessible text contrast for custom accent colors', () => {
    expect(contrastTextForHex('#f0c060')).toBe('#14110e');
    expect(contrastTextForHex('#1a2b4c')).toBe('#f7f5f0');
  });

  it('allows removing broken thread links directly from Continuity Inspector', async () => {
    window.mythweave.narrative.integrity = vi.fn(async () => [
      {
        severity: 'warning',
        kind: 'broken_thread_link',
        title: 'Story-thread link is broken: Clue → Archived thread',
        linkId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        explanation: 'One endpoint of this narrative link has been archived or removed.',
      },
    ]);
    render(
      <NarrativeStudio
        project={{ id: '11111111-1111-4111-8111-111111111111', title: 'The Salt Archive' }}
        initialTab="integrity"
      />,
    );
    const removeBtn = await screen.findByRole('button', { name: /Remove stale link/i });
    fireEvent.click(removeBtn);
    await waitFor(() =>
      expect(window.mythweave.threads.deleteLink).toHaveBeenCalledWith({
        projectId: '11111111-1111-4111-8111-111111111111',
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      }),
    );
  });
});
