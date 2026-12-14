import {
  createBoard,
  deleteWorkspaceRecord,
  saveWorkspaceRecord,
} from '../lib/localService';
import type { AppContext } from '../lib/shell';
import type * as T from '../types/progress';
import {
  avatarCircle,
  clearAndAppend,
  createTape,
  el,
  emptyState,
  memberColor,
  notify,
  openDialog,
  promptDialog,
  relativeTime,
  tsMillis,
} from '../lib/ui';

let recentTab: 'all' | 'notes' | 'boards' | 'documents' = 'all';
let searchTerm = '';

export function renderWorkspace(ctx: AppContext) {
  const main = document.getElementById('m');
  const aside = document.getElementById('a');
  if (!main || !aside) return;

  const records = ctx.snapshot.records || [];
  const boards = ctx.snapshot.boards || [];
  const sources = records.filter((r) => r.kind === 'source');
  const notes = records.filter((r) => r.kind === 'note');
  const docs = records.filter((r) => r.kind === 'doc');
  const decisions = records.filter((r) => r.kind === 'decision');
  const projects = records.filter((r) => r.kind === 'project');

  // 1. Hero Controls
  const hero = main.children[0] as HTMLElement | undefined;
  if (hero) {
    const subSpan = hero.querySelector<HTMLElement>('h1 + span');
    if (subSpan) {
      subSpan.textContent = `${notes.length + docs.length} notes · ${sources.length} sources · ${boards.length} boards`;
    }
    const searchInput = hero.querySelector<HTMLInputElement>('input');
    if (searchInput) {
      searchInput.value = searchTerm;
      searchInput.oninput = () => {
        searchTerm = searchInput.value.trim().toLowerCase();
        renderWorkspace(ctx);
      };
    }
    const btns = [...hero.querySelectorAll<HTMLButtonElement>('button')];
    const compareBtn = btns.find((b) => b.textContent?.includes('Compare'));
    const newNoteBtn = btns.find((b) => b.textContent?.includes('New note'));
    if (compareBtn) {
      compareBtn.onclick = () => openCompareModal(sources);
    }
    if (newNoteBtn) {
      newNoteBtn.disabled = !ctx.writable;
      newNoteBtn.onclick = () => openNewItemModal(ctx);
    }
  }

  // 2. KPI Strip
  const kpiStrip = main.children[1] as HTMLElement | undefined;
  if (kpiStrip) {
    const kpis = [...kpiStrip.children] as HTMLElement[];
    const vals = [
      { n: String(notes.length + docs.length), sub: notes.length ? `${notes.filter((n) => tsMillis(n.updatedAt) > Date.now() - 604800000).length || notes.length} active` : 'No notes yet' },
      { n: String(sources.length), sub: sources.length ? 'Research links' : 'Add a source' },
      { n: String(boards.length + records.filter((r) => r.meta?.subType === 'Whiteboard' || r.meta?.subType === 'Mind map').length), sub: boards.length ? 'Live mind maps' : 'Start a board' },
      { n: String(notes.length + docs.length + sources.length + boards.length), sub: `${ctx.space?.name || 'Workspace'}` },
    ];
    kpis.forEach((card, i) => {
      const v = vals[i];
      if (!v) return;
      const numEl = card.querySelector<HTMLElement>(':scope > div:nth-child(2)');
      const subEl = card.querySelector<HTMLElement>(':scope > div:nth-child(3)');
      if (numEl) numEl.textContent = v.n;
      if (subEl) subEl.textContent = v.sub;
    });
  }

  // 3. AI research · source comparison card
  const researchCard = main.children[2] as HTMLElement | undefined;
  if (researchCard) {
    const pillRow = researchCard.querySelector<HTMLElement>(':scope > div:first-child > div:nth-child(2)');
    if (pillRow) {
      clearAndAppend(
        pillRow,
        el('span', { style: 'min-height:40px;box-sizing:border-box;padding:0 16px;border-radius:99px;border:2px solid #1B1B2F;background:#FFD23F;display:flex;align-items:center;gap:10px;font-weight:600;font-size:14px;' }, ctx.isDemo ? 'Auth approach' : 'Research'),
        el('span', { style: 'min-height:40px;box-sizing:border-box;padding:0 16px;border-radius:99px;border:2px solid #1B1B2F;background:#fff;display:flex;align-items:center;gap:10px;font-weight:600;font-size:14px;' }, `${sources.length} source${sources.length === 1 ? '' : 's'}`),
        ctx.writable
          ? (() => {
              const b = el('button', { type: 'button', class: 'p-btn p-btn-sm p-btn-primary' }, '+ Add source');
              b.onclick = () => openSourceModal(ctx);
              return b;
            })()
          : null
      );
    }

    const tableBox = researchCard.querySelector<HTMLElement>(':scope > div:nth-child(2)');
    if (tableBox) {
      const headerRow = tableBox.children[0];
      const filteredSources = sources.filter(
        (s) => !searchTerm || s.title.toLowerCase().includes(searchTerm) || s.text.toLowerCase().includes(searchTerm)
      );
      if (!filteredSources.length) {
        clearAndAppend(
          tableBox,
          headerRow,
          el(
            'div',
            { style: 'padding:16px;' },
            emptyState(
              'No research sources yet',
              'Compare documentation, articles, and pricing before making a decision in Junctions.',
              ctx.writable ? 'Add research source' : undefined,
              () => openSourceModal(ctx)
            )
          )
        );
      } else {
        const rows = filteredSources.map((src, idx) => {
          const sType = src.meta?.sourceType || 'Article';
          const position = src.meta?.position || 'Agrees';
          const cost = src.meta?.cost || 'Low';
          const conf = Math.max(0, Math.min(100, Number(src.meta?.confidence ?? 75)));
          const disagrees = position.toLowerCase().includes('disagree');
          const barColor = conf >= 75 ? '#4ECDC4' : conf >= 60 ? '#FFD23F' : '#FF6B9D';
          const row = el(
            'div',
            {
              class: 'p-clickable p-row-hover',
              style: `display:grid;grid-template-columns:1.6fr 1fr 1.2fr .7fr 1.2fr;gap:12px;padding:11px 16px;align-items:center;font-size:14.5px;${
                idx > 0 ? 'border-top:2px dashed #E5D9C3;' : ''
              }`,
            },
            el('div', { style: 'min-width:0' }, el('b', {}, src.title)),
            el('div', { style: 'min-width:0' }, String(sType)),
            el(
              'div',
              { style: 'min-width:0' },
              el(
                'span',
                {
                  style: `font-size:13px;font-weight:600;padding:4px 12px;border-radius:99px;background:${
                    disagrees ? '#FFB3CB' : '#fff'
                  };border:1.5px solid #1B1B2F;white-space:nowrap;display:inline-block;`,
                },
                String(position)
              )
            ),
            el('div', { style: 'min-width:0' }, String(cost)),
            el(
              'div',
              { style: 'min-width:0' },
              el(
                'div',
                { style: 'display:flex;align-items:center;gap:8px;' },
                el(
                  'div',
                  { style: 'flex:1;height:10px;border:2px solid #1B1B2F;border-radius:99px;background:#fff;overflow:hidden;' },
                  el('div', { style: `width:${conf}%;height:100%;background:${barColor};` })
                ),
                el('span', { style: 'font-size:12px;width:32px;color:#4A4A63;' }, `${conf}%`)
              )
            )
          );
          row.onclick = () => openSourceModal(ctx, src);
          return row;
        });
        clearAndAppend(tableBox, headerRow, ...rows);
      }
    }
  }

  // 4. Recent work table card
  const recentCard = main.children[3] as HTMLElement | undefined;
  if (recentCard) {
    const tabsWrap = recentCard.querySelector<HTMLElement>(':scope > div:first-child > div:nth-child(2)');
    if (tabsWrap) {
      const tabSpecs: [typeof recentTab, string][] = [
        ['all', 'All'],
        ['notes', 'Notes'],
        ['boards', 'Boards'],
        ['documents', 'Documents'],
      ];
      clearAndAppend(
        tabsWrap,
        ...tabSpecs.map(([id, label]) => {
          const btn = el(
            'button',
            {
              type: 'button',
              class: 'p-inline-pill-btn',
              style: `min-height:40px;box-sizing:border-box;padding:0 16px;border-radius:99px;border:2px solid #1B1B2F;background:${
                recentTab === id ? '#FFD23F' : '#fff'
              };color:#1B1B2F;display:flex;align-items:center;gap:10px;font-weight:600;font-size:14px;`,
            },
            label
          );
          btn.onclick = () => {
            recentTab = id;
            renderWorkspace(ctx);
          };
          return btn;
        })
      );
    }

    const allWork = [
      ...notes.map((r) => ({ kind: 'note' as const, id: r.id, title: r.title, type: String(r.meta?.subType || 'Smart note'), refId: r.referenceId, location: String(r.meta?.location || ''), authorId: r.authorId, authorName: r.authorName, updatedAt: r.updatedAt, rec: r })),
      ...docs.map((r) => ({ kind: 'doc' as const, id: r.id, title: r.title, type: String(r.meta?.subType || 'Smart doc'), refId: r.referenceId, location: String(r.meta?.location || ''), authorId: r.authorId, authorName: r.authorName, updatedAt: r.updatedAt, rec: r })),
      ...boards.map((b) => ({ kind: 'board' as const, id: b.id, title: b.title, type: b.title.toLowerCase().includes('onboarding') ? 'Mind map' : 'Brainstorm board', refId: '', location: 'Live Brainstorm', authorId: b.authorId, authorName: b.authorName, updatedAt: b.updatedAt, board: b })),
    ].sort((a, b) => tsMillis(b.updatedAt) - tsMillis(a.updatedAt));

    const filteredWork = allWork.filter((w) => {
      if (recentTab === 'notes' && w.kind !== 'note') return false;
      if (recentTab === 'boards' && w.kind !== 'board' && !['Whiteboard', 'Mind map'].includes(w.type)) return false;
      if (recentTab === 'documents' && w.kind !== 'doc') return false;
      if (searchTerm && !w.title.toLowerCase().includes(searchTerm) && !w.type.toLowerCase().includes(searchTerm)) return false;
      return true;
    });

    const tableBox = recentCard.querySelector<HTMLElement>(':scope > div:nth-child(2)');
    if (tableBox) {
      const headerRow = tableBox.children[0];
      if (!filteredWork.length) {
        clearAndAppend(
          tableBox,
          headerRow,
          el(
            'div',
            { style: 'padding:16px;' },
            emptyState(
              'No workspace documents yet',
              'Create a note, smart document, scratchpad, or brainstorm board to keep team thinking connected.',
              ctx.writable ? 'New note or board' : undefined,
              () => openNewItemModal(ctx)
            )
          )
        );
      } else {
        const rows = filteredWork.slice(0, 8).map((item, idx) => {
          const refRecord = item.refId ? records.find((r) => r.id === item.refId) : null;
          const linkedText = refRecord ? refRecord.title : item.location || 'Workspace';
          const idxM = ctx.members.findIndex((m) => m.uid === item.authorId);
          const avColor = memberColor(item.authorId, ctx.members, idxM >= 0 ? idxM : idx);
          const row = el(
            'div',
            {
              class: 'p-clickable p-row-hover',
              style: `display:grid;grid-template-columns:1.5fr 1fr 1.3fr 1fr .8fr;gap:12px;padding:11px 16px;align-items:center;font-size:14.5px;${
                idx > 0 ? 'border-top:2px dashed #E5D9C3;' : ''
              }`,
            },
            el('div', { style: 'min-width:0' }, el('b', {}, item.title)),
            el('div', { style: 'min-width:0' }, item.type),
            el('div', { style: 'min-width:0;color:#4A4A63;' }, linkedText),
            el(
              'div',
              { style: 'min-width:0' },
              el(
                'div',
                { style: 'display:flex;align-items:center;gap:8px;' },
                avatarCircle(item.authorName.slice(0, 1).toUpperCase(), avColor, 26),
                el('span', {}, item.authorName)
              )
            ),
            el('div', { style: 'min-width:0;color:#4A4A63;' }, relativeTime(item.updatedAt))
          );
          row.onclick = () => {
            if (item.kind === 'board') {
              location.href = `/brainstorm.html?board=${encodeURIComponent(item.id)}`;
            } else if (item.rec) {
              openNoteEditorModal(ctx, item.rec);
            }
          };
          return row;
        });
        clearAndAppend(tableBox, headerRow, ...rows);
      }
    }
  }

  // 5. Dotted Sticky-Note Board (Scratchpad, Whiteboard, Mind map)
  const stickyBoard = main.children[4] as HTMLElement | undefined;
  if (stickyBoard) {
    const grid = stickyBoard.querySelector<HTMLElement>(':scope > div');
    if (grid) {
      const pinnedNotes = notes.filter((n) => n.meta?.pinnedCard || ['Scratchpad', 'Whiteboard', 'Mind map'].includes(String(n.meta?.subType)));
      const cardsData = [
        ...pinnedNotes.map((n, i) => ({
          label: String(n.meta?.label || n.meta?.subType || 'NOTE').toUpperCase(),
          title: n.title,
          body: n.text || 'Click to open',
          bg: ['#FFD23F', '#A6EDE6', '#FFB3CB'][i % 3],
          rot: [-1.2, 1, -1][i % 3],
          onClick: () => openNoteEditorModal(ctx, n),
        })),
        ...boards.slice(0, 2).map((b, i) => ({
          label: 'MIND MAP',
          title: b.title,
          body: `${records.filter((r) => r.kind === 'idea' && r.boardId === b.id).length} nodes · Open live board →`,
          bg: ['#FFB3CB', '#A6EDE6', '#FFD23F'][(i + 2) % 3],
          rot: [-1, 1.2][i % 2],
          onClick: () => {
            location.href = `/brainstorm.html?board=${encodeURIComponent(b.id)}`;
          },
        })),
      ].slice(0, 3);

      if (!cardsData.length) {
        clearAndAppend(
          grid,
          el(
            'div',
            { style: 'grid-column:1 / -1;' },
            emptyState(
              'Pin a scratchpad, whiteboard, or mind map',
              'Quick capture notes and live boards show up here as taped sticky notes.',
              ctx.writable ? 'Create scratchpad or board' : undefined,
              () => openNewItemModal(ctx)
            )
          )
        );
      } else {
        clearAndAppend(
          grid,
          ...cardsData.map((c, idx) => {
            const card = el(
              'div',
              {
                'data-note': '',
                class: 'p-clickable',
                style: `animation-delay:${(idx + 1) * 70}ms;--r:${c.rot}deg;transform:rotate(var(--r));position:relative;box-sizing:border-box;padding:30px 26px 24px;background:${c.bg};border-radius:4px 4px 22px 4px;box-shadow:0 14px 18px -10px rgba(27,27,47,.4),0 1px 0 rgba(27,27,47,.1);display:flex;flex-direction:column;gap:12px;font-size:17px;line-height:1.45;`,
              },
              createTape(),
              el('div', { style: 'font-size:12px;font-weight:600;letter-spacing:.07em;color:#3A3A52;' }, c.label),
              el('div', { style: 'font:700 38px/.95 Caveat,cursive;' }, c.title),
              el('div', {}, c.body)
            );
            card.onclick = c.onClick;
            return card;
          })
        );
      }
    }
  }

  // 6. Right Sidebar (#a)
  const sideCards = [...aside.children] as HTMLElement[];
  // 6a. Contextual assistant
  const assistantCard = sideCards[0];
  if (assistantCard) {
    const p = assistantCard.querySelector<HTMLParagraphElement>('p');
    const btn = assistantCard.querySelector<HTMLButtonElement>('button');
    const disagreeSource = sources.find((s) => String(s.meta?.position || '').toLowerCase().includes('disagree'));
    if (p) {
      p.textContent = disagreeSource
        ? `${disagreeSource.title} disagrees on cost. Want a side-by-side before Junctions?`
        : sources.length >= 2
          ? `${sources.length} sources collected. Compare confidence and cost side-by-side.`
          : 'Add two or more research sources to compare positions and trade-offs side-by-side.';
    }
    if (btn) btn.onclick = () => openCompareModal(sources);
  }

  // 6b. Knowledge base search
  const kbCard = sideCards[1];
  if (kbCard) {
    const input = kbCard.querySelector<HTMLInputElement>('input');
    const listWrap = kbCard.querySelector<HTMLElement>(':scope > div:last-child');
    const renderKb = (q: string) => {
      if (!listWrap) return;
      const needle = q.trim().toLowerCase();
      const pool = [
        ...notes.map((r) => ({ title: r.title, sub: String(r.meta?.subType || 'Note'), dot: '#FFD23F', onClick: () => openNoteEditorModal(ctx, r) })),
        ...sources.map((r) => ({ title: r.title, sub: `Source · ${r.meta?.cost || 'link'}`, dot: '#4ECDC4', onClick: () => openSourceModal(ctx, r) })),
        ...boards.map((b) => ({ title: b.title, sub: 'Mind map board', dot: '#FF6B9D', onClick: () => { location.href = `/brainstorm.html?board=${encodeURIComponent(b.id)}`; } })),
        ...decisions.map((d) => ({ title: d.title, sub: 'Decision option', dot: '#FF9F45', onClick: () => { location.href = '/junctions.html'; } })),
      ].filter((item) => !needle || item.title.toLowerCase().includes(needle) || item.sub.toLowerCase().includes(needle));

      if (!pool.length) {
        clearAndAppend(listWrap, el('div', { style: 'font-size:13px;color:#4A4A63;padding:8px 4px;' }, needle ? 'No matching entries.' : 'Saved notes, sources, and boards appear here.'));
        return;
      }
      clearAndAppend(
        listWrap,
        ...pool.slice(0, 4).map((item) => {
          const row = el(
            'div',
            {
              class: 'p-clickable p-row-hover',
              style: 'display:flex;align-items:center;gap:12px;padding:10px 14px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;',
            },
            el('span', { style: `width:12px;height:12px;flex:none;border-radius:50%;background:${item.dot};border:2px solid #1B1B2F;` }),
            el('div', { style: 'flex:1;font-weight:600;font-size:15px;' }, item.title, el('div', { style: 'font-weight:400;font-size:13px;color:#4A4A63;' }, item.sub))
          );
          row.onclick = item.onClick;
          return row;
        })
      );
    };
    if (input) {
      renderKb(input.value);
      input.oninput = () => renderKb(input.value);
    }
  }

  // 6c. Workflow: weekly review
  const wfCard = sideCards[2];
  const wfBtn = wfCard?.querySelector<HTMLButtonElement>('button');
  if (wfBtn) {
    wfBtn.onclick = () => {
      const weekAgo = Date.now() - 7 * 86_400_000;
      const recentNotes = [...notes, ...docs].filter((r) => tsMillis(r.updatedAt) >= weekAgo);
      const doneTasks = records.filter((r) => r.kind === 'task' && r.done);
      const openBlockers = records.filter((r) => r.kind === 'blocker' && !r.done);
      const draft = [
        `Weekly review for ${ctx.space?.name || 'Workspace'}:`,
        `- ${recentNotes.length} notes & documents updated (${recentNotes.slice(0, 3).map((r) => r.title).join(', ') || 'none'})`,
        `- ${doneTasks.length} tasks delivered (${doneTasks.slice(0, 3).map((t) => t.title).join(', ') || 'none'})`,
        `- ${openBlockers.length} open blockers`,
        `- ${decisions.length} decision options in Junctions`,
      ].join('\n');
      promptDialog({
        title: 'Workflow: weekly review',
        submitLabel: 'Save weekly review',
        fields: [
          { name: 'title', label: 'Review title', value: 'Weekly review summary' },
          { name: 'text', label: 'Editable digest', type: 'textarea', value: draft },
        ],
        onSubmit: async (vals, close) => {
          await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
            kind: 'doc',
            title: vals.title.trim() || 'Weekly review',
            text: vals.text.trim(),
            meta: { subType: 'Workflow', location: 'Lantern' },
          });
          close();
          notify('Weekly review saved to Workspace', 'success');
          await ctx.reload();
        },
      });
    };
  }

  // 6d. Turn ideas into action -> Ship
  const shipCard = sideCards[3];
  const shipBtn = shipCard?.querySelector<HTMLButtonElement>('button');
  if (shipBtn) {
    shipBtn.disabled = !ctx.writable;
    shipBtn.onclick = () => {
      const noteChoices: [string, string][] = [...notes, ...docs].map((n) => [n.id, n.title]);
      if (!noteChoices.length) noteChoices.push(['', 'New workspace initiative']);
      promptDialog({
        title: 'Send to Ship',
        submitLabel: 'Create project & task',
        fields: [
          { name: 'sourceId', label: 'Source note (keeps link & authorship)', type: 'select', options: noteChoices },
          { name: 'projectTitle', label: 'Project name', placeholder: 'e.g. Onboarding polish' },
          { name: 'taskTitle', label: 'First task', placeholder: 'e.g. Review copy and mobile spacing' },
          { name: 'assigneeId', label: 'Assign task to', type: 'select', options: [['', 'Unassigned'], ...ctx.members.map((m): [string, string] => [m.uid, m.displayName])] },
        ],
        onSubmit: async (vals, close) => {
          if (!vals.projectTitle.trim()) throw new Error('Enter a project name.');
          const projId = await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
            kind: 'project',
            title: vals.projectTitle.trim(),
            text: 'Created from Workspace notes.',
            referenceId: vals.sourceId || '',
            meta: { status: 'In progress', startWeek: 1, spanWeeks: 3, color: '#FFD23F' },
          });
          if (vals.taskTitle.trim()) {
            await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
              kind: 'task',
              title: vals.taskTitle.trim(),
              referenceId: projId,
              assigneeId: vals.assigneeId || '',
              meta: { priority: 'Medium', status: 'To do' },
            });
          }
          close();
          notify(`Created project "${vals.projectTitle.trim()}" in Ship`, 'success');
          await ctx.reload();
        },
      });
    };
  }

  // 6e. Recent activity
  const activityCard = sideCards[4];
  const actList = activityCard?.querySelector<HTMLElement>(':scope > div:nth-child(2)');
  if (actList) {
    const recentItems = [...records, ...boards.map((b) => ({ id: b.id, title: b.title, kind: 'board' as const, authorId: b.authorId, authorName: b.authorName, updatedAt: b.updatedAt }))]
      .sort((a, b) => tsMillis(b.updatedAt) - tsMillis(a.updatedAt))
      .slice(0, 3);
    if (!recentItems.length) {
      clearAndAppend(actList, el('div', { style: 'font-size:13px;color:#4A4A63;' }, 'No workspace activity yet.'));
    } else {
      clearAndAppend(
        actList,
        ...recentItems.map((item, i) => {
          const idxM = ctx.members.findIndex((m) => m.uid === item.authorId);
          const col = memberColor(item.authorId, ctx.members, idxM >= 0 ? idxM : i);
          return el(
            'div',
            { style: 'display:flex;gap:10px;align-items:flex-start;' },
            avatarCircle(item.authorName.slice(0, 1).toUpperCase(), col, 30),
            el(
              'div',
              { style: 'flex:1;font-size:14px;line-height:1.4;' },
              el('b', {}, item.authorName),
              ` updated ${item.title}`,
              el('div', { style: 'font-size:12px;color:#4A4A63;' }, relativeTime(item.updatedAt))
            )
          );
        })
      );
    }
  }

  void projects;
}

