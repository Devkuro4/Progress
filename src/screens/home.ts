import { saveWorkspaceRecord, saveSprintSession } from '../lib/localService';
import type { AppContext } from '../lib/shell';
import { el, notify, promptDialog } from '../lib/ui';

function greetingPrefix(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

export async function renderHome(ctx: AppContext) {
  const hero = document.querySelector<HTMLElement>('body[data-screen="home"] section:first-of-type');
  const briefingCard = hero?.querySelector<HTMLElement>(':scope > div:nth-child(2)');
  const greetingLine = hero?.querySelector<HTMLElement>(':scope > div:first-child > div:first-child');
  const timeline = document.querySelector<HTMLElement>('body[data-screen="home"] section:nth-of-type(2)');

  const dateLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  if (greetingLine) {
    greetingLine.textContent = `${dateLabel} · ${greetingPrefix()}, ${ctx.profile.displayName}`;
  }

  const records = ctx.snapshot.records || [];
  const boards = ctx.snapshot.boards || [];
  const openTasks = records.filter((r) => r.kind === 'task' && !r.done);
  const blockers = records.filter((r) => r.kind === 'blocker' && !r.done);
  const decisions = records.filter((r) => r.kind === 'decision' && !r.done);
  const notesCount = records.filter((r) => ['note', 'source', 'doc'].includes(r.kind)).length;
  const sprintsToday = (ctx.snapshot.sprints || []).filter((s) => {
    const ms = s.createdAt?.toMillis?.() || 0;
    return ms > Date.now() - 86_400_000;
  });
  const retros = records.filter((r) => r.kind === 'retrospective');

  // Populate briefing card with real /api/briefing summary
  if (briefingCard) {
    const p = briefingCard.querySelector<HTMLParagraphElement>('p');
    const startBtn = briefingCard.querySelector<HTMLButtonElement>('button');
    if (p) {
      p.textContent = 'Checking workspace activity…';
      fetch('/api/briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spaceId: ctx.spaceId }),
      })
        .then((r) => r.json())
        .then((data) => {
          if (data?.summary) {
            p.textContent = data.summary + (data.nextAction ? ` ${data.nextAction}` : '');
          }
        })
        .catch(() => {
          p.textContent = openTasks.length
            ? `${openTasks.length} open task${openTasks.length === 1 ? '' : 's'}${blockers.length ? `, ${blockers.length} blocker` : ''}.`
            : 'Clean workspace ready for your first note, brainstorm, or sprint.';
        });
    }
    if (startBtn) {
      startBtn.onclick = () => {
        const taskChoices: [string, string][] = openTasks.length
          ? openTasks.map((t) => [t.id, t.title])
          : [['', 'Deep focus session']];
        promptDialog({
          title: 'Start my day',
          submitLabel: 'Begin focus & post plan',
          fields: [
            { name: 'focusTitle', label: 'Primary focus task', type: 'select', options: taskChoices },
            { name: 'plan', label: 'Morning intention (posts to Ship check-ins)', placeholder: 'What does a good day look like?' },
            { name: 'minutes', label: 'Focus block (minutes)', type: 'number', value: '25' },
          ],
          onSubmit: async (vals, close) => {
            const chosenTask = openTasks.find((t) => t.id === vals.focusTitle);
            const title = chosenTask?.title || 'Morning focus';
            if (vals.plan.trim() && ctx.writable) {
              await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
                kind: 'checkin',
                title: `Morning plan: ${title}`,
                text: vals.plan.trim(),
                referenceId: chosenTask?.id || '',
              });
            }
            const mins = Math.max(5, Math.min(120, Number(vals.minutes) || 25));
            localStorage.setItem(
              `progress-queued-sprint:${ctx.user.uid}`,
              JSON.stringify({ title, targetMinutes: mins, taskId: chosenTask?.id || '', autoStart: true })
            );
            close();
            location.href = '/sprint.html';
          },
          extraButton: {
            label: 'Log quick 2m reflection',
            onClick: async (close) => {
              await saveSprintSession(ctx.user.uid, ctx.spaceId, 'recovery', 'Morning clarity pause', 120, 2);
              close();
              notify('Logged 2m clarity pause', 'success');
            },
          },
        });
      };
    }
  }

  // Populate & link the 5 tilted wave milestone cards
  if (timeline) {
    const cards = [...timeline.querySelectorAll<HTMLElement>(':scope > div')];
    const specs = [
      {
        href: '/workspace.html',
        sub: notesCount > 0 ? `${notesCount} notes & sources` : 'Capture notes & research',
      },
      {
        href: '/brainstorm.html',
        sub: boards.length > 0 ? `${boards.filter((b) => !b.done).length || boards.length} board${boards.length === 1 ? '' : 's'} · ${ctx.members.length} in space` : 'Start a shared board',
      },
      {
        href: '/junctions.html',
        sub: decisions.length > 0 ? `${decisions.length} option${decisions.length === 1 ? '' : 's'} open` : 'Frame a decision',
      },
      {
        href: '/sprint.html',
        sub: openTasks.length > 0 ? `${openTasks.length} open task${openTasks.length === 1 ? '' : 's'}` : sprintsToday.length ? `${sprintsToday.length} sessions today` : 'Start a focus block',
      },
      {
        href: '/lantern.html',
        sub: retros.length > 0 ? `${retros.length} insight${retros.length === 1 ? '' : 's'} & retros` : 'Review & improve',
      },
    ];
    cards.forEach((card, i) => {
      const spec = specs[i];
      if (!spec) return;
      card.classList.add('p-home-card-link');
      card.setAttribute('role', 'link');
      card.tabIndex = 0;
      const subEl = card.querySelector<HTMLElement>(':scope > div:last-child');
      if (subEl) subEl.textContent = spec.sub;
      card.onclick = () => {
        location.href = spec.href;
      };
      card.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          location.href = spec.href;
        }
      };
    });
  }
}
