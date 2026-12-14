import {
  deleteWorkspaceRecord,
  saveWorkspaceRecord,
} from '../lib/localService';
import type { AppContext } from '../lib/shell';
import type * as T from '../types/progress';
import {
  avatarCircle,
  clearAndAppend,
  el,
  emptyState,
  memberColor,
  notify,
  openDialog,
  promptDialog,
  relativeTime,
  tsMillis,
} from '../lib/ui';

let taskFilter: 'all' | 'mine' | 'blocked' = 'all';

function openProjectModal(ctx: AppContext, existing?: T.WorkspaceRecord) {
  if (!ctx.writable) return;
  const decisions = (ctx.snapshot.records || []).filter((r) => r.kind === 'decision');
  promptDialog({
    title: existing ? `Edit project: ${existing.title}` : 'New project',
    submitLabel: existing ? 'Save project' : 'Create project',
    fields: [
      { name: 'title', label: 'Project title', value: existing?.title || '', placeholder: 'e.g. Mobile Beta' },
      { name: 'text', label: 'Summary', type: 'textarea', value: existing?.text || '' },
      {
        name: 'status',
        label: 'Status',
        type: 'select',
        value: String(existing?.meta?.status || 'In progress'),
        options: [
          ['Planned', 'Planned'],
          ['Next', 'Next'],
          ['In progress', 'In progress'],
          ['Shipped', 'Shipped'],
        ],
      },
      { name: 'startWeek', label: 'Start week (1–6)', type: 'number', value: String(existing?.meta?.startWeek || 1) },
      { name: 'spanWeeks', label: 'Duration (weeks 1–6)', type: 'number', value: String(existing?.meta?.spanWeeks || 2) },
      {
        name: 'referenceId',
        label: 'Originating decision (optional)',
        type: 'select',
        value: existing?.referenceId || '',
        options: [['', 'None'], ...decisions.map((d) => [d.id, d.title] as [string, string])],
      },
    ],
    onSubmit: async (vals, close) => {
      if (!vals.title.trim()) throw new Error('Enter a project title.');
      const sw = Math.max(1, Math.min(6, Number(vals.startWeek || 1)));
      const sp = Math.max(1, Math.min(6 - sw + 1, Number(vals.spanWeeks || 2)));
      const colors: Record<string, string> = {
        Shipped: '#4ECDC4',
        'In progress': '#FFD23F',
        Next: '#FF9F45',
        Planned: '#6B4DF0',
      };
      await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
        id: existing?.id,
        kind: 'project',
        title: vals.title.trim(),
        text: vals.text.trim(),
        referenceId: vals.referenceId || '',
        done: vals.status === 'Shipped',
        completedBy: vals.status === 'Shipped' ? ctx.user.uid : '',
        meta: {
          ...(existing?.meta || {}),
          status: vals.status as T.RecordMeta['status'],
          startWeek: sw,
          spanWeeks: sp,
          color: (existing?.meta?.color as string) || colors[vals.status] || '#FFD23F',
        },
      });
      close();
      await ctx.reload();
      notify(existing ? 'Project updated' : 'Project added to roadmap', 'success');
    },
    extraButton: existing
      ? {
          label: 'Delete',
          onClick: async (close) => {
            await deleteWorkspaceRecord(ctx.spaceId, existing.id);
            close();
            await ctx.reload();
          },
        }
      : undefined,
  });
}