function openCompareModal(sources: T.WorkspaceRecord[]) {
  openDialog('Source comparison', (close, body) => {
    if (sources.length < 2) {
      body.append(
        emptyState('Add at least two sources', 'Comparison highlights where sources agree, disagree on cost, and differ in confidence.'),
        el('div', { class: 'p-dialog-actions' }, (() => { const b = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Done'); b.onclick = close; return b; })())
      );
      return;
    }
    const grid = el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;' });
    for (const s of sources) {
      const pos = String(s.meta?.position || 'Agrees');
      const disagrees = pos.toLowerCase().includes('disagree');
      grid.append(
        el(
          'div',
          { style: `padding:14px;border:2px solid #1B1B2F;border-radius:14px;background:${disagrees ? '#FFF0F5' : '#fff'};display:flex;flex-direction:column;gap:8px;` },
          el('b', { style: 'font-size:15px;' }, s.title),
          el('span', { style: 'font-size:12px;color:#4A4A63;' }, `${s.meta?.sourceType || 'Source'} · Cost: ${s.meta?.cost || 'Low'} · ${s.meta?.confidence ?? 75}% confidence`),
          el('span', { style: `align-self:flex-start;font-size:12px;font-weight:700;padding:3px 10px;border-radius:99px;border:1.5px solid #1B1B2F;background:${disagrees ? '#FFB3CB' : '#4ECDC4'};` }, pos),
          el('p', { style: 'margin:0;font-size:13.5px;line-height:1.45;color:#1B1B2F;' }, s.text || 'No summary notes attached.')
        )
      );
    }
    const closeBtn = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Close');
    closeBtn.onclick = close;
    body.append(grid, el('div', { class: 'p-dialog-actions' }, closeBtn));
  });
}

function openSourceModal(ctx: AppContext, existing?: T.WorkspaceRecord) {
  promptDialog({
    title: existing ? 'Edit research source' : 'Add research source',
    submitLabel: existing ? 'Save source' : 'Add source',
    fields: [
      { name: 'title', label: 'Source title', value: existing?.title || '', placeholder: 'e.g. Vendor pricing page' },
      { name: 'sourceType', label: 'Type', value: String(existing?.meta?.sourceType || 'Documentation'), placeholder: 'Documentation / Article / Case study / Pricing' },
      {
        name: 'position',
        label: 'Position',
        type: 'select',
        value: String(existing?.meta?.position || 'Agrees'),
        options: [
          ['Agrees', 'Agrees'],
          ['Mixed', 'Mixed'],
          ['Disagrees on cost', 'Disagrees on cost'],
        ],
      },
      { name: 'cost', label: 'Cost impact', value: String(existing?.meta?.cost || 'Low'), placeholder: 'Low / Medium / High' },
      { name: 'confidence', label: 'Confidence (0–100%)', type: 'number', value: String(existing?.meta?.confidence ?? 80) },
      { name: 'text', label: 'Key takeaway / link', type: 'textarea', value: existing?.text || '' },
    ],
    onSubmit: async (vals, close) => {
      if (!vals.title.trim()) throw new Error('Enter a source title.');
      await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
        id: existing?.id,
        kind: 'source',
        title: vals.title.trim(),
        text: vals.text.trim(),
        meta: {
          sourceType: vals.sourceType.trim() || 'Article',
          position: vals.position,
          cost: vals.cost.trim() || 'Low',
          confidence: Math.max(0, Math.min(100, Number(vals.confidence) || 75)),
        },
      });
      close();
      notify(existing ? 'Source updated' : 'Source added', 'success');
      await ctx.reload();
    },
    extraButton: existing && ctx.writable
      ? {
          label: 'Delete',
          className: 'p-btn-danger',
          onClick: async (close) => {
            await deleteWorkspaceRecord(ctx.spaceId, existing.id);
            close();
            notify('Source deleted', 'info');
            await ctx.reload();
          },
        }
      : undefined,
  });
}

function openNewItemModal(ctx: AppContext) {
  promptDialog({
    title: 'Create in Workspace',
    submitLabel: 'Create',
    fields: [
      {
        name: 'itemType',
        label: 'Format',
        type: 'select',
        value: 'note',
        options: [
          ['note', 'Note'],
          ['doc', 'Smart document'],
          ['scratchpad', 'Scratchpad sticky'],
          ['board', 'Live brainstorm / Mind map'],
        ],
      },
      { name: 'title', label: 'Title', placeholder: 'e.g. Interview insights' },
      { name: 'text', label: 'Content / theme', type: 'textarea', placeholder: 'Write notes, questions, or details…' },
      { name: 'location', label: 'Topic / folder', placeholder: 'e.g. Auth research' },
    ],
    onSubmit: async (vals, close) => {
      if (!vals.title.trim()) throw new Error('Enter a title.');
      if (vals.itemType === 'board') {
        const id = await createBoard(ctx.spaceId, ctx.profile, vals.title.trim(), vals.text.trim(), { subType: 'Mind map' });
        close();
        location.href = `/brainstorm.html?board=${encodeURIComponent(id)}`;
        return;
      }
      const isScratch = vals.itemType === 'scratchpad';
      await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
        kind: vals.itemType === 'doc' ? 'doc' : 'note',
        title: vals.title.trim(),
        text: vals.text.trim(),
        meta: {
          subType: isScratch ? 'Scratchpad' : vals.itemType === 'doc' ? 'Smart doc' : 'Smart note',
          pinnedCard: isScratch,
          label: isScratch ? 'SCRATCHPAD' : undefined,
          location: vals.location.trim() || 'Workspace',
        },
      });
      close();
      notify('Saved to Workspace', 'success');
      await ctx.reload();
    },
  });
}

