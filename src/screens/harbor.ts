import {
  deleteHarborEntry,
  saveHarborEntry,
  saveSprintSession,
  saveWorkspaceRecord,
  updateUserPreferences,
} from '../lib/localService';
import type { AppContext } from '../lib/shell';
import type * as T from '../types/progress';
import {
  clearAndAppend,
  el,
  formatRemaining,
  notify,
  openDialog,
  promptDialog,
  relativeTime,
  tsMillis,
} from '../lib/ui';

const MOODS = ['Calm', 'Stretched', 'Tense', 'Flat'] as const;

let pauseFacts: string[] = [];
let pauseAssumptions: string[] = [];
let pauseSortNote = '';

function openPauseModal(ctx: AppContext) {
  let remaining = 120;
  let timerId: ReturnType<typeof setInterval> | undefined;
  const close = openDialog('Two minute pause', (_c, container) => {
    const clock = el('div', { style: 'font:700 44px Bricolage Grotesque,sans-serif;text-align:center;' }, '02:00');
    const prompt = el('p', { style: 'margin:0;color:#4A4A63;text-align:center;' }, 'Breathe in for 4, hold for 4, out for 6. Notice what is actually urgent vs assumed.');
    const journalNote = el('textarea', { class: 'p-textarea', placeholder: 'Optional private note after this pause...' });
    const saveBtn = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Save private reflection');
    saveBtn.onclick = async () => {
      if (timerId) clearInterval(timerId);
      await saveHarborEntry(ctx.user.uid, 'journal', 'Two minute pause', journalNote.value.trim() || 'Completed 2-minute guided breathing pause.', 'Calm');
      close();
      await ctx.reload();
      notify('Saved private reflection', 'success');
    };
    timerId = setInterval(() => {
      remaining = Math.max(0, remaining - 1);
      clock.textContent = formatRemaining(remaining * 1000);
      if (remaining === 0 && timerId) clearInterval(timerId);
    }, 1000);
    container.append(clock, prompt, journalNote, el('div', { class: 'p-dialog-actions' }, saveBtn));
  });
  void close;
}

function openRecoverySessionModal(ctx: AppContext) {
  openDialog('Ten minutes recovery session', (close, container) => {
    const note = el('textarea', { class: 'p-textarea', placeholder: 'What helped you step back and reset?' });
    const logBtn = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Log 10m recovery break');
    const sprintBtn = el('button', { type: 'button', class: 'p-btn' }, 'Open in Sprint timer');
    sprintBtn.onclick = () => (location.href = '/sprint.html?recovery=1');
    logBtn.onclick = async () => {
      await saveSprintSession(ctx.user.uid, ctx.spaceId, 'recovery', 'Ten minutes recovery', 600, 10, { projectTitle: 'Harbor' });
      if (note.value.trim()) {
        await saveHarborEntry(ctx.user.uid, 'journal', 'Recovery break', note.value.trim(), 'Calm');
      }
      close();
      await ctx.reload();
      notify('Recovery session logged privately', 'success');
    };
    container.append(
      el('p', { style: 'margin:0;color:#4A4A63;' }, 'Step away from screens for 10 minutes before returning to one small task.'),
      note,
      el('div', { class: 'p-dialog-actions' }, sprintBtn, logBtn)
    );
  });
}

function openCheckinModal(ctx: AppContext) {
  promptDialog({
    title: 'Private Harbor check-in',
    submitLabel: 'Save privately',
    fields: [
      {
        name: 'mood',
        label: 'How are you arriving?',
        type: 'select',
        options: MOODS.map((m) => [m, m] as [string, string]),
      },
      { name: 'text', label: 'What is on your mind? (only you can see this)', type: 'textarea', placeholder: 'Write freely...' },
    ],
    onSubmit: async (vals, close) => {
      await saveHarborEntry(ctx.user.uid, 'wellbeing', vals.mood, vals.text.trim() || `${vals.mood} check-in`, vals.mood, undefined, {
        day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()],
      });
      close();
      await ctx.reload();
      notify('Private check-in saved', 'success');
    },
  });
}