function openTaskModal(ctx: AppContext, projects: T.WorkspaceRecord[], existing?: T.WorkspaceRecord) {
  if (!ctx.writable) return;
  const memberOpts: [string, string][] = [
    ['', 'Unassigned'],
    ...ctx.members.map((m) => [m.uid, m.displayName] as [string, string]),
  ];
  const projOpts: [string, string][] = [
    ['', 'General'],
    ...projects.map((p) => [p.id, p.title] as [string, string]),
  ];
  promptDialog({
    title: existing ? `Task: ${existing.title}` : 'Add task',
    submitLabel: existing ? 'Save task' : 'Create task',
    fields: [
      { name: 'title', label: 'Task title', value: existing?.title || '', placeholder: 'e.g. QA onboarding flow' },
      { name: 'referenceId', label: 'Project', type: 'select', value: existing?.referenceId || projects[0]?.id || '', options: projOpts },
      { name: 'assigneeId', label: 'Assignee', type: 'select', value: existing?.assigneeId || ctx.user.uid, options: memberOpts },
      {
        name: 'priority',
        label: 'Priority',
        type: 'select',
        value: String(existing?.meta?.priority || 'Medium'),
        options: [
          ['High', 'High'],
          ['Medium', 'Medium'],
          ['Low', 'Low'],
        ],
      },
      {
        name: 'status',
        label: 'Status',
        type: 'select',
        value: existing?.done ? 'Done' : String(existing?.meta?.status || 'To do'),
        options: [
          ['To do', 'To do'],
          ['In progress', 'In progress'],
          ['Blocked', 'Blocked'],
          ['Done', 'Done'],
        ],
      },
      { name: 'dueDate', label: 'Due', value: existing?.dueDate || 'Fri', placeholder: 'Fri / Thu / Next wk' },
      { name: 'dependsOn', label: 'Depends on', value: String(existing?.meta?.dependsOn || '—') },
      { name: 'estimateMinutes', label: 'Estimate (minutes)', type: 'number', value: String(existing?.estimateMinutes || 45) },
      { name: 'text', label: 'Details', type: 'textarea', value: existing?.text || '' },
    ],
    onSubmit: async (vals, close) => {
      if (!vals.title.trim()) throw new Error('Enter a task title.');
      const isDone = vals.status === 'Done';
      const mem = ctx.members.find((m) => m.uid === vals.assigneeId);
      await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
        id: existing?.id,
        kind: 'task',
        title: vals.title.trim(),
        text: vals.text.trim(),
        referenceId: vals.referenceId || '',
        assigneeId: vals.assigneeId || '',
        assigneeName: mem?.displayName || '',
        assigneeIds: vals.assigneeId ? [vals.assigneeId] : [],
        dueDate: vals.dueDate.trim() || '—',
        estimateMinutes: Math.max(5, Number(vals.estimateMinutes || 45)),
        done: isDone,
        completedBy: isDone ? existing?.completedBy || ctx.user.uid : '',
        meta: {
          ...(existing?.meta || {}),
          priority: vals.priority as T.RecordMeta['priority'],
          status: vals.status as T.RecordMeta['status'],
          dependsOn: vals.dependsOn.trim() || '—',
        },
      });
      if (vals.status === 'Blocked' && existing?.meta?.status !== 'Blocked') {
        await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
          kind: 'blocker',
          title: `${vals.title.trim()} is blocked${vals.dependsOn && vals.dependsOn !== '—' ? ` on ${vals.dependsOn}` : ''}.`,
          text: vals.text.trim(),
          assigneeId: vals.assigneeId || ctx.user.uid,
          dueDate: vals.dueDate || 'Soon',
          referenceId: vals.referenceId || '',
        });
      }
      close();
      await ctx.reload();
      notify(existing ? 'Task saved' : 'Task added', 'success');
    },
    extraButton: existing
      ? {
          label: 'Delete',
          onClick: async (close) => {
            await deleteWorkspaceRecord(ctx.spaceId, existing.id);
            close();
            await ctx.reload();
          },
        }
      : undefined,
  });
}

function openDeliveryReportModal(ctx: AppContext, projects: T.WorkspaceRecord[], tasks: T.WorkspaceRecord[], blockers: T.WorkspaceRecord[], goals: T.WorkspaceRecord[]) {
  const doneCount = tasks.filter((t) => t.done).length;
  const openCount = tasks.filter((t) => !t.done).length;
  openDialog('Delivery report', (close, container) => {
    container.append(
      el('div', { style: 'font-weight:700;font-size:16px;' }, `${ctx.space?.name || 'Workspace'} · ${doneCount} of ${tasks.length} tasks delivered`),
      el('p', { style: 'margin:0;color:#4A4A63;font-size:14px;' }, `${projects.length} active roadmap streams · ${openCount} open · ${blockers.length} blocked · ${goals.length} goals`),
      el(
        'div',
        { style: 'display:flex;flex-direction:column;gap:8px;max-height:240px;overflow:auto;' },
        ...tasks.map((t) =>
          el(
            'div',
            { style: 'display:flex;justify-content:space-between;gap:10px;padding:8px 10px;border:2px solid #1B1B2F;border-radius:10px;font-size:13px;' },
            el('b', {}, t.title),
            el('span', { style: 'color:#4A4A63;' }, t.done ? `Done (${t.assigneeName || 'Team'})` : String(t.meta?.status || 'To do'))
          )
        )
      ),
      (() => {
        const b = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Close');
        b.onclick = close;
        return b;
      })()
    );
  });
}

