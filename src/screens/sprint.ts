import {
  deleteDistraction,
  saveDistraction,
  saveExperiment,
  saveSprintSession,
  sendDirectMessage,
  sendTeamMessage,
  updateUserPreferences,
} from '../lib/localService';
import type { AppContext } from '../lib/shell';
import type * as T from '../types/progress';
import {
  avatarCircle,
  clearAndAppend,
  el,
  emptyState,
  formatRemaining,
  memberColor,
  notify,
  openDialog,
  promptDialog,
  relativeTime,
  tsMillis,
} from '../lib/ui';

type FocusMode = 'solo' | 'group' | 'adaptive';

interface ActiveTimerState {
  running: boolean;
  mode: FocusMode;
  kind: 'focus' | 'recovery';
  title: string;
  projectTitle: string;
  taskId?: string;
  targetMinutes: number;
  remainingSeconds: number;
  lastTickMs: number;
  distractions: number;
}

let activeMode: FocusMode = 'solo';
let tickInterval: ReturnType<typeof setInterval> | undefined;
let roomWs: WebSocket | null = null;
let roomKey = '';
let sharedRoomState: T.SprintRoomState | null = null;
let groupPeers: T.PeerCursor[] = [];
let lastCtx: AppContext | null = null;

function timerStorageKey(uid: string): string {
  return `progress-sprint-timer:${uid}`;
}