function openNoteEditorModal(ctx: AppContext, existing: T.WorkspaceRecord) {
  const linkChoices: [string, string][] = [
    ['', 'No link'],
    ...(ctx.snapshot.records || [])
      .filter((r) => ['decision', 'project'].includes(r.kind))
      .map((r): [string, string] => [r.id, `${r.kind}: ${r.title}`]),
  ];
  promptDialog({
    title: `Edit ${existing.meta?.subType || 'note'}`,
    submitLabel: 'Save changes',
    fields: [
      { name: 'title', label: 'Title', value: existing.title },
      { name: 'text', label: 'Body', type: 'textarea', value: existing.text },
      { name: 'referenceId', label: 'Link to decision or project', type: 'select', value: existing.referenceId || '', options: linkChoices },
    ],
    onSubmit: async (vals, close) => {
      if (!vals.title.trim()) throw new Error('Enter a title.');
      await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
        id: existing.id,
        kind: existing.kind,
        title: vals.title.trim(),
        text: vals.text.trim(),
        referenceId: vals.referenceId || '',
      });
      close();
      notify('Saved changes', 'success');
      await ctx.reload();
    },
    extraButton: ctx.writable
      ? {
          label: 'Delete',
          className: 'p-btn-danger',
          onClick: async (close) => {
            await deleteWorkspaceRecord(ctx.spaceId, existing.id);
            close();
            notify('Deleted', 'info');
            await ctx.reload();
          },
        }
      : undefined,
  });
}