export function renderHarbor(ctx: AppContext) {
  const main = document.getElementById('m');
  const aside = document.getElementById('a');
  if (!main || !aside) return;

  const harbor = ctx.snapshot.harbor || [];
  const checkins = harbor.filter((h) => h.kind === 'wellbeing').sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
  const journals = harbor.filter((h) => h.kind === 'journal').sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
  const recoverySprints = (ctx.snapshot.sprints || []).filter((s) => s.kind === 'recovery');
  const openTasks = (ctx.snapshot.records || []).filter((r) => r.kind === 'task' && !r.done);
  const teamReflections = (ctx.snapshot.records || []).filter((r) => r.kind === 'team_reflection');

  if (!pauseFacts.length && !pauseAssumptions.length) {
    if (ctx.isDemo) {
      pauseFacts = ['Deadline is Friday 5 PM', 'Two tasks are left'];
      pauseAssumptions = ['The custom build fails the review', 'Everyone agrees on option A'];
    } else {
      pauseFacts = ['Current facts are based on recorded notes'];
      pauseAssumptions = ['Worries not yet tested with teammates'];
    }
  }

  // 1. Hero Controls
  const hero = main.children[0] as HTMLElement | undefined;
  if (hero) {
    const btns = [...hero.querySelectorAll<HTMLButtonElement>('button')];
    const checkinBtn = btns.find((b) => b.textContent?.includes('Check in'));
    const recBtn = btns.find((b) => b.textContent?.includes('Start a recovery'));
    const journalBtn = btns.find((b) => b.textContent?.includes('Open journal'));
    if (checkinBtn) checkinBtn.onclick = () => openCheckinModal(ctx);
    if (recBtn) recBtn.onclick = () => openRecoverySessionModal(ctx);
    if (journalBtn) {
      journalBtn.onclick = () => {
        const ta = main.children[2]?.querySelector<HTMLTextAreaElement>('textarea');
        ta?.focus();
      };
    }
  }

  // 2. Arriving Mood Card
  const moodCard = main.children[1] as HTMLElement | undefined;
  if (moodCard) {
    const pillsRow = moodCard.children[1] as HTMLElement | undefined;
    const activeMood = checkins[0]?.mood || checkins[0]?.title || '';
    if (pillsRow) {
      clearAndAppend(
        pillsRow,
        ...MOODS.map((m) => {
          const isSelected = activeMood.toLowerCase() === m.toLowerCase();
          const pill = el(
            'button',
            {
              type: 'button',
              style: `min-height:40px;box-sizing:border-box;padding:0 16px;border-radius:99px;border:2px solid #1B1B2F;background:${
                isSelected ? '#FFD23F' : '#fff'
              };display:flex;align-items:center;gap:10px;font:600 14px Schibsted Grotesk,sans-serif;cursor:pointer;`,
            },
            m
          );
          pill.onclick = async () => {
            const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
            await saveHarborEntry(ctx.user.uid, 'wellbeing', m, `Arriving ${m.toLowerCase()}`, m, undefined, {
              day: dayNames[new Date().getDay()],
            });
            await ctx.reload();
            notify(`Logged "${m}" privately`, 'success');
          };
          return pill;
        })
      );
    }

    const weekDots = moodCard.children[3] as HTMLElement | undefined;
    if (weekDots) {
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const moodColors: Record<string, string> = {
        Calm: '#4ECDC4',
        Stretched: '#FFD23F',
        Tense: '#FF6B9D',
        Flat: '#CBC1FF',
      };
      clearAndAppend(
        weekDots,
        ...days.map((d) => {
          const hit = checkins.find(
            (c) =>
              String(c.meta?.day || '').toLowerCase() === d.toLowerCase() ||
              ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(tsMillis(c.createdAt)).getDay()] === d
          );
          const col = hit ? moodColors[hit.mood || hit.title] || '#FFD23F' : '#FFF1D6';
          return el(
            'div',
            { style: 'display:flex;flex-direction:column;align-items:center;gap:4px;' },
            el('div', { style: 'font-size:12px;color:#4A4A63;' }, d),
            el('span', {
              title: hit ? `${d}: ${hit.mood || hit.title}` : `${d}: No check-in`,
              style: `width:22px;height:22px;border-radius:50%;border:2px solid #1B1B2F;background:${col};`,
            })
          );
        })
      );
    }
  }

  // 3. Decision pause & Private journal
  const midGrid = main.children[2] as HTMLElement | undefined;
  if (midGrid) {
    const pauseCard = midGrid.children[0] as HTMLElement | undefined;
    if (pauseCard) {
      const cols = pauseCard.children[2] as HTMLElement | undefined;
      if (cols) {
        const factsBox = cols.children[0] as HTMLElement | undefined;
        const assumBox = cols.children[1] as HTMLElement | undefined;
        if (factsBox) {
          clearAndAppend(
            factsBox,
            el('div', { style: 'font-size:12px;font-weight:600;letter-spacing:.07em;color:#3A3A52;' }, 'FACTS'),
            ...pauseFacts.map((f, i) =>
              el(
                'div',
                {
                  style: 'display:flex;justify-content:space-between;gap:6px;padding:10px 14px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;font-size:14px;cursor:pointer;',
                  title: 'Click to move to Assumptions',
                },
                el('span', {}, f),
                (() => {
                  const mv = el('span', { style: 'font-size:12px;color:#4A4A63;' }, '→');
                  mv.onclick = (e) => {
                    e.stopPropagation();
                    pauseFacts.splice(i, 1);
                    pauseAssumptions.push(f);
                    renderHarbor(ctx);
                  };
                  return mv;
                })()
              )
            ),
            (() => {
              const addF = el('button', { type: 'button', class: 'p-btn p-btn-sm' }, '+ Add fact');
              addF.onclick = () => {
                promptDialog({
                  title: 'Add verified fact',
                  fields: [{ name: 'item', label: 'Fact', placeholder: 'What is directly verified?' }],
                  onSubmit: (vals, close) => {
                    if (vals.item.trim()) pauseFacts.push(vals.item.trim());
                    close();
                    renderHarbor(ctx);
                  },
                });
              };
              return addF;
            })()
          );
        }
        if (assumBox) {
          clearAndAppend(
            assumBox,
            el('div', { style: 'font-size:12px;font-weight:600;letter-spacing:.07em;color:#3A3A52;' }, 'ASSUMPTIONS'),
            ...pauseAssumptions.map((a, i) =>
              el(
                'div',
                {
                  style: 'display:flex;justify-content:space-between;gap:6px;padding:10px 14px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;font-size:14px;cursor:pointer;',
                  title: 'Click to move to Facts',
                },
                el('span', {}, a),
                (() => {
                  const mv = el('span', { style: 'font-size:12px;color:#4A4A63;' }, '←');
                  mv.onclick = (e) => {
                    e.stopPropagation();
                    pauseAssumptions.splice(i, 1);
                    pauseFacts.push(a);
                    renderHarbor(ctx);
                  };
                  return mv;
                })()
              )
            ),
            (() => {
              const addA = el('button', { type: 'button', class: 'p-btn p-btn-sm' }, '+ Add assumption');
              addA.onclick = () => {
                promptDialog({
                  title: 'Add assumption',
                  fields: [{ name: 'item', label: 'Assumption', placeholder: 'What are we guessing?' }],
                  onSubmit: (vals, close) => {
                    if (vals.item.trim()) pauseAssumptions.push(vals.item.trim());
                    close();
                    renderHarbor(ctx);
                  },
                });
              };
              return addA;
            })()
          );
        }
      }
      const sortBtn = pauseCard.querySelector<HTMLButtonElement>('button:last-of-type');
      const allBtns = [...pauseCard.querySelectorAll<HTMLButtonElement>('button')];
      const harborAssistBtn = allBtns.find((b) => b.textContent?.includes('Ask Harbor'));
      void sortBtn;
      if (harborAssistBtn) {
        harborAssistBtn.onclick = async () => {
          harborAssistBtn.disabled = true;
          try {
            const token = await ctx.user.getIdToken();
            const res = await fetch('/api/assist', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
              body: JSON.stringify({
                mode: 'harbor',
                spaceId: ctx.spaceId,
                prompt: `Facts: ${pauseFacts.join('; ')} | Assumptions: ${pauseAssumptions.join('; ')}`,
              }),
            });
            const data = (await res.json()) as { summary?: string; nextStep?: string };
            pauseSortNote = data.nextStep || data.summary || 'Separate tested facts from assumptions before acting.';
            openDialog('Harbor reflection guide', (close, container) => {
              container.append(
                el('p', { style: 'margin:0;font-weight:600;' }, pauseSortNote),
                el('p', { style: 'margin:0;color:#4A4A63;font-size:14px;' }, `You currently have ${pauseFacts.length} verified facts and ${pauseAssumptions.length} untested assumptions.`),
                (() => {
                  const ok = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Done');
                  ok.onclick = close;
                  return ok;
                })()
              );
            });
          } finally {
            harborAssistBtn.disabled = false;
          }
        };
      }
    }

    // Right card: Private journal
    const journalCard = midGrid.children[1] as HTMLElement | undefined;
    if (journalCard) {
      const textarea = journalCard.querySelector<HTMLTextAreaElement>('textarea');
      let list = journalCard.querySelector<HTMLElement>('[data-p-journal-list]');
      if (!list) {
        list = (journalCard.children[2] as HTMLElement | undefined) || null;
        if (list) list.dataset.pJournalList = '1';
      }

      let saveRow = journalCard.querySelector<HTMLElement>('[data-p-journal-actions]');
      if (!saveRow && textarea) {
        saveRow = el('div', { 'data-p-journal-actions': '1', style: 'display:flex;justify-content:flex-end;gap:8px;' });
        const saveBtn = el('button', { type: 'button', class: 'p-btn p-btn-sm p-btn-primary' }, 'Save entry');
        saveBtn.onclick = async () => {
          const text = textarea.value.trim();
          if (!text) return;
          const firstLine = text.split('\n')[0].slice(0, 48) || 'Private reflection';
          await saveHarborEntry(ctx.user.uid, 'journal', firstLine, text, checkins[0]?.mood || 'Calm');
          textarea.value = '';
          await ctx.reload();
          notify('Journal entry saved privately', 'success');
        };
        saveRow.append(saveBtn);
        textarea.after(saveRow);
      }

      if (list) {
        clearAndAppend(
          list,
          ...(journals.length
            ? journals.slice(0, 5).map((j) => {
                const row = el(
                  'div',
                  {
                    style:
                      'display:flex;align-items:center;gap:12px;padding:10px 14px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;cursor:pointer;',
                  },
                  el('span', { style: 'width:12px;height:12px;flex:none;border-radius:50%;background:#4ECDC4;border:2px solid #1B1B2F;' }),
                  el(
                    'div',
                    { style: 'flex:1;font-weight:600;font-size:15px;' },
                    j.title,
                    j.text ? el('div', { style: 'font-weight:400;font-size:13px;color:#4A4A63;' }, j.text.slice(0, 65)) : null
                  ),
                  el('span', { style: 'font-size:13px;font-weight:600;padding:4px 10px;border-radius:99px;background:#fff;border:1.5px solid #1B1B2F;white-space:nowrap;' }, 'Only you')
                );
                row.onclick = () => {
                  promptDialog({
                    title: j.title,
                    fields: [
                      { name: 'title', label: 'Headline', value: j.title },
                      { name: 'text', label: 'Private reflection', type: 'textarea', value: j.text },
                    ],
                    onSubmit: async (vals, close) => {
                      await saveHarborEntry(ctx.user.uid, 'journal', vals.title.trim() || j.title, vals.text.trim(), j.mood || 'Calm', j.id);
                      close();
                      await ctx.reload();
                    },
                    extraButton: {
                      label: 'Delete',
                      onClick: async (close) => {
                        await deleteHarborEntry(ctx.user.uid, j.id);
                        close();
                        await ctx.reload();
                      },
                    },
                  });
                };
                return row;
              })
            : [el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'No private journal entries yet.')])
        );
      }
    }
  }

  // 4. Sticky cards board
  const stickyBoard = main.children[3] as HTMLElement | undefined;
  if (stickyBoard) {
    const cards = stickyBoard.querySelectorAll<HTMLElement>('[data-note]');
    const beginBtn = cards[0]?.querySelector('button');
    const startBtn = cards[1]?.querySelector('button');
    if (beginBtn) beginBtn.onclick = () => openPauseModal(ctx);
    if (startBtn) startBtn.onclick = () => openRecoverySessionModal(ctx);
    if (cards[2]) {
      cards[2].style.cursor = 'pointer';
      cards[2].onclick = () => {
        const elPause = main.children[2]?.querySelector('input, button');
        (elPause as HTMLElement | null)?.focus();
      };
    }
  }

  // 5. Aside Sidebar
  const aChildren = [...aside.children] as HTMLElement[];
  // a[0]: Return to work
  if (aChildren[0]) {
    const btn = aChildren[0].querySelector('button');
    if (btn) {
      btn.onclick = () => {
        openDialog('Pick a first small step', (close, container) => {
          if (!openTasks.length) {
            container.append(
              el('p', { style: 'margin:0;color:#4A4A63;' }, 'No open tasks in Ship right now. Start a gentle 15-minute focus session in Sprint.'),
              (() => {
                const go = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Open Sprint');
                go.onclick = () => (location.href = '/sprint.html');
                return go;
              })()
            );
            return;
          }
          for (const t of openTasks.slice(0, 6)) {
            const row = el(
              'div',
              { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px;border:2px solid #1B1B2F;border-radius:10px;' },
              el('div', {}, el('b', {}, t.title), el('div', { style: 'font-size:12px;color:#4A4A63;' }, '15 min gentle return')),
              (() => {
                const b = el('button', { type: 'button', class: 'p-btn p-btn-sm p-btn-primary' }, 'Start 15m');
                b.onclick = () => {
                  localStorage.setItem(
                    `progress-sprint-timer:${ctx.user.uid}`,
                    JSON.stringify({
                      running: true,
                      mode: 'solo',
                      kind: 'focus',
                      title: t.title,
                      projectTitle: 'Return to work',
                      taskId: t.id,
                      targetMinutes: 15,
                      remainingSeconds: 900,
                      lastTickMs: Date.now(),
                      distractions: 0,
                    })
                  );
                  close();
                  location.href = '/sprint.html';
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

  // a[2]: Privacy toggle
  if (aChildren[2]) {
    const toggle = aChildren[2].children[2]?.querySelector<HTMLElement>(':scope > span:first-child');
    const keepPriv = ctx.profile.preferences?.keepHarborPrivate ?? true;
    const paint = (v: boolean) => {
      if (!toggle) return;
      toggle.style.background = v ? '#4ECDC4' : '#fff';
      toggle.style.justifyContent = v ? 'flex-end' : 'flex-start';
      toggle.style.cursor = 'pointer';
    };
    paint(keepPriv);
    if (toggle) {
      toggle.onclick = async () => {
        const next = !(ctx.profile.preferences?.keepHarborPrivate ?? true);
        paint(next);
        await updateUserPreferences(ctx.user.uid, { keepHarborPrivate: next }, ctx.spaceId);
        notify(next ? 'Harbor kept strictly private' : 'Opt-in team pulse unlocked', 'info');
        await ctx.reload();
      };
    }
  }

  // a[3]: Opt-in Team reflection
  if (aChildren[3]) {
    const toggle = aChildren[3].children[2]?.querySelector<HTMLElement>(':scope > span:first-child');
    const sharedCount = teamReflections.filter((r) => r.authorId === ctx.user.uid).length;
    const paint = (active: boolean) => {
      if (!toggle) return;
      toggle.style.background = active ? '#4ECDC4' : '#fff';
      toggle.style.justifyContent = active ? 'flex-end' : 'flex-start';
      toggle.style.cursor = 'pointer';
    };
    paint(sharedCount > 0);
    if (toggle) {
      toggle.onclick = () => {
        if (ctx.space?.personal || !ctx.writable) {
          notify('Switch to a team workspace to share a team pulse.', 'info');
          return;
        }
        promptDialog({
          title: 'Share an optional team pulse',
          submitLabel: 'Share with team',
          fields: [
            { name: 'title', label: 'Headline', placeholder: 'e.g. Need quiet focus this afternoon' },
            { name: 'text', label: 'Message (only this note is shared; journal stays private)', type: 'textarea' },
          ],
          onSubmit: async (vals, close) => {
            await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
              kind: 'team_reflection',
              title: vals.title.trim() || 'Team pulse',
              text: vals.text.trim(),
            });
            close();
            await ctx.reload();
            notify('Shared optional team pulse', 'success');
          },
        });
      };
    }
  }

  // a[4]: Recent sessions
  if (aChildren[4]) {
    const list = aChildren[4].children[1] as HTMLElement | undefined;
    if (list) {
      const items = [
        ...recoverySprints.map((r) => ({ dot: '#4ECDC4', title: r.title || 'Recovery session', sub: `${relativeTime(r.createdAt)} · ${Math.round((r.durationSeconds || 600) / 60)} min`, ts: tsMillis(r.createdAt) })),
        ...journals.slice(0, 2).map((j) => ({ dot: '#CBC1FF', title: j.title, sub: `${relativeTime(j.createdAt)} · private`, ts: tsMillis(j.createdAt) })),
      ]
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 4);
      clearAndAppend(
        list,
        ...(items.length
          ? items.map((it) =>
              el(
                'div',
                { style: 'display:flex;align-items:center;gap:12px;padding:10px 14px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;' },
                el('span', { style: `width:12px;height:12px;flex:none;border-radius:50%;background:${it.dot};border:2px solid #1B1B2F;` }),
                el('div', { style: 'flex:1;font-weight:600;font-size:15px;' }, it.title, el('div', { style: 'font-weight:400;font-size:13px;color:#4A4A63;' }, it.sub))
              )
            )
          : [el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'No Harbor recovery sessions yet.')])
      );
    }
  }
}