export function renderShip(ctx: AppContext) {
  const main = document.getElementById('m');
  const aside = document.getElementById('a');
  if (!main || !aside) return;

  const records = ctx.snapshot.records || [];
  const projects = records.filter((r) => r.kind === 'project');
  const tasks = records.filter((r) => r.kind === 'task');
  const blockers = records.filter((r) => r.kind === 'blocker' && !r.done);
  const goals = records.filter((r) => r.kind === 'goal');
  const checkins = records.filter((r) => r.kind === 'checkin').sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
  const decisions = records.filter((r) => r.kind === 'decision');

  // 1. Hero Controls
  const hero = main.children[0] as HTMLElement | undefined;
  if (hero) {
    const btns = [...hero.querySelectorAll<HTMLButtonElement>('button')];
    const newProjBtn = btns.find((b) => b.textContent?.includes('New project'));
    const addTaskBtn = btns.find((b) => b.textContent?.includes('Add task'));
    const reportBtn = btns.find((b) => b.textContent?.includes('Delivery report'));
    if (newProjBtn) {
      newProjBtn.disabled = !ctx.writable;
      newProjBtn.onclick = () => openProjectModal(ctx);
    }
    if (addTaskBtn) {
      addTaskBtn.disabled = !ctx.writable;
      addTaskBtn.onclick = () => openTaskModal(ctx, projects);
    }
    if (reportBtn) reportBtn.onclick = () => openDeliveryReportModal(ctx, projects, tasks, blockers, goals);
  }

  // 2. KPI Strip
  const kpiStrip = main.children[1] as HTMLElement | undefined;
  if (kpiStrip) {
    const openTasks = tasks.filter((t) => !t.done);
    const doneTasks = tasks.filter((t) => t.done);
    const shippedProj = projects.filter((p) => p.done || p.meta?.status === 'Shipped');
    const dueSoon = openTasks.filter((t) => t.dueDate && t.dueDate !== 'Next wk' && t.dueDate !== 'Done').length;
    const vals = [
      { n: String(openTasks.length), sub: openTasks.length ? `${dueSoon} due soon` : 'All caught up' },
      { n: String(doneTasks.length), sub: doneTasks.length ? 'Completed tasks' : 'None completed yet' },
      { n: String(blockers.length), sub: blockers[0] ? blockers[0].title.slice(0, 26) : 'No blockers' },
      { n: `${shippedProj.length} / ${projects.length}`, sub: projects.length ? 'Roadmap milestones' : 'No projects yet' },
    ];
    [...kpiStrip.children].forEach((c, i) => {
      const v = vals[i];
      if (!v) return;
      const numEl = c.querySelector<HTMLElement>(':scope > div:nth-child(2)');
      const subEl = c.querySelector<HTMLElement>(':scope > div:nth-child(3)');
      if (numEl) numEl.textContent = v.n;
      if (subEl) subEl.textContent = v.sub;
    });
  }

  // 3. Roadmap Gantt Card
  const roadmapCard = main.children[2] as HTMLElement | undefined;
  if (roadmapCard) {
    const originSub = roadmapCard.querySelector<HTMLElement>(':scope > div:first-child > span');
    if (originSub) {
      const linkedProj = projects.find((p) => p.referenceId && decisions.some((d) => d.id === p.referenceId));
      const linkedDec = linkedProj ? decisions.find((d) => d.id === linkedProj.referenceId) : decisions[0];
      originSub.textContent = linkedDec ? `From Junctions: ${linkedDec.title}` : 'Roadmap timeline · Wk 1–Wk 6';
    }

    const headerGrid = roadmapCard.children[1];
    // Remove existing project bar rows after index 1
    while (roadmapCard.children.length > 2) {
      roadmapCard.lastElementChild?.remove();
    }
    void headerGrid;

    if (!projects.length) {
      roadmapCard.append(
        emptyState(
          'No projects on the roadmap yet',
          'Convert a Junctions decision or brainstorm idea into a project, or create one here.',
          ctx.writable ? 'New project' : undefined,
          () => openProjectModal(ctx)
        )
      );
    } else {
      for (const proj of projects.slice(0, 6)) {
        const startWk = Math.max(1, Math.min(6, Number(proj.meta?.startWeek || 1)));
        const spanWks = Math.max(1, Math.min(7 - startWk, Number(proj.meta?.spanWeeks || 2)));
        const status = proj.done ? 'Shipped' : String(proj.meta?.status || 'In progress');
        const col = String(
          proj.meta?.color ||
            (status === 'Shipped' ? '#4ECDC4' : status === 'Next' ? '#FF9F45' : status === 'Planned' ? '#6B4DF0' : '#FFD23F')
        );
        const darkText = col.toUpperCase() !== '#6B4DF0';

        const track = el('div', {
          style: 'display:grid;grid-template-columns:repeat(6,1fr);gap:4px;min-height:36px;align-items:center;',
        });
        const bar = el(
          'div',
          {
            style: `grid-column:${startWk} / span ${spanWks};height:32px;border:2px solid #1B1B2F;border-radius:10px;background:${col};color:${
              darkText ? '#1B1B2F' : '#fff'
            };display:flex;align-items:center;padding:0 12px;font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:2px 2px 0 #1B1B2F;`,
          },
          status
        );
        track.append(bar);
        const row = el(
          'div',
          {
            style: 'display:grid;grid-template-columns:160px 1fr;gap:12px;align-items:center;cursor:pointer;',
          },
          el('div', { style: 'font-weight:700;font-size:15px;' }, proj.title),
          track
        );
        row.onclick = () => openProjectModal(ctx, proj);
        roadmapCard.append(row);
      }
    }
  }

  // 4. Tasks Table Card
  const tasksCard = main.children[3] as HTMLElement | undefined;
  if (tasksCard) {
    const filterWrap = tasksCard.querySelector<HTMLElement>(':scope > div:first-child > div:nth-child(2)');
    if (filterWrap) {
      const tabs: ['all' | 'mine' | 'blocked', string][] = [
        ['all', 'All'],
        ['mine', 'Mine'],
        ['blocked', 'Blocked'],
      ];
      clearAndAppend(
        filterWrap,
        ...tabs.map(([id, label]) => {
          const active = taskFilter === id;
          const b = el(
            'button',
            {
              type: 'button',
              style: `min-height:40px;box-sizing:border-box;padding:0 16px;border-radius:99px;border:2px solid #1B1B2F;background:${
                active ? '#FFD23F' : '#fff'
              };display:flex;align-items:center;gap:8px;font:600 14px Schibsted Grotesk,sans-serif;cursor:pointer;`,
            },
            label
          );
          b.onclick = () => {
            taskFilter = id;
            renderShip(ctx);
          };
          return b;
        })
      );
    }

    const tableBox = tasksCard.querySelector<HTMLElement>(':scope > div:nth-child(2)');
    if (tableBox) {
      const headRow = tableBox.children[0];
      const filteredTasks = tasks.filter((t) => {
        if (taskFilter === 'mine') {
          return t.assigneeId === ctx.user.uid || (t.assigneeIds || []).includes(ctx.user.uid);
        }
        if (taskFilter === 'blocked') {
          return !t.done && t.meta?.status === 'Blocked';
        }
        return true;
      });

      if (!filteredTasks.length) {
        clearAndAppend(
          tableBox,
          headRow,
          el(
            'div',
            { style: 'padding:16px;' },
            emptyState(
              taskFilter === 'blocked' ? 'No blocked tasks' : 'No tasks yet',
              taskFilter === 'mine' ? 'Assign a task to yourself or add a new task.' : 'Create your first delivery task to track progress.',
              ctx.writable ? 'Add task' : undefined,
              () => openTaskModal(ctx, projects)
            )
          )
        );
      } else {
        const rows = filteredTasks.map((t) => {
          const projName = projects.find((p) => p.id === t.referenceId)?.title || 'General';
          const memIdx = ctx.members.findIndex((m) => m.uid === t.assigneeId);
          const assigneeMem = ctx.members[memIdx];
          const pri = String(t.meta?.priority || 'Medium');
          const status = t.done ? 'Done' : String(t.meta?.status || 'To do');
          const priBg = pri === 'High' ? '#FFB3CB' : '#fff';
          const statusBg =
            status === 'Done' ? '#4ECDC4' : status === 'Blocked' ? '#FFB3CB' : status === 'In progress' ? '#FFD23F' : '#fff';

          const statusPill = el(
            'button',
            {
              type: 'button',
              title: 'Click to toggle Done or edit task',
              style: `font-size:13px;font-weight:600;padding:4px 12px;border-radius:99px;background:${statusBg};border:1.5px solid #1B1B2F;white-space:nowrap;cursor:pointer;color:#1B1B2F;`,
            },
            status
          );
          statusPill.onclick = async (e) => {
            e.stopPropagation();
            if (!ctx.writable) return;
            const nextDone = !t.done;
            await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
              ...t,
              done: nextDone,
              completedBy: nextDone ? ctx.user.uid : '',
              meta: { ...(t.meta || {}), status: nextDone ? 'Done' : 'To do' },
            });
            await ctx.reload();
          };

          const row = el(
            'div',
            {
              style:
                'display:grid;grid-template-columns:1.5fr 1fr 1fr .8fr .7fr 1fr 1fr;gap:12px;padding:11px 16px;align-items:center;font-size:14.5px;border-top:2px dashed #E5D9C3;cursor:pointer;',
            },
            el('div', { style: 'min-width:0;' }, el('b', {}, t.title)),
            el('div', { style: 'min-width:0;' }, projName),
            el(
              'div',
              { style: 'min-width:0;' },
              el(
                'div',
                { style: 'display:flex;align-items:center;gap:8px;' },
                avatarCircle(assigneeMem?.initials || (t.assigneeName || '?').slice(0, 1), memberColor(t.assigneeId, ctx.members, Math.max(0, memIdx)), 26),
                el('span', {}, assigneeMem?.displayName || t.assigneeName || 'Open')
              )
            ),
            el(
              'div',
              { style: 'min-width:0;' },
              el('span', { style: `font-size:13px;font-weight:600;padding:4px 12px;border-radius:99px;background:${priBg};border:1.5px solid #1B1B2F;white-space:nowrap;` }, pri)
            ),
            el('div', { style: 'min-width:0;' }, t.dueDate || '—'),
            el('div', { style: 'min-width:0;' }, statusPill),
            el('div', { style: 'min-width:0;' }, String(t.meta?.dependsOn || '—'))
          );
          row.onclick = () => openTaskModal(ctx, projects, t);
          return row;
        });
        clearAndAppend(tableBox, headRow, ...rows);
      }
    }
  }

  // 5. Aside Sidebar
  const aChildren = [...aside.children] as HTMLElement[];

  // a[0]: Daily check-in
  if (aChildren[0]) {
    const latest = checkins[0];
    const itemsBox = aChildren[0].children[1] as HTMLElement | undefined;
    const postBtn = aChildren[0].querySelector('button');
    if (itemsBox) {
      const doneList = tasks.filter((t) => t.done).slice(0, 2).map((t) => t.title).join(', ');
      const nextList = tasks.filter((t) => !t.done && t.meta?.status !== 'Blocked').slice(0, 2).map((t) => t.title).join(', ');
      const blockText = blockers[0]?.title || 'None';
      const rows = [
        ['#FFD23F', 'Finished', (latest?.meta?.finished as string) || doneList || 'Nothing delivered yet'],
        ['#4ECDC4', 'Next', (latest?.meta?.next as string) || nextList || 'Pick an open task'],
        ['#FF6B9D', 'Blocking', (latest?.meta?.blocking as string) || blockText],
      ];
      clearAndAppend(
        itemsBox,
        ...rows.map(([c, lbl, sub]) =>
          el(
            'div',
            { style: 'display:flex;align-items:center;gap:12px;padding:10px 14px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;' },
            el('span', { style: `width:12px;height:12px;flex:none;border-radius:50%;background:${c};border:2px solid #1B1B2F;` }),
            el('div', { style: 'flex:1;font-weight:600;font-size:15px;' }, lbl, el('div', { style: 'font-weight:400;font-size:13px;color:#4A4A63;' }, sub))
          )
        )
      );
    }
    if (postBtn) {
      postBtn.disabled = !ctx.writable;
      postBtn.onclick = () => {
        promptDialog({
          title: 'Post daily check-in',
          submitLabel: 'Post check-in',
          fields: [
            { name: 'finished', label: 'Finished', value: tasks.filter((t) => t.done).slice(0, 2).map((t) => t.title).join(', ') },
            { name: 'next', label: 'Next', value: tasks.filter((t) => !t.done).slice(0, 2).map((t) => t.title).join(', ') },
            { name: 'blocking', label: 'Blocking (optional)', value: blockers[0]?.title || '' },
          ],
          onSubmit: async (vals, close) => {
            await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
              kind: 'checkin',
              title: 'Daily check-in',
              text: `Finished: ${vals.finished || '—'} · Next: ${vals.next || '—'}${vals.blocking ? ` · Blocking: ${vals.blocking}` : ''}`,
              meta: { finished: vals.finished, next: vals.next, blocking: vals.blocking || 'None' },
            });
            close();
            await ctx.reload();
            notify('Daily check-in posted to Team pulse', 'success');
          },
        });
      };
    }
  }

  // a[1]: Goals
  if (aChildren[1]) {
    const titleHead = aChildren[1].children[0];
    const items: HTMLElement[] = [];
    for (const g of goals.slice(0, 4)) {
      const prog = Math.max(0, Math.min(100, Number(g.meta?.progress ?? (g.done ? 100 : 40))));
      const col = prog >= 55 ? '#4ECDC4' : '#FFD23F';
      const label = el('div', { style: 'font-size:14px;color:#4A4A63;line-height:1.45;cursor:pointer;' }, g.title);
      const bar = el(
        'div',
        { style: 'display:flex;align-items:center;gap:8px;cursor:pointer;' },
        el('div', { style: 'flex:1;height:10px;border:2px solid #1B1B2F;border-radius:99px;background:#fff;overflow:hidden;' }, el('div', { style: `width:${prog}%;height:100%;background:${col};` })),
        el('span', { style: 'font-size:12px;width:30px;color:#4A4A63;' }, `${prog}%`)
      );
      const editGoal = () => {
        if (!ctx.writable) return;
        promptDialog({
          title: 'Goal progress',
          submitLabel: 'Save goal',
          fields: [
            { name: 'title', label: 'Goal', value: g.title },
            { name: 'progress', label: 'Progress (%)', type: 'number', value: String(prog) },
          ],
          onSubmit: async (vals, close) => {
            const p = Math.max(0, Math.min(100, Number(vals.progress || 0)));
            await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
              ...g,
              title: vals.title.trim() || g.title,
              done: p >= 100,
              meta: { ...(g.meta || {}), progress: p },
            });
            close();
            await ctx.reload();
          },
        });
      };
      label.onclick = editGoal;
      bar.onclick = editGoal;
      items.push(label, bar);
    }
    if (!items.length) {
      items.push(el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'No goals defined yet.'));
    }
    if (ctx.writable) {
      const addG = el('button', { type: 'button', class: 'p-btn p-btn-sm' }, '+ Add goal');
      addG.onclick = () => {
        promptDialog({
          title: 'Add goal',
          fields: [
            { name: 'title', label: 'Goal', placeholder: 'e.g. Launch beta by Friday' },
            { name: 'progress', label: 'Progress (%)', type: 'number', value: '0' },
          ],
          onSubmit: async (vals, close) => {
            if (!vals.title.trim()) throw new Error('Enter a goal.');
            await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
              kind: 'goal',
              title: vals.title.trim(),
              meta: { progress: Math.max(0, Math.min(100, Number(vals.progress || 0))) },
            });
            close();
            await ctx.reload();
          },
        });
      };
      items.push(addG);
    }
    clearAndAppend(aChildren[1], titleHead, ...items);
  }

  // a[2]: Dependencies / Blockers
  if (aChildren[2]) {
    const head = aChildren[2].children[0];
    const b = blockers[0];
    const owner = b?.assigneeId ? ctx.members.find((m) => m.uid === b.assigneeId)?.displayName || b.assigneeName : 'Team';
    if (b) {
      const resBtn = el('button', { type: 'button', class: 'p-btn p-btn-sm' }, 'Resolve');
      resBtn.onclick = async () => {
        await saveWorkspaceRecord(ctx.spaceId, ctx.profile, { ...b, done: true, completedBy: ctx.user.uid });
        await ctx.reload();
        notify('Blocker resolved', 'success');
      };
      clearAndAppend(
        aChildren[2],
        head,
        el('div', { style: 'font-size:14px;color:#4A4A63;line-height:1.45;' }, b.title),
        el(
          'div',
          { style: 'display:flex;gap:10px;flex-wrap:wrap;align-items:center;' },
          el('span', { style: 'font-size:13px;font-weight:600;padding:4px 12px;border-radius:99px;background:#fff;border:1.5px solid #1B1B2F;white-space:nowrap;' }, `Owner: ${owner}`),
          b.dueDate ? el('span', { style: 'font-size:13px;font-weight:600;padding:4px 12px;border-radius:99px;background:#fff;border:1.5px solid #1B1B2F;white-space:nowrap;' }, `Due ${b.dueDate}`) : null,
          ctx.writable ? resBtn : null
        )
      );
    } else {
      const flagBtn = ctx.writable ? el('button', { type: 'button', class: 'p-btn p-btn-sm' }, '+ Flag blocker') : null;
      if (flagBtn) {
        flagBtn.onclick = () => {
          promptDialog({
            title: 'Flag blocker or dependency',
            fields: [
              { name: 'title', label: 'What is blocked?', placeholder: 'e.g. Waiting on shared API schema' },
              { name: 'assigneeId', label: 'Owner who can unblock', type: 'select', options: ctx.members.map((m) => [m.uid, m.displayName] as [string, string]) },
              { name: 'dueDate', label: 'Needed by', value: 'Thu' },
            ],
            onSubmit: async (vals, close) => {
              await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
                kind: 'blocker',
                title: vals.title.trim(),
                assigneeId: vals.assigneeId,
                dueDate: vals.dueDate,
              });
              close();
              await ctx.reload();
            },
          });
        };
      }
      clearAndAppend(aChildren[2], head, el('div', { style: 'font-size:14px;color:#4A4A63;line-height:1.45;' }, 'No active blockers or dependencies.'), flagBtn);
    }
  }

  // a[3]: Latest delivery report
  if (aChildren[3]) {
    const desc = aChildren[3].children[1] as HTMLElement | undefined;
    const btn = aChildren[3].querySelector('button');
    const doneCount = tasks.filter((t) => t.done).length;
    if (desc) {
      desc.textContent = tasks.length
        ? `${ctx.space?.name || 'Workspace'} · ${doneCount} of ${tasks.length} tasks delivered, ${tasks.length - doneCount} open.`
        : 'No tasks recorded yet in this workspace.';
    }
    if (btn) btn.onclick = () => openDeliveryReportModal(ctx, projects, tasks, blockers, goals);
  }

  // a[4]: Recent activity
  if (aChildren[4]) {
    const list = aChildren[4].children[1] as HTMLElement | undefined;
    if (list) {
      const feed = [...tasks, ...projects, ...blockers]
        .sort((a, b) => tsMillis(b.updatedAt) - tsMillis(a.updatedAt))
        .slice(0, 4);
      clearAndAppend(
        list,
        ...(feed.length
          ? feed.map((item, i) => {
              const verb =
                item.kind === 'project'
                  ? 'updated project'
                  : item.done
                  ? 'completed'
                  : item.meta?.status === 'Blocked'
                  ? 'flagged blocked'
                  : 'updated';
              return el(
                'div',
                { style: 'display:flex;gap:10px;align-items:flex-start;' },
                avatarCircle((item.authorName || 'T').slice(0, 1).toUpperCase(), memberColor(item.authorId, ctx.members, i), 30),
                el(
                  'div',
                  { style: 'flex:1;font-size:14px;line-height:1.4;' },
                  el('b', {}, item.authorName || 'Teammate'),
                  ` ${verb} ${item.title}`,
                  el('div', { style: 'font-size:12px;color:#4A4A63;' }, relativeTime(item.updatedAt))
                )
              );
            })
          : [el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'No delivery activity yet.')])
      );
    }
  }
}