function loadTimer(uid: string): ActiveTimerState | null {
  try {
    const raw = localStorage.getItem(timerStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveTimerState;
    if (parsed.running && parsed.lastTickMs) {
      const elapsedSec = Math.max(0, Math.floor((Date.now() - parsed.lastTickMs) / 1000));
      parsed.remainingSeconds = Math.max(0, parsed.remainingSeconds - elapsedSec);
      parsed.lastTickMs = Date.now();
    }
    return parsed;
  } catch {
    return null;
  }
}

function saveTimer(uid: string, state: ActiveTimerState | null) {
  if (!state) localStorage.removeItem(timerStorageKey(uid));
  else localStorage.setItem(timerStorageKey(uid), JSON.stringify(state));
}

function ensureDefaultTimer(ctx: AppContext): ActiveTimerState {
  const existing = loadTimer(ctx.user.uid);
  if (existing) return existing;
  const openTasks = (ctx.snapshot.records || []).filter((r) => r.kind === 'task' && !r.done);
  const firstTask = openTasks[0];
  const proj = firstTask?.referenceId
    ? (ctx.snapshot.records || []).find((r) => r.id === firstTask.referenceId)?.title || 'Workspace'
    : 'Dashboard';
  const recovery = new URLSearchParams(location.search).has('recovery');
  const target = recovery ? 10 : firstTask?.estimateMinutes || 45;
  const init: ActiveTimerState = {
    running: false,
    mode: activeMode,
    kind: recovery ? 'recovery' : 'focus',
    title: recovery ? 'Recovery break' : firstTask?.title || 'Focus block',
    projectTitle: recovery ? 'Harbor' : proj,
    taskId: firstTask?.id,
    targetMinutes: target,
    remainingSeconds: target * 60,
    lastTickMs: Date.now(),
    distractions: 0,
  };
  saveTimer(ctx.user.uid, init);
  return init;
}

function ensureGroupSocket(ctx: AppContext, onState: () => void) {
  const key = `${ctx.spaceId}:sprint_lobby`;
  if (roomWs && roomKey === key && roomWs.readyState <= 1) return;
  try {
    roomWs?.close();
  } catch {}
  roomKey = key;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const sock = new WebSocket(`${proto}//${location.host}/ws`);
  roomWs = sock;
  sock.addEventListener('open', () => {
    sock.send(JSON.stringify({ type: 'auth', spaceId: ctx.spaceId, boardId: 'sprint_lobby' }));
  });
  sock.addEventListener('message', (event) => {
    try {
      const msg = JSON.parse(String(event.data));
      if (msg.type === 'presence:state') {
        groupPeers = msg.peers || [];
        onState();
      } else if (msg.type === 'sprint:state') {
        sharedRoomState = msg.sprint || null;
        onState();
      }
    } catch {}
  });
}

function renderTimerUi(card: HTMLElement, ctx: AppContext) {
  const state = ensureDefaultTimer(ctx);
  activeMode = state.mode || activeMode;

  const pillRow = card.querySelector<HTMLElement>(':scope > div:first-child > div:nth-child(2)');
  if (pillRow) {
    const modes: [FocusMode, string][] = [
      ['solo', 'Solo'],
      ['group', 'Group'],
      ['adaptive', 'Adaptive'],
    ];
    clearAndAppend(
      pillRow,
      ...modes.map(([m, label]) => {
        const active = activeMode === m;
        const p = el(
          'button',
          {
            type: 'button',
            style: `min-height:40px;box-sizing:border-box;padding:0 16px;border-radius:99px;border:2px solid #1B1B2F;background:${
              active ? '#FFD23F' : '#fff'
            };display:flex;align-items:center;gap:8px;font:600 14px Schibsted Grotesk,sans-serif;cursor:pointer;`,
          },
          label
        );
        p.onclick = () => {
          activeMode = m;
          const next = ensureDefaultTimer(ctx);
          next.mode = m;
          if (m === 'adaptive' && !next.running) {
            next.targetMinutes = Math.max(15, Math.min(35, next.targetMinutes));
            next.remainingSeconds = next.targetMinutes * 60;
          }
          saveTimer(ctx.user.uid, next);
          if (m === 'group') ensureGroupSocket(ctx, () => renderSprint(ctx));
          renderTimerUi(card, ctx);
        };
        return p;
      })
    );
  }

  const bodyRow = card.querySelector<HTMLElement>(':scope > div:nth-child(2)');
  if (!bodyRow) return;

  const ringWrap = bodyRow.children[0] as HTMLElement | undefined;
  const totalSec = Math.max(60, state.targetMinutes * 60);
  const progressRatio = Math.max(0, Math.min(1, (totalSec - state.remainingSeconds) / totalSec));
  const pct = Math.round(progressRatio * 100);
  const circumference = 2 * Math.PI * 84;
  const dashOffset = Math.round(circumference * (1 - progressRatio));

  if (ringWrap) {
    const progressCircle = ringWrap.querySelector<SVGCircleElement>('svg circle:nth-child(4)');
    if (progressCircle) {
      progressCircle.setAttribute('stroke-dasharray', `${Math.round(circumference)} ${Math.round(circumference)}`);
      progressCircle.setAttribute('stroke-dashoffset', String(dashOffset));
    }
    const clockDiv = ringWrap.querySelector<HTMLElement>(':scope > div > div:first-child');
    const subDiv = ringWrap.querySelector<HTMLElement>(':scope > div > div:nth-child(2)');
    if (clockDiv) clockDiv.textContent = formatRemaining(state.remainingSeconds * 1000);
    if (subDiv) subDiv.textContent = `of ${state.targetMinutes} min`;
  }

  const infoCol = bodyRow.children[1] as HTMLElement | undefined;
  if (infoCol) {
    const titleEl = infoCol.children[0] as HTMLElement | undefined;
    const subEl = infoCol.children[1] as HTMLElement | undefined;
    const barTrack = infoCol.children[2] as HTMLElement | undefined;
    const btnRow = infoCol.children[3] as HTMLElement | undefined;

    if (titleEl) {
      titleEl.textContent = state.title;
      titleEl.style.cursor = 'pointer';
      titleEl.title = 'Click to switch task or duration';
      titleEl.onclick = () => openStartSessionModal(ctx);
    }
    if (subEl) {
      subEl.textContent = `${state.mode === 'group' ? 'Group room' : state.kind === 'recovery' ? 'Recovery' : 'Ship'} · ${
        state.projectTitle
      } · planned ${state.targetMinutes} min${
        sharedRoomState && state.mode === 'group' ? ` · ${sharedRoomState.startedBy} active` : ''
      }`;
    }
    if (barTrack) {
      const fill = barTrack.querySelector<HTMLElement>(':scope > div > div');
      const pctEl = barTrack.querySelector<HTMLElement>('span');
      if (fill) fill.style.width = `${pct}%`;
      if (pctEl) pctEl.textContent = `${pct}%`;
    }
    if (btnRow) {
      const pauseBtn = btnRow.children[0] as HTMLButtonElement | undefined;
      const finishBtn = btnRow.children[1] as HTMLButtonElement | undefined;
      if (pauseBtn) {
        pauseBtn.textContent = state.running ? 'Pause' : state.remainingSeconds < totalSec ? 'Resume' : 'Start';
        pauseBtn.onclick = () => {
          const cur = ensureDefaultTimer(ctx);
          cur.running = !cur.running;
          cur.lastTickMs = Date.now();
          saveTimer(ctx.user.uid, cur);
          if (cur.running && cur.mode === 'group' && roomWs?.readyState === 1) {
            roomWs.send(
              JSON.stringify({
                type: 'sprint:start',
                title: cur.title,
                targetMinutes: cur.targetMinutes,
              })
            );
          }
          renderTimerUi(card, ctx);
        };
      }
      if (finishBtn) {
        finishBtn.onclick = () => finishCurrentSession(ctx, card);
      }
    }
  }
}

async function finishCurrentSession(ctx: AppContext, card: HTMLElement) {
  const cur = ensureDefaultTimer(ctx);
  const elapsedSeconds = Math.max(60, cur.targetMinutes * 60 - cur.remainingSeconds);
  openDialog('Finish focus session', (close, container) => {
    const ratingSelect = el(
      'select',
      { class: 'p-select' },
      el('option', { value: '4.5' }, '4.5 · Deep focus'),
      el('option', { value: '4.0', selected: 'selected' }, '4.0 · Steady'),
      el('option', { value: '3.2' }, '3.2 · Interrupted'),
      el('option', { value: '2.5' }, '2.5 · Tough session')
    );
    const distInput = el('input', {
      type: 'number',
      min: '0',
      max: '50',
      class: 'p-input',
      value: String(cur.distractions || 0),
    });
    const info = el(
      'p',
      { style: 'margin:0;color:#4A4A63;font-size:14px;' },
      `${cur.title} · ${Math.round(elapsedSeconds / 60)} min logged (planned ${cur.targetMinutes} min)`
    );
    const saveBtn = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Save session');
    const resetBtn = el('button', { type: 'button', class: 'p-btn' }, 'Discard & reset');
    resetBtn.onclick = () => {
      saveTimer(ctx.user.uid, null);
      close();
      renderTimerUi(card, ctx);
    };
    saveBtn.onclick = async () => {
      saveBtn.disabled = true;
      try {
        await saveSprintSession(
          ctx.user.uid,
          ctx.spaceId,
          cur.kind,
          cur.title,
          elapsedSeconds,
          cur.targetMinutes,
          {
            projectTitle: cur.projectTitle,
            taskId: cur.taskId,
            mode: cur.mode,
            rating: Number(ratingSelect.value),
            distractions: Number(distInput.value || 0),
          }
        );
        if (cur.mode === 'group' && roomWs?.readyState === 1) {
          roomWs.send(JSON.stringify({ type: 'sprint:stop' }));
        }
        saveTimer(ctx.user.uid, null);
        close();
        notify('Session recorded to Sprint history and Lantern', 'success');
        await ctx.reload();
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to save session.', 'error');
        saveBtn.disabled = false;
      }
    };
    container.append(
      info,
      el('div', { class: 'p-field' }, el('label', {}, 'Focus rating'), ratingSelect),
      el('div', { class: 'p-field' }, el('label', {}, 'Distractions'), distInput),
      el('div', { class: 'p-dialog-actions' }, resetBtn, saveBtn)
    );
  });
}

function openStartSessionModal(ctx: AppContext) {
  const tasks = (ctx.snapshot.records || []).filter((r) => r.kind === 'task' && !r.done);
  const taskOptions: [string, string][] = [
    ...tasks.map((t) => [t.id, `${t.title} (${t.estimateMinutes || 45}m)`] as [string, string]),
    ['custom', 'Custom focus block'],
  ];
  promptDialog({
    title: 'Start focus session',
    submitLabel: 'Start timer',
    fields: [
      { name: 'taskChoice', label: 'Task from Ship', type: 'select', options: taskOptions, value: tasks[0]?.id || 'custom' },
      { name: 'customTitle', label: 'Session title (if custom or override)', placeholder: tasks[0]?.title || 'Focus block' },
      { name: 'minutes', label: 'Planned minutes', type: 'number', value: String(tasks[0]?.estimateMinutes || 45) },
      {
        name: 'mode',
        label: 'Session mode',
        type: 'select',
        value: activeMode,
        options: [
          ['solo', 'Solo'],
          ['group', 'Group shared room'],
          ['adaptive', 'Adaptive'],
        ],
      },
    ],
    onSubmit: (vals, close) => {
      const picked = tasks.find((t) => t.id === vals.taskChoice);
      const mins = Math.max(5, Math.min(180, Number(vals.minutes || picked?.estimateMinutes || 25)));
      const proj = picked?.referenceId
        ? (ctx.snapshot.records || []).find((r) => r.id === picked.referenceId)?.title || 'Ship'
        : 'Workspace';
      const title = vals.customTitle.trim() || picked?.title || 'Focus block';
      const mode = (vals.mode as FocusMode) || 'solo';
      activeMode = mode;
      saveTimer(ctx.user.uid, {
        running: true,
        mode,
        kind: 'focus',
        title,
        projectTitle: proj,
        taskId: picked?.id,
        targetMinutes: mins,
        remainingSeconds: mins * 60,
        lastTickMs: Date.now(),
        distractions: 0,
      });
      if (mode === 'group') {
        ensureGroupSocket(ctx, () => renderSprint(ctx));
        if (roomWs?.readyState === 1) {
          roomWs.send(JSON.stringify({ type: 'sprint:start', title, targetMinutes: mins }));
        }
      }
      close();
      renderSprint(ctx);
      notify(`Started ${mins}m focus on "${title}"`, 'success');
    },
  });
}

function renderPlanVsActualSvg(svg: SVGSVGElement, sessions: T.SprintSession[]) {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const recent = [...sessions].slice(0, 5).reverse();
  const pointsPlanned: string[] = [];
  const pointsActual: string[] = [];
  const dots: [number, number][] = [];

  for (let i = 0; i < 5; i++) {
    const x = 60 + i * 70;
    const sess = recent[i];
    const plannedM = sess ? sess.targetMinutes || 30 : 0;
    const actualM = sess ? Math.round((sess.durationSeconds || 0) / 60) : 0;
    const yPlan = 160 - Math.min(130, Math.round((plannedM / 180) * 130));
    const yAct = 160 - Math.min(130, Math.round((actualM / 180) * 130));
    pointsPlanned.push(`${x},${yPlan}`);
    pointsActual.push(`${x},${yAct}`);
    dots.push([x, yAct]);
  }

  const polylines = svg.querySelectorAll('polyline');
  if (polylines[0]) polylines[0].setAttribute('points', pointsPlanned.join(' '));
  if (polylines[1]) polylines[1].setAttribute('points', pointsActual.join(' '));
  const circles = svg.querySelectorAll('circle');
  dots.forEach(([x, y], idx) => {
    if (circles[idx]) {
      circles[idx].setAttribute('cx', String(x));
      circles[idx].setAttribute('cy', String(y));
    }
  });
  void days;
}

export function renderSprint(ctx: AppContext) {
  lastCtx = ctx;
  const main = document.getElementById('m');
  const aside = document.getElementById('a');
  if (!main || !aside) return;

  if (activeMode === 'group') {
    ensureGroupSocket(ctx, () => {
      if (lastCtx) renderSprint(lastCtx);
    });
  }

  const sessions = (ctx.snapshot.sprints || []).slice().sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
  const records = ctx.snapshot.records || [];
  const tasks = records.filter((r) => r.kind === 'task');
  const projects = records.filter((r) => r.kind === 'project');
  const blockers = records.filter((r) => r.kind === 'blocker' && !r.done);
  const distractions = ctx.snapshot.distractions || [];
  const experiments = ctx.snapshot.experiments || [];
  const sprintRooms = records.filter((r) => r.kind === 'sprint_room');

  // 1. Hero Controls
  const hero = main.children[0] as HTMLElement | undefined;
  if (hero) {
    const btns = [...hero.querySelectorAll<HTMLButtonElement>('button')];
    const startBtn = btns.find((b) => b.textContent?.includes('Start a session'));
    const inviteBtn = btns.find((b) => b.textContent?.includes('Invite the team'));
    const planBtn = btns.find((b) => b.textContent?.includes('Plan the day'));
    if (startBtn) startBtn.onclick = () => openStartSessionModal(ctx);
    if (inviteBtn) {
      inviteBtn.onclick = () => {
        activeMode = 'group';
        const cur = ensureDefaultTimer(ctx);
        cur.mode = 'group';
        saveTimer(ctx.user.uid, cur);
        ensureGroupSocket(ctx, () => renderSprint(ctx));
        renderSprint(ctx);
        notify('Joined shared Group focus room', 'info');
      };
    }
    if (planBtn) {
      planBtn.onclick = () => {
        const myOpen = tasks.filter((t) => !t.done);
        openDialog("Today's focus plan", (close, container) => {
          if (!myOpen.length) {
            container.append(emptyState('No open Ship tasks', 'Create tasks in Ship to pull them into Sprint.', 'Open Ship', () => (location.href = '/ship.html')));
            return;
          }
          for (const t of myOpen.slice(0, 8)) {
            const pTitle = projects.find((p) => p.id === t.referenceId)?.title || 'Ship';
            const row = el(
              'div',
              { style: 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:2px solid #1B1B2F;border-radius:12px;' },
              el('div', {}, el('b', {}, t.title), el('div', { style: 'font-size:12px;color:#4A4A63;' }, `${pTitle} · ${t.estimateMinutes || 45}m`)),
              (() => {
                const b = el('button', { type: 'button', class: 'p-btn p-btn-sm p-btn-primary' }, 'Focus');
                b.onclick = () => {
                  saveTimer(ctx.user.uid, {
                    running: true,
                    mode: activeMode,
                    kind: 'focus',
                    title: t.title,
                    projectTitle: pTitle,
                    taskId: t.id,
                    targetMinutes: t.estimateMinutes || 45,
                    remainingSeconds: (t.estimateMinutes || 45) * 60,
                    lastTickMs: Date.now(),
                    distractions: 0,
                  });
                  close();
                  renderSprint(ctx);
                };
                return b;
              })()
            );
            container.append(row);
          }
        });
      };
    }
  }

  // 2. KPI Strip
  const kpiStrip = main.children[1] as HTMLElement | undefined;
  if (kpiStrip) {
    const totalSec = sessions.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);
    const totalMin = Math.round(totalSec / 60);
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    const focusLabel = totalMin > 0 ? (hours ? `${hours}h ${String(mins).padStart(2, '0')}` : `${mins}m`) : '0m';
    const curTimer = loadTimer(ctx.user.uid);
    const runningCount = curTimer?.running ? 1 : 0;

    const plannedSum = sessions.reduce((s, x) => s + (x.targetMinutes || 25), 0);
    const actualSum = sessions.reduce((s, x) => s + Math.round((x.durationSeconds || 0) / 60), 0);
    const accuracy =
      sessions.length && plannedSum
        ? Math.max(0, Math.min(100, Math.round(100 - (Math.abs(plannedSum - actualSum) / plannedSum) * 100)))
        : 0;

    const uniqueDays = new Set(sessions.map((s) => new Date(tsMillis(s.createdAt) || Date.now()).toDateString())).size;
    const vals = [
      { n: focusLabel, sub: 'of 4h planned' },
      { n: String(sessions.length), sub: runningCount ? `${runningCount} running` : 'Sessions logged' },
      { n: `${accuracy}%`, sub: sessions.length ? 'Planned vs actual' : 'Log a session' },
      { n: `${uniqueDays} day${uniqueDays === 1 ? '' : 's'}`, sub: sessions.length ? `Recorded: ${uniqueDays}` : 'Start today' },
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

  // 3. Focus Timer & Plan vs Actual Grid
  const topGrid = main.children[2] as HTMLElement | undefined;
  if (topGrid) {
    const focusCard = topGrid.children[0] as HTMLElement | undefined;
    if (focusCard) {
      renderTimerUi(focusCard, ctx);
      if (tickInterval) clearInterval(tickInterval);
      tickInterval = setInterval(() => {
        if (!lastCtx) return;
        const st = loadTimer(lastCtx.user.uid);
        if (!st || !st.running) return;
        const now = Date.now();
        const dt = Math.floor((now - st.lastTickMs) / 1000);
        if (dt >= 1) {
          st.remainingSeconds = Math.max(0, st.remainingSeconds - dt);
          st.lastTickMs = now;
          saveTimer(lastCtx.user.uid, st);
          renderTimerUi(focusCard, lastCtx);
        }
      }, 1000);
    }

    const chartCard = topGrid.children[1] as HTMLElement | undefined;
    const svg = chartCard?.querySelector<SVGSVGElement>('svg');
    if (svg) renderPlanVsActualSvg(svg, sessions);
  }

  // 4. Today's sessions table
  const sessionsCard = main.children[3] as HTMLElement | undefined;
  if (sessionsCard) {
    const tableBox = sessionsCard.querySelector<HTMLElement>(':scope > div:nth-child(2)');
    if (tableBox) {
      const headRow = tableBox.children[0];
      const upcoming = tasks.filter((t) => !t.done).slice(0, 3);
      const rows: HTMLElement[] = [];

      for (const s of sessions.slice(0, 5)) {
        const actualM = Math.max(1, Math.round((s.durationSeconds || 0) / 60));
        const distCount = s.distractions ?? 0;
        const badgeBg = s.completed ? '#4ECDC4' : '#FFD23F';
        rows.push(
          el(
            'div',
            {
              style:
                'display:grid;grid-template-columns:1.8fr 1.1fr .9fr .9fr 1fr 1fr;gap:12px;padding:11px 16px;align-items:center;font-size:14.5px;border-top:2px dashed #E5D9C3;',
            },
            el('div', { style: 'min-width:0;' }, el('b', {}, s.title)),
            el('div', { style: 'min-width:0;' }, s.projectTitle || (s.kind === 'recovery' ? 'Harbor' : 'Workspace')),
            el('div', { style: 'min-width:0;' }, `${s.targetMinutes || 25} min`),
            el('div', { style: 'min-width:0;' }, `${actualM} min`),
            el('div', { style: 'min-width:0;' }, String(distCount)),
            el(
              'div',
              { style: 'min-width:0;' },
              el(
                'span',
                {
                  style: `font-size:13px;font-weight:600;padding:4px 12px;border-radius:99px;background:${badgeBg};border:1.5px solid #1B1B2F;white-space:nowrap;`,
                },
                s.completed ? 'Complete' : 'Logged'
              )
            )
          )
        );
      }

      for (const t of upcoming) {
        const proj = projects.find((p) => p.id === t.referenceId)?.title || 'Ship';
        const isQueued = t.meta?.status === 'Blocked';
        const row = el(
          'div',
          {
            style:
              'display:grid;grid-template-columns:1.8fr 1.1fr .9fr .9fr 1fr 1fr;gap:12px;padding:11px 16px;align-items:center;font-size:14.5px;border-top:2px dashed #E5D9C3;cursor:pointer;',
          },
          el('div', { style: 'min-width:0;' }, el('b', {}, t.title)),
          el('div', { style: 'min-width:0;' }, proj),
          el('div', { style: 'min-width:0;' }, `${t.estimateMinutes || 45} min`),
          el('div', { style: 'min-width:0;' }, '—'),
          el('div', { style: 'min-width:0;' }, '—'),
          el(
            'div',
            { style: 'min-width:0;' },
            el(
              'span',
              {
                style: `font-size:13px;font-weight:600;padding:4px 12px;border-radius:99px;background:${
                  isQueued ? '#FFB3CB' : '#fff'
                };border:1.5px solid #1B1B2F;white-space:nowrap;`,
              },
              isQueued ? 'Blocked' : 'Queued'
            )
          )
        );
        row.onclick = () => {
          saveTimer(ctx.user.uid, {
            running: true,
            mode: activeMode,
            kind: 'focus',
            title: t.title,
            projectTitle: proj,
            taskId: t.id,
            targetMinutes: t.estimateMinutes || 45,
            remainingSeconds: (t.estimateMinutes || 45) * 60,
            lastTickMs: Date.now(),
            distractions: 0,
          });
          renderSprint(ctx);
          notify(`Focusing on ${t.title}`, 'info');
        };
        rows.push(row);
      }

      if (!rows.length) {
        clearAndAppend(
          tableBox,
          headRow,
          el(
            'div',
            { style: 'padding:14px;' },
            emptyState('No sessions recorded yet', 'Start the timer above or select a task from Ship.', 'Start a session', () => openStartSessionModal(ctx))
          )
        );
      } else {
        clearAndAppend(tableBox, headRow, ...rows);
      }
    }
  }

  // 5. Bottom Grid: Distraction Journal & Experiment
  const bottomGrid = main.children[4] as HTMLElement | undefined;
  if (bottomGrid) {
    const distCard = bottomGrid.children[0] as HTMLElement | undefined;
    if (distCard) {
      const list = distCard.querySelector<HTMLElement>(':scope > div:nth-child(2)');
      const hint = distCard.querySelector<HTMLElement>(':scope > div:nth-child(3)');
      if (list) {
        clearAndAppend(
          list,
          ...(distractions.length
            ? distractions.slice(0, 4).map((d, idx) => {
                const row = el(
                  'div',
                  {
                    style:
                      'display:flex;align-items:center;gap:12px;padding:10px 14px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;cursor:pointer;',
                  },
                  el('span', {
                    style: `width:12px;height:12px;flex:none;border-radius:50%;background:${
                      idx % 2 === 0 ? '#FF6B9D' : '#FF9F45'
                    };border:2px solid #1B1B2F;`,
                  }),
                  el(
                    'div',
                    { style: 'flex:1;font-weight:600;font-size:15px;' },
                    d.title,
                    el('div', { style: 'font-weight:400;font-size:13px;color:#4A4A63;' }, d.text || 'Confirmed by you')
                  )
                );
                row.onclick = () => {
                  promptDialog({
                    title: 'Edit distraction',
                    fields: [
                      { name: 'title', label: 'What pulled you away?', value: d.title },
                      { name: 'text', label: 'Note', value: d.text },
                    ],
                    onSubmit: async (vals, close) => {
                      await saveDistraction(ctx.user.uid, vals.title.trim() || d.title, vals.text.trim(), d.id);
                      close();
                      await ctx.reload();
                    },
                    extraButton: {
                      label: 'Remove',
                      onClick: async (close) => {
                        await deleteDistraction(ctx.user.uid, d.id);
                        close();
                        await ctx.reload();
                      },
                    },
                  });
                };
                return row;
              })
            : [el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'No distractions logged today.')])
        );
      }
      if (hint) {
        hint.style.cursor = 'pointer';
        hint.style.textDecoration = 'underline';
        hint.textContent = '+ Tap to log what pulled you away (entries are private to you).';
        hint.onclick = () => {
          promptDialog({
            title: 'Log distraction',
            submitLabel: 'Save entry',
            fields: [
              { name: 'title', label: 'What interrupted focus?', placeholder: 'e.g. Chat pings x2' },
              { name: 'text', label: 'Context (optional)', value: `${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · confirmed by you` },
            ],
            onSubmit: async (vals, close) => {
              if (!vals.title.trim()) throw new Error('Enter what pulled you away.');
              await saveDistraction(ctx.user.uid, vals.title.trim(), vals.text.trim());
              const cur = loadTimer(ctx.user.uid);
              if (cur && cur.running) {
                cur.distractions += 1;
                saveTimer(ctx.user.uid, cur);
              }
              close();
              await ctx.reload();
            },
          });
        };
      }
    }

    const expCard = bottomGrid.children[1] as HTMLElement | undefined;
    if (expCard) {
      const topExp = experiments.find((e) => !e.done) || experiments[0];
      const titleDiv = expCard.children[0] as HTMLElement | undefined;
      const barRow = expCard.children[1] as HTMLElement | undefined;
      const descDiv = expCard.children[2] as HTMLElement | undefined;
      expCard.style.cursor = 'pointer';
      if (topExp) {
        const prog = topExp.progress ?? (topExp.done ? 100 : 0);
        if (titleDiv) titleDiv.textContent = `Experiment: ${topExp.title}`;
        if (barRow) {
          const fill = barRow.querySelector<HTMLElement>(':scope > div > div');
          const pct = barRow.querySelector<HTMLElement>('span');
          if (fill) fill.style.width = `${prog}%`;
          if (pct) pct.textContent = `${prog}%`;
        }
        if (descDiv) descDiv.textContent = topExp.text || 'Result lands in Lantern.';
        expCard.onclick = () => {
          promptDialog({
            title: topExp.title,
            submitLabel: 'Update experiment',
            fields: [
              { name: 'progress', label: 'Progress (%)', type: 'number', value: String(prog) },
              { name: 'text', label: 'Notes', type: 'textarea', value: topExp.text },
            ],
            onSubmit: async (vals, close) => {
              const nextProg = Math.max(0, Math.min(100, Number(vals.progress || 0)));
              await saveExperiment(ctx.user.uid, topExp.title, vals.text, nextProg >= 100, topExp.id, {
                progress: nextProg,
                rating: topExp.rating,
                baselineRating: topExp.baselineRating,
              });
              close();
              await ctx.reload();
            },
          });
        };
      } else {
        if (titleDiv) titleDiv.textContent = 'No active experiment';
        if (barRow) {
          const fill = barRow.querySelector<HTMLElement>(':scope > div > div');
          const pct = barRow.querySelector<HTMLElement>('span');
          if (fill) fill.style.width = '0%';
          if (pct) pct.textContent = '0%';
        }
        if (descDiv) descDiv.textContent = 'Start a focus or estimation experiment from Lantern or click here.';
        expCard.onclick = () => (location.href = '/lantern.html');
      }
    }
  }

  // 6. Aside Sidebar
  const aChildren = [...aside.children] as HTMLElement[];
  // a[0]: Blocker assistant
  if (aChildren[0]) {
    const p = aChildren[0].querySelector('p');
    const btn = aChildren[0].querySelector('button');
    const firstBlocker = blockers[0];
    if (firstBlocker) {
      const targetMember =
        ctx.members.find((m) => m.uid === firstBlocker.assigneeId) ||
        ctx.members.find((m) => m.uid !== ctx.user.uid) ||
        ctx.members[0];
      if (p) p.textContent = `${firstBlocker.title} ${firstBlocker.text || ''}`.trim();
      if (btn) {
        btn.textContent = targetMember ? `Message ${targetMember.displayName}` : 'Resolve in Ship';
        btn.onclick = () => {
          if (targetMember && targetMember.uid !== ctx.user.uid && !ctx.space?.personal) {
            promptDialog({
              title: `Message ${targetMember.displayName}`,
              submitLabel: 'Send message',
              fields: [{ name: 'text', label: 'Message', type: 'textarea', value: `Checking in on "${firstBlocker.title}" — have 10 minutes before focus?` }],
              onSubmit: async (vals, close) => {
                await sendDirectMessage(ctx.spaceId, targetMember.uid, ctx.profile, vals.text);
                close();
                notify(`Sent message to ${targetMember.displayName}`, 'success');
              },
            });
          } else {
            location.href = '/ship.html';
          }
        };
      }
    } else {
      if (p) p.textContent = 'No open blockers in this workspace right now. Smooth sailing.';
      if (btn) {
        btn.textContent = 'View Ship board';
        btn.onclick = () => (location.href = '/ship.html');
      }
    }
  }

  // a[1]: Team in focus
  if (aChildren[1]) {
    const list = aChildren[1].children[1] as HTMLElement | undefined;
    if (list) {
      const items: HTMLElement[] = [];
      for (const room of sprintRooms.slice(0, 4)) {
        const mIdx = ctx.members.findIndex((m) => m.uid === room.authorId);
        const col = memberColor(room.authorId, ctx.members, Math.max(0, mIdx));
        const mem = ctx.members.find((m) => m.uid === room.authorId);
        items.push(
          el(
            'div',
            { style: 'display:flex;gap:10px;align-items:flex-start;' },
            avatarCircle(mem?.initials || room.authorName.slice(0, 1), col, 30),
            el(
              'div',
              { style: 'flex:1;font-size:14px;line-height:1.4;' },
              el('b', {}, room.authorName || 'Teammate'),
              el('div', { style: 'font-size:12px;color:#4A4A63;' }, String(room.meta?.statusText || room.title))
            ),
            room.text ? el('span', { style: 'font-size:12px;color:#4A4A63;' }, room.text) : null
          )
        );
      }
      for (const peer of groupPeers) {
        if (peer.uid === ctx.user.uid) continue;
        items.push(
          el(
            'div',
            { style: 'display:flex;gap:10px;align-items:flex-start;' },
            avatarCircle(peer.initials, peer.color, 30),
            el(
              'div',
              { style: 'flex:1;font-size:14px;line-height:1.4;' },
              el('b', {}, peer.name),
              el('div', { style: 'font-size:12px;color:#1E9E6A;' }, 'In Group focus room')
            )
          )
        );
      }
      clearAndAppend(
        list,
        ...(items.length ? items : [el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'No teammates currently in a live focus room.')])
      );
    }
  }

  // a[2]: Smart reminders
  if (aChildren[2]) {
    const list = aChildren[2].children[1] as HTMLElement | undefined;
    if (list) {
      const open = tasks.filter((t) => !t.done).slice(0, 3);
      const colors = ['#FFD23F', '#4ECDC4', '#FF9F45'];
      clearAndAppend(
        list,
        ...(open.length
          ? open.map((t, i) =>
              el(
                'div',
                { style: 'display:flex;align-items:center;gap:12px;padding:10px 14px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;' },
                el('span', { style: `width:12px;height:12px;flex:none;border-radius:50%;background:${colors[i % 3]};border:2px solid #1B1B2F;` }),
                el(
                  'div',
                  { style: 'flex:1;font-weight:600;font-size:15px;' },
                  t.title,
                  el('div', { style: 'font-weight:400;font-size:13px;color:#4A4A63;' }, t.dueDate ? `Due ${t.dueDate}` : `${t.estimateMinutes || 30}m planned`)
                )
              )
            )
          : [el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'No upcoming reminders.')])
      );
    }
  }

  // a[3]: Accountability toggle
  if (aChildren[3]) {
    const switchRow = aChildren[3].children[2] as HTMLElement | undefined;
    const toggle = switchRow?.querySelector<HTMLElement>(':scope > span:first-child');
    const on = ctx.profile.preferences?.accountabilitySharePlan ?? true;
    const paintToggle = (val: boolean) => {
      if (!toggle) return;
      toggle.style.background = val ? '#4ECDC4' : '#fff';
      toggle.style.justifyContent = val ? 'flex-end' : 'flex-start';
      toggle.style.cursor = 'pointer';
    };
    paintToggle(on);
    if (toggle) {
      toggle.onclick = async () => {
        const next = !(ctx.profile.preferences?.accountabilitySharePlan ?? true);
        paintToggle(next);
        try {
          await updateUserPreferences(ctx.user.uid, { accountabilitySharePlan: next }, ctx.spaceId);
          if (next && !ctx.space?.personal && ctx.writable) {
            const cur = loadTimer(ctx.user.uid);
            await sendTeamMessage(ctx.spaceId, 'general', ctx.profile, `Shared focus plan: ${cur?.title || 'Focus block'}`);
          }
          notify(next ? 'Focus plan visible to teammates' : 'Focus plan kept private', 'info');
          await ctx.reload();
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Unable to update preference.', 'error');
        }
      };
    }
  }

  // a[4]: Recent activity
  if (aChildren[4]) {
    const list = aChildren[4].children[1] as HTMLElement | undefined;
    if (list) {
      const recent = [
        ...sessions.slice(0, 2).map((s) => ({
          name: ctx.profile.displayName,
          initials: ctx.profile.initials,
          color: ctx.profile.accentColor,
          action: `finished a ${Math.max(1, Math.round((s.durationSeconds || 0) / 60))} min session`,
          ts: tsMillis(s.createdAt),
        })),
        ...sprintRooms.slice(0, 2).map((r, i) => ({
          name: r.authorName,
          initials: r.authorName.slice(0, 1).toUpperCase(),
          color: memberColor(r.authorId, ctx.members, i),
          action: `active in focus (${r.title})`,
          ts: tsMillis(r.updatedAt),
        })),
      ];
      clearAndAppend(
        list,
        ...(recent.length
          ? recent.map((item) =>
              el(
                'div',
                { style: 'display:flex;gap:10px;align-items:flex-start;' },
                avatarCircle(item.initials, item.color, 30),
                el(
                  'div',
                  { style: 'flex:1;font-size:14px;line-height:1.4;' },
                  el('b', {}, item.name),
                  ' ',
                  item.action,
                  el('div', { style: 'font-size:12px;color:#4A4A63;' }, relativeTime(item.ts))
                )
              )
            )
          : [el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'No sprint activity yet.')])
      );
    }
  }
}
