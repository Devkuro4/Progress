import {
  deleteExperiment,
  saveExperiment,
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

function openExperimentModal(ctx: AppContext, existing?: T.ExperimentEntry, presetTitle = '', presetText = '') {
  promptDialog({
    title: existing ? `Experiment: ${existing.title}` : 'Start an experiment',
    submitLabel: existing ? 'Save experiment' : 'Start experiment',
    fields: [
      { name: 'title', label: 'Experiment title', value: existing?.title || presetTitle, placeholder: 'e.g. Pomodoro 50/10' },
      { name: 'text', label: 'Hypothesis & metric', type: 'textarea', value: existing?.text || presetText, placeholder: 'What are we testing and how will we measure?' },
      { name: 'progress', label: 'Progress (%)', type: 'number', value: String(existing?.progress ?? 0) },
      { name: 'rating', label: 'Focus rating (optional, 1-5)', value: existing?.rating ? String(existing.rating) : '' },
    ],
    onSubmit: async (vals, close) => {
      if (!vals.title.trim()) throw new Error('Enter an experiment title.');
      const prog = Math.max(0, Math.min(100, Number(vals.progress || 0)));
      const ratingNum = vals.rating.trim() ? Number(vals.rating.trim()) : undefined;
      await saveExperiment(ctx.user.uid, vals.title.trim(), vals.text.trim(), prog >= 100, existing?.id, {
        progress: prog,
        rating: Number.isFinite(ratingNum) ? ratingNum : undefined,
        baselineRating: existing?.baselineRating ?? 3.6,
      });
      close();
      await ctx.reload();
      notify(existing ? 'Experiment updated' : 'Experiment started', 'success');
    },
    extraButton: existing
      ? {
          label: 'Delete',
          onClick: async (close) => {
            await deleteExperiment(ctx.user.uid, existing.id);
            close();
            await ctx.reload();
          },
        }
      : undefined,
  });
}

function openRetroModal(ctx: AppContext, existing?: T.WorkspaceRecord) {
  if (!ctx.writable) return;
  promptDialog({
    title: existing ? 'Edit retrospective note' : 'Team retrospective',
    submitLabel: 'Save note',
    fields: [
      { name: 'title', label: 'Sprint / topic', value: existing?.title || 'Sprint retrospective' },
      { name: 'text', label: 'Keep / Change / Action', type: 'textarea', value: existing?.text || 'Keep short stand-ups. Change handovers earlier.' },
      { name: 'explanation', label: 'Confirmed explanation (optional)', type: 'textarea', value: String(existing?.meta?.explanation || '') },
    ],
    onSubmit: async (vals, close) => {
      await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
        id: existing?.id,
        kind: 'retrospective',
        title: vals.title.trim() || 'Retrospective',
        text: vals.text.trim(),
        meta: {
          ...(existing?.meta || {}),
          tag: 'RETROSPECTIVE',
          badge: existing?.meta?.badge || 'Confirmed',
          explanation: vals.explanation.trim(),
          confirmed: Boolean(vals.explanation.trim()),
        },
      });
      close();
      await ctx.reload();
      notify('Retrospective saved', 'success');
    },
  });
}

function renderFocusTrendSvg(svg: SVGSVGElement, sessions: T.SprintSession[]) {
  const rated = [...sessions].filter((s) => typeof s.rating === 'number' && s.rating! > 0).slice(0, 8).reverse();
  const baseLine = rated.length ? rated.map((s) => s.rating!) : [];
  const xs = [60, 108, 156, 204, 252, 300, 348, 396];
  const yForRating = (r: number) => Math.round(160 - (Math.max(0, Math.min(5, r)) / 5) * 130);

  const youPts: string[] = [];
  const teamPts: string[] = [];
  const circles = svg.querySelectorAll('circle');
  xs.forEach((x, idx) => {
    const val = baseLine.length ? baseLine[Math.min(idx, baseLine.length - 1)] : 0;
    const y = yForRating(val);
    youPts.push(`${x},${y}`);
    teamPts.push(`${x},${Math.min(160, y + (val > 0 ? 12 : 0))}`);
    if (circles[idx]) {
      circles[idx].setAttribute('cx', String(x));
      circles[idx].setAttribute('cy', String(y));
    }
  });
  const polylines = svg.querySelectorAll('polyline');
  if (polylines[0]) polylines[0].setAttribute('points', teamPts.join(' '));
  if (polylines[1]) polylines[1].setAttribute('points', youPts.join(' '));
}

export function renderLantern(ctx: AppContext) {
  const main = document.getElementById('m');
  const aside = document.getElementById('a');
  if (!main || !aside) return;

  const sessions = ctx.snapshot.sprints || [];
  const experiments = ctx.snapshot.experiments || [];
  const records = ctx.snapshot.records || [];
  const retros = records.filter((r) => r.kind === 'retrospective');
  const blockersResolved = records.filter((r) => r.kind === 'blocker' && r.done);
  const openBlockers = records.filter((r) => r.kind === 'blocker' && !r.done);
  const habits = records.filter((r) => r.kind === 'habit');

  const ratedSessions = sessions.filter((s) => typeof s.rating === 'number' && s.rating! > 0);
  const avgRating = ratedSessions.length
    ? (ratedSessions.reduce((s, x) => s + (x.rating || 0), 0) / ratedSessions.length).toFixed(1)
    : '—';

  const plannedTotal = sessions.reduce((s, x) => s + (x.targetMinutes || 25), 0);
  const actualTotal = sessions.reduce((s, x) => s + Math.round((x.durationSeconds || 0) / 60), 0);
  const accuracy =
    sessions.length && plannedTotal
      ? Math.max(0, Math.min(100, Math.round(100 - (Math.abs(plannedTotal - actualTotal) / plannedTotal) * 100)))
      : 0;

  // 1. Hero Controls
  const hero = main.children[0] as HTMLElement | undefined;
  if (hero) {
    const btns = [...hero.querySelectorAll<HTMLButtonElement>('button')];
    const expBtn = btns.find((b) => b.textContent?.includes('Start an experiment'));
    const retroBtn = btns.find((b) => b.textContent?.includes('Team retrospective'));
    const insightsBtn = btns.find((b) => b.textContent?.includes('Weekly insights'));
    if (expBtn) expBtn.onclick = () => openExperimentModal(ctx);
    if (retroBtn) {
      retroBtn.disabled = !ctx.writable;
      retroBtn.onclick = () => openRetroModal(ctx);
    }
    if (insightsBtn) {
      insightsBtn.onclick = () => {
        openDialog('Weekly insights digest', (close, container) => {
          container.append(
            el('div', { style: 'font-weight:700;' }, `Focus rating: ${avgRating} · Estimate accuracy: ${accuracy}%`),
            el('p', { style: 'margin:0;color:#4A4A63;font-size:14px;' }, `Based on ${sessions.length} recorded focus sessions, ${blockersResolved.length} resolved blockers, and ${experiments.length} experiments.`),
            ...retros.slice(0, 3).map((r) => el('div', { style: 'padding:10px;border:2px solid #1B1B2F;border-radius:10px;' }, el('b', {}, r.title), el('div', { style: 'font-size:13px;color:#4A4A63;' }, r.text))),
            (() => {
              const ok = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Close');
              ok.onclick = close;
              return ok;
            })()
          );
        });
      };
    }
  }

  // 2. KPI Strip
  const kpiStrip = main.children[1] as HTMLElement | undefined;
  if (kpiStrip) {
    const runningExp = experiments.filter((e) => !e.done).length;
    const vals = [
      { n: String(avgRating), sub: ratedSessions.length ? `From ${ratedSessions.length} sessions` : 'Log a rated session' },
      { n: `${accuracy}%`, sub: sessions.length ? 'Planned vs actual' : 'No sessions yet' },
      { n: String(blockersResolved.length), sub: openBlockers.length ? `${openBlockers.length} open now` : 'None open' },
      { n: String(experiments.length), sub: runningExp ? `${runningExp} running` : 'Start an experiment' },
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

  // 3. Chart + Weekly Insight Card
  const topGrid = main.children[2] as HTMLElement | undefined;
  if (topGrid) {
    const svg = topGrid.children[0]?.querySelector<SVGSVGElement>('svg');
    if (svg) renderFocusTrendSvg(svg, sessions);

    const insightCard = topGrid.children[1] as HTMLElement | undefined;
    if (insightCard) {
      const primaryInsight = retros.find((r) => r.meta?.badge === 'Confirmed' || r.meta?.seen) || retros[0];
      const headingDiv = insightCard.children[1] as HTMLElement | undefined;
      const bodyDiv = insightCard.children[2] as HTMLElement | undefined;
      const explainBtn = insightCard.querySelector('button');
      if (primaryInsight) {
        if (headingDiv) headingDiv.textContent = primaryInsight.title;
        if (bodyDiv) bodyDiv.textContent = primaryInsight.meta?.explanation ? `${primaryInsight.text} — Confirmed: ${primaryInsight.meta.explanation}` : primaryInsight.text;
      } else {
        if (headingDiv) headingDiv.textContent = 'No patterns recorded yet';
        if (bodyDiv) bodyDiv.textContent = 'Complete a few Sprint focus sessions or add a retrospective note to see recorded patterns here.';
      }
      if (explainBtn) {
        explainBtn.disabled = !ctx.writable;
        explainBtn.onclick = () => openRetroModal(ctx, primaryInsight);
      }
    }
  }

  // 4. Recurring patterns table
  const patternsCard = main.children[3] as HTMLElement | undefined;
  if (patternsCard) {
    const tableBox = patternsCard.querySelector<HTMLElement>(':scope > div:nth-child(2)');
    if (tableBox) {
      const headRow = tableBox.children[0];
      const overrunSessions = sessions.filter((s) => s.targetMinutes && s.durationSeconds > s.targetMinutes * 60);
      const patternRows: { title: string; evidence: string; seen: string; status: string; color: string; rec?: T.WorkspaceRecord }[] = [];

      if (retros.length) {
        for (const r of retros.filter((x) => x.meta?.badge === 'Confirmed' || x.meta?.evidence)) {
          patternRows.push({
            title: r.title,
            evidence: String(r.meta?.evidence || r.text.slice(0, 48)),
            seen: String(r.meta?.seen || '1x'),
            status: r.meta?.confirmed ? 'Confirmed' : String(r.meta?.badge || 'Recorded'),
            color: r.meta?.confirmed ? '#4ECDC4' : '#FFE680',
            rec: r,
          });
        }
      }
      if (!patternRows.length && overrunSessions.length) {
        patternRows.push({
          title: 'Tasks running longer than estimate',
          evidence: `${overrunSessions.length} of ${sessions.length} sessions`,
          seen: `${overrunSessions.length}x`,
          status: 'Needs your input',
          color: '#FFE680',
        });
      }
      if (!patternRows.length && blockersResolved.length + openBlockers.length > 0) {
        patternRows.push({
          title: 'Workspace blockers & dependencies',
          evidence: `${openBlockers.length} open · ${blockersResolved.length} resolved`,
          seen: `${openBlockers.length + blockersResolved.length}x`,
          status: 'Recorded',
          color: '#A6EDE6',
        });
      }

      if (!patternRows.length) {
        clearAndAppend(
          tableBox,
          headRow,
          el('div', { style: 'padding:14px;' }, emptyState('No recurring patterns yet', 'Lantern surfaces patterns strictly from your recorded sessions and retrospective notes.'))
        );
      } else {
        clearAndAppend(
          tableBox,
          headRow,
          ...patternRows.map((p) => {
            const row = el(
              'div',
              {
                style:
                  'display:grid;grid-template-columns:2fr 1.6fr .7fr 1.1fr;gap:12px;padding:11px 16px;align-items:center;font-size:14.5px;border-top:2px dashed #E5D9C3;cursor:pointer;',
              },
              el('div', { style: 'min-width:0;' }, el('b', {}, p.title)),
              el('div', { style: 'min-width:0;' }, p.evidence),
              el('div', { style: 'min-width:0;' }, p.seen),
              el('div', { style: 'min-width:0;' }, el('span', { style: `font-size:13px;font-weight:600;padding:4px 12px;border-radius:99px;background:${p.color};border:1.5px solid #1B1B2F;white-space:nowrap;` }, p.status))
            );
            row.onclick = () => {
              if (p.rec) openRetroModal(ctx, p.rec);
              else openRetroModal(ctx);
            };
            return row;
          })
        );
      }
    }
  }

  // 5. Bottom Grid: Experiments & Retrospective Sticky
  const bottomGrid = main.children[4] as HTMLElement | undefined;
  if (bottomGrid) {
    const expCard = bottomGrid.children[0] as HTMLElement | undefined;
    const expTable = expCard?.querySelector<HTMLElement>(':scope > div:nth-child(2)');
    if (expTable) {
      const headRow = expTable.children[0];
      if (!experiments.length) {
        clearAndAppend(
          expTable,
          headRow,
          el(
            'div',
            { style: 'padding:14px;' },
            emptyState('No experiments yet', 'Test a workflow tweak (like a 25% buffer) and measure its real impact.', 'Start an experiment', () => openExperimentModal(ctx))
          )
        );
      } else {
        clearAndAppend(
          expTable,
          headRow,
          ...experiments.map((e) => {
            const prog = Math.max(0, Math.min(100, Number(e.progress ?? (e.done ? 100 : 0))));
            const resText = e.done ? 'Complete' : e.rating ? `Rating ${e.rating}` : prog === 0 ? 'Not started' : `${prog}%`;
            const row = el(
              'div',
              {
                style:
                  'display:grid;grid-template-columns:1.8fr 1fr 1fr;gap:12px;padding:11px 16px;align-items:center;font-size:14.5px;border-top:2px dashed #E5D9C3;cursor:pointer;',
              },
              el('div', { style: 'min-width:0;' }, el('b', {}, e.title)),
              el(
                'div',
                { style: 'min-width:0;' },
                el(
                  'div',
                  { style: 'display:flex;align-items:center;gap:8px;' },
                  el('div', { style: 'flex:1;height:10px;border:2px solid #1B1B2F;border-radius:99px;background:#fff;overflow:hidden;' }, el('div', { style: `width:${prog}%;height:100%;background:${prog > 0 ? '#4ECDC4' : '#E5D9C3'};` })),
                  el('span', { style: 'font-size:12px;width:30px;color:#4A4A63;' }, `${prog}%`)
                )
              ),
              el('div', { style: 'min-width:0;' }, el('span', { style: `font-size:13px;font-weight:600;padding:4px 12px;border-radius:99px;background:${e.rating || e.done ? '#4ECDC4' : '#fff'};border:1.5px solid #1B1B2F;white-space:nowrap;` }, resText))
            );
            row.onclick = () => openExperimentModal(ctx, e);
            return row;
          })
        );
      }
    }

    const retroNote = bottomGrid.children[1] as HTMLElement | undefined;
    if (retroNote) {
      const sprintRetro = retros.find((r) => r.meta?.tag === 'RETROSPECTIVE') || retros[0];
      const titleDiv = retroNote.children[2] as HTMLElement | undefined;
      const bodyDiv = retroNote.children[3] as HTMLElement | undefined;
      retroNote.style.cursor = ctx.writable ? 'pointer' : 'default';
      if (sprintRetro) {
        if (titleDiv) titleDiv.textContent = sprintRetro.title;
        if (bodyDiv) bodyDiv.textContent = sprintRetro.text;
      } else {
        if (titleDiv) titleDiv.textContent = 'Add a retro';
        if (bodyDiv) bodyDiv.textContent = 'Keep what worked. Change one friction point.';
      }
      if (ctx.writable) retroNote.onclick = () => openRetroModal(ctx, sprintRetro);
    }
  }

  // 6. Aside Sidebar
  const aChildren = [...aside.children] as HTMLElement[];
  // a[0]: Goal guidance + Try it
  if (aChildren[0]) {
    const btn = aChildren[0].querySelector('button');
    if (btn) {
      btn.onclick = async () => {
        const exists = experiments.some((e) => e.title.toLowerCase().includes('buffer'));
        if (exists) {
          openExperimentModal(ctx, experiments.find((e) => e.title.toLowerCase().includes('buffer')));
        } else {
          await saveExperiment(ctx.user.uid, '25% estimate buffer', 'Add 25% buffer for review tasks and compare planned vs actual.', false, undefined, { progress: 20 });
          await ctx.reload();
          notify('Started 25% estimate buffer experiment', 'success');
        }
      };
    }
  }

  // a[1]: Habits
  if (aChildren[1]) {
    const list = aChildren[1].children[1] as HTMLElement | undefined;
    if (list) {
      const colors = ['#FFD23F', '#4ECDC4', '#FF6B9D'];
      clearAndAppend(
        list,
        ...(habits.length
          ? habits.map((h, i) => {
              const count = Number(h.meta?.count ?? 0);
              const target = Number(h.meta?.target ?? 5);
              const row = el(
                'div',
                { style: 'display:flex;align-items:center;gap:12px;padding:10px 14px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;cursor:pointer;' },
                el('span', { style: `width:12px;height:12px;flex:none;border-radius:50%;background:${colors[i % 3]};border:2px solid #1B1B2F;` }),
                el('div', { style: 'flex:1;font-weight:600;font-size:15px;' }, h.title, el('div', { style: 'font-weight:400;font-size:13px;color:#4A4A63;' }, `${count} of ${target}`)),
                el('span', { style: 'font-size:13px;font-weight:600;padding:4px 10px;border-radius:99px;background:#fff;border:1.5px solid #1B1B2F;white-space:nowrap;' }, `${count} / ${target}`)
              );
              row.onclick = async () => {
                if (!ctx.writable) return;
                const next = Math.min(target, count + 1);
                await saveWorkspaceRecord(ctx.spaceId, ctx.profile, { ...h, meta: { ...(h.meta || {}), count: next, target } });
                await ctx.reload();
              };
              return row;
            })
          : [
              el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'Track a repeatable habit like Morning plan.'),
              ctx.writable
                ? (() => {
                    const b = el('button', { type: 'button', class: 'p-btn p-btn-sm' }, '+ Add habit');
                    b.onclick = () => {
                      promptDialog({
                        title: 'Add habit',
                        fields: [{ name: 'title', label: 'Habit', placeholder: 'e.g. Morning plan' }],
                        onSubmit: async (vals, close) => {
                          await saveWorkspaceRecord(ctx.spaceId, ctx.profile, { kind: 'habit', title: vals.title.trim(), meta: { count: 1, target: 5 } });
                          close();
                          await ctx.reload();
                        },
                      });
                    };
                    return b;
                  })()
                : null,
            ])
      );
    }
  }

  // a[2]: Team improvement
  if (aChildren[2]) {
    const list = aChildren[2].children[1] as HTMLElement | undefined;
    if (list) {
      clearAndAppend(
        list,
        ...(retros.length
          ? retros.slice(0, 3).map((r, i) =>
              el(
                'div',
                { style: 'display:flex;align-items:center;gap:12px;padding:10px 14px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;' },
                el('span', { style: `width:12px;height:12px;flex:none;border-radius:50%;background:${i % 2 === 0 ? '#4ECDC4' : '#FFD23F'};border:2px solid #1B1B2F;` }),
                el('div', { style: 'flex:1;font-weight:600;font-size:15px;' }, r.title, el('div', { style: 'font-weight:400;font-size:13px;color:#4A4A63;' }, r.text.slice(0, 48)))
              )
            )
          : [el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'No team retrospective notes yet.')])
      );
    }
  }

  // a[4]: Recent activity
  if (aChildren[4]) {
    const list = aChildren[4].children[1] as HTMLElement | undefined;
    if (list) {
      const feed = [
        ...retros.map((r) => ({ who: r.authorName, uid: r.authorId, msg: `updated retro: ${r.title}`, ts: tsMillis(r.updatedAt) })),
        ...experiments.map((e) => ({ who: ctx.profile.displayName, uid: ctx.user.uid, msg: `updated experiment: ${e.title}`, ts: tsMillis(e.updatedAt) })),
      ]
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 4);
      clearAndAppend(
        list,
        ...(feed.length
          ? feed.map((f, i) =>
              el(
                'div',
                { style: 'display:flex;gap:10px;align-items:flex-start;' },
                avatarCircle((f.who || 'U').slice(0, 1).toUpperCase(), memberColor(f.uid, ctx.members, i), 30),
                el('div', { style: 'flex:1;font-size:14px;line-height:1.4;' }, el('b', {}, f.who), ' ', f.msg, el('div', { style: 'font-size:12px;color:#4A4A63;' }, relativeTime(f.ts)))
              )
            )
          : [el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'No retrospective activity yet.')])
      );
    }
  }
}
