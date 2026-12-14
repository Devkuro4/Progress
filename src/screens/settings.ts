import {
  toggleCalendarIntegration,
  updateSpaceGithubRepo,
  updateUserPreferences,
  updateUserProfile,
} from '../lib/localService';
import type { AppContext } from '../lib/shell';
import type * as T from '../types/progress';
import {
  avatarCircle,
  clearAndAppend,
  el,
  notify,
  openDialog,
  promptDialog,
  relativeTime,
} from '../lib/ui';

type CategoryFilter = 'all' | 'personalization' | 'privacy' | 'permissions' | 'integrations' | 'notifications';

let activeCategory: CategoryFilter = 'all';
let draftPrefs: T.UserPreferences | null = null;
let draftName = '';
let draftColor = '';
let lastUid = '';

function getDraft(ctx: AppContext): T.UserPreferences {
  if (!draftPrefs || lastUid !== ctx.user.uid) {
    lastUid = ctx.user.uid;
    draftPrefs = { ...(ctx.profile.preferences || {}) };
    draftName = ctx.profile.displayName;
    draftColor = ctx.profile.accentColor || '#6B4DF0';
  }
  return draftPrefs;
}

function setToggleVisual(toggleEl: HTMLElement | null | undefined, on: boolean) {
  if (!toggleEl) return;
  toggleEl.style.background = on ? '#4ECDC4' : '#fff';
  toggleEl.style.justifyContent = on ? 'flex-end' : 'flex-start';
  toggleEl.style.cursor = 'pointer';
}

export function renderSettings(ctx: AppContext) {
  const main = document.getElementById('m');
  const aside = document.getElementById('a');
  if (!main || !aside) return;

  const draft = getDraft(ctx);

  // 1. Hero Controls
  const hero = main.children[0] as HTMLElement | undefined;
  if (hero) {
    const btns = [...hero.querySelectorAll<HTMLButtonElement>('button')];
    const saveBtn = btns.find((b) => b.textContent?.includes('Save changes'));
    const discardBtn = btns.find((b) => b.textContent?.includes('Discard'));
    if (saveBtn) {
      saveBtn.onclick = async () => {
        saveBtn.disabled = true;
        try {
          if (draftName.trim() !== ctx.profile.displayName || draftColor !== ctx.profile.accentColor) {
            await updateUserProfile(ctx.user.uid, draftName.trim() || ctx.profile.displayName, draftColor || '#6B4DF0', ctx.snapshot.spaces.map((s) => s.spaceId));
          }
          await updateUserPreferences(ctx.user.uid, draft, ctx.spaceId);
          draftPrefs = null;
          await ctx.reload();
          notify('Settings saved', 'success');
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
        } finally {
          saveBtn.disabled = false;
        }
      };
    }
    if (discardBtn) {
      discardBtn.onclick = () => {
        draftPrefs = { ...(ctx.profile.preferences || {}) };
        draftName = ctx.profile.displayName;
        draftColor = ctx.profile.accentColor || '#6B4DF0';
        renderSettings(ctx);
        notify('Changes discarded', 'info');
      };
    }
  }

  // 2. Category Pills & Cards
  const settingsWrap = main.children[1] as HTMLElement | undefined;
  if (settingsWrap) {
    const pillRow = settingsWrap.children[0] as HTMLElement | undefined;
    const stack = settingsWrap.children[1] as HTMLElement | undefined;

    if (pillRow) {
      const cats: [CategoryFilter, string][] = [
        ['personalization', 'Personalization'],
        ['privacy', 'Privacy'],
        ['permissions', 'Permissions'],
        ['integrations', 'Integrations'],
        ['notifications', 'Notifications'],
      ];
      clearAndAppend(
        pillRow,
        ...cats.map(([id, label]) => {
          const isCurrent = activeCategory === id || (activeCategory === 'all' && id === 'personalization');
          const b = el(
            'button',
            {
              type: 'button',
              style: `min-height:40px;box-sizing:border-box;padding:0 16px;border-radius:99px;border:2px solid #1B1B2F;background:${
                isCurrent ? '#FFD23F' : '#fff'
              };display:flex;align-items:center;gap:8px;font:600 14px Schibsted Grotesk,sans-serif;cursor:pointer;`,
            },
            label
          );
          b.onclick = () => {
            activeCategory = activeCategory === id ? 'all' : id;
            renderSettings(ctx);
          };
          return b;
        })
      );
    }

    if (stack) {
      const personalCard = stack.children[0] as HTMLElement | undefined;
      const privacyCard = stack.children[1] as HTMLElement | undefined;
      const permsCard = stack.children[2] as HTMLElement | undefined;
      const intCard = stack.children[3] as HTMLElement | undefined;
      const notifCard = aside.children[0] as HTMLElement | undefined;

      if (personalCard) personalCard.style.display = activeCategory === 'all' || activeCategory === 'personalization' ? 'flex' : 'none';
      if (privacyCard) privacyCard.style.display = activeCategory === 'all' || activeCategory === 'privacy' ? 'flex' : 'none';
      if (permsCard) permsCard.style.display = activeCategory === 'all' || activeCategory === 'permissions' ? 'flex' : 'none';
      if (intCard) intCard.style.display = activeCategory === 'all' || activeCategory === 'integrations' ? 'flex' : 'none';
      if (notifCard) notifCard.style.boxShadow = activeCategory === 'notifications' ? '4px 4px 0 #FFD23F' : '';

      // Personalization dropdown tiles
      if (personalCard) {
        const tilesRow = personalCard.children[1] as HTMLElement | undefined;
        if (tilesRow) {
          const defaultSpaceObj = ctx.snapshot.spaces.find((s) => s.spaceId === draft.defaultSpaceId) || ctx.snapshot.spaces[0];
          const themeLabel = draft.theme === 'warm' ? 'Warm' : draft.theme === 'contrast' ? 'Contrast' : 'Light';
          const items: { label: string; value: string; onClick: () => void }[] = [
            {
              label: 'Morning briefing',
              value: draft.briefingTime || '8:30 AM',
              onClick: () => {
                promptDialog({
                  title: 'Morning briefing & profile',
                  fields: [
                    { name: 'displayName', label: 'Display name', value: draftName },
                    {
                      name: 'briefingTime',
                      label: 'Morning briefing time',
                      type: 'select',
                      value: draft.briefingTime || '8:30 AM',
                      options: [
                        ['8:00 AM', '8:00 AM'],
                        ['8:30 AM', '8:30 AM'],
                        ['9:00 AM', '9:00 AM'],
                        ['10:00 AM', '10:00 AM'],
                      ],
                    },
                  ],
                  onSubmit: (vals, close) => {
                    draftName = vals.displayName.trim() || draftName;
                    draft.briefingTime = vals.briefingTime;
                    close();
                    renderSettings(ctx);
                  },
                });
              },
            },
            {
              label: 'Default workspace',
              value: defaultSpaceObj?.spaceName || 'Personal',
              onClick: () => {
                promptDialog({
                  title: 'Default workspace on sign-in',
                  fields: [
                    {
                      name: 'spaceId',
                      label: 'Workspace',
                      type: 'select',
                      value: draft.defaultSpaceId || defaultSpaceObj?.spaceId || '',
                      options: ctx.snapshot.spaces.map((s) => [s.spaceId, s.spaceName] as [string, string]),
                    },
                  ],
                  onSubmit: (vals, close) => {
                    draft.defaultSpaceId = vals.spaceId;
                    close();
                    renderSettings(ctx);
                  },
                });
              },
            },
            {
              label: 'Theme',
              value: themeLabel,
              onClick: () => {
                const order: ('light' | 'warm' | 'contrast')[] = ['light', 'warm', 'contrast'];
                const next = order[(order.indexOf((draft.theme as 'light' | 'warm' | 'contrast') || 'light') + 1) % order.length];
                draft.theme = next;
                document.documentElement.setAttribute('data-theme', next);
                renderSettings(ctx);
              },
            },
          ];

          clearAndAppend(
            tilesRow,
            ...items.map((it) => {
              const box = el(
                'button',
                {
                  type: 'button',
                  style: 'flex:1;padding:12px 14px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;text-align:left;cursor:pointer;color:#1B1B2F;',
                },
                el('div', { style: 'font-size:12px;color:#4A4A63;' }, it.label),
                el('div', { style: 'font-weight:700;margin-top:4px;' }, `${it.value} ▾`)
              );
              box.onclick = it.onClick;
              return box;
            })
          );
        }
      }

      // Privacy 4 pill switches
      if (privacyCard) {
        const keys: (keyof T.UserPreferences)[] = ['keepHarborPrivate', 'shareActivity', 'showEvidence', 'aiAdvisory'];
        keys.forEach((key, idx) => {
          const row = privacyCard.children[idx + 1] as HTMLElement | undefined;
          const toggle = row?.querySelector<HTMLElement>(':scope > span:last-child');
          const curVal = Boolean(draft[key] ?? true);
          setToggleVisual(toggle, curVal);
          if (toggle) {
            toggle.onclick = () => {
              if (key === 'keepHarborPrivate') {
                notify('Harbor entries are always private in local mode.', 'info');
                return;
              }
              (draft as Record<string, unknown>)[key] = !(draft[key] ?? true);
              renderSettings(ctx);
            };
          }
        });
      }

      // Integrations 3 cards
      if (intCard) {
        const cardsRow = intCard.children[1] as HTMLElement | undefined;
        if (cardsRow) {
          const ghCard = cardsRow.children[0] as HTMLElement | undefined;
          const calCard = cardsRow.children[1] as HTMLElement | undefined;
          const hostCard = cardsRow.children[2] as HTMLElement | undefined;

          if (ghCard) {
            const desc = ghCard.children[1] as HTMLElement | undefined;
            const pill = ghCard.querySelector<HTMLElement>('span');
            const repo = ctx.space?.githubRepo || '';
            if (desc) desc.textContent = repo ? `Linked: ${repo}` : 'Commits, pull requests, reviews and issues';
            if (pill) {
              pill.textContent = repo ? 'Saved' : 'Save repo';
              pill.style.background = repo ? '#4ECDC4' : '#fff';
            }
            ghCard.style.cursor = ctx.writable ? 'pointer' : 'default';
            ghCard.onclick = () => {
              if (!ctx.writable) return;
              promptDialog({
                title: 'GitHub repository',
                submitLabel: 'Save repo',
                fields: [{ name: 'repo', label: 'owner/repo', value: repo, placeholder: 'e.g. progress-app/progress-workspace' }],
                onSubmit: async (vals, close) => {
                  await updateSpaceGithubRepo(ctx.spaceId, vals.repo.trim());
                  close();
                  await ctx.reload();
                  notify(vals.repo.trim() ? `Saved ${vals.repo.trim()}. Live GitHub activity is not connected yet.` : 'Removed repository', 'success');
                },
              });
            };
          }

          if (calCard) {
            const pill = calCard.querySelector<HTMLElement>('span');
            const connected = !!ctx.space?.calendarConnected;
            if (pill) {
              pill.textContent = connected ? 'Local calendar on' : 'Enable local calendar';
              pill.style.background = connected ? '#4ECDC4' : '#fff';
            }
            calCard.style.cursor = ctx.manager ? 'pointer' : 'default';
            calCard.onclick = async () => {
              if (!ctx.manager) {
                notify('Only workspace owners/admins can change integrations.', 'info');
                return;
              }
              await toggleCalendarIntegration(ctx.spaceId, !connected);
              await ctx.reload();
              notify(!connected ? 'Local deadlines enabled. External calendar sync is not connected.' : 'Local calendar disabled', 'info');
            };
          }

          if (hostCard) {
            const desc = hostCard.children[1] as HTMLElement | undefined;
            const pill = hostCard.querySelector<HTMLElement>('span');
            if (desc) desc.textContent = 'Local storage and live collaboration';
            if (pill) {
              pill.textContent = 'Connected';
              pill.style.background = '#4ECDC4';
            }
          }
        }
      }
    }
  }

  // 3. Aside Sidebar
  const aChildren = [...aside.children] as HTMLElement[];
  // a[0]: Notifications 3 switches
  if (aChildren[0]) {
    const notifKeys: (keyof T.UserPreferences)[] = ['dailyBriefing', 'blockerAlerts', 'weeklyLantern'];
    notifKeys.forEach((key, idx) => {
      const row = aChildren[0].children[idx + 1] as HTMLElement | undefined;
      const toggle = row?.querySelector<HTMLElement>(':scope > span:last-child');
      const cur = Boolean(draft[key] ?? true);
      setToggleVisual(toggle, cur);
      if (toggle) {
        toggle.onclick = () => {
          (draft as Record<string, unknown>)[key] = !(draft[key] ?? true);
          renderSettings(ctx);
        };
      }
    });
  }

  // a[1]: Fairness -> View my contribution record
  if (aChildren[1]) {
    const btn = aChildren[1].querySelector('button');
    if (btn) {
      btn.onclick = () => {
        const myRecords = (ctx.snapshot.records || []).filter(
          (r) => r.authorId === ctx.user.uid || r.completedBy === ctx.user.uid
        );
        openDialog('My contribution record', (close, container) => {
          container.append(
            el('p', { style: 'margin:0;color:#4A4A63;font-size:14px;' }, `${ctx.profile.displayName} · ${myRecords.length} workspace items authored or completed`),
            ...myRecords.slice(0, 10).map((r) =>
              el(
                'div',
                { style: 'display:flex;justify-content:space-between;padding:8px 10px;border:2px solid #1B1B2F;border-radius:10px;font-size:13px;' },
                el('b', {}, `${r.kind}: ${r.title}`),
                el('span', { style: 'color:#4A4A63;' }, relativeTime(r.updatedAt))
              )
            ),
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

  // a[2]: Audit log
  if (aChildren[2]) {
    const list = aChildren[2].children[1] as HTMLElement | undefined;
    if (list) {
      const entries = ctx.space?.auditLog || [];
      clearAndAppend(
        list,
        ...(entries.length
          ? entries.slice(0, 5).map((entry) =>
              el(
                'div',
                { style: 'display:flex;gap:10px;align-items:flex-start;' },
                avatarCircle(entry.actorInitials || entry.actorName.slice(0, 1).toUpperCase(), entry.actorColor || '#6B4DF0', 30),
                el(
                  'div',
                  { style: 'flex:1;font-size:14px;line-height:1.4;' },
                  el('b', {}, entry.actorName),
                  ` ${entry.summary}`,
                  el('div', { style: 'font-size:12px;color:#4A4A63;' }, relativeTime(entry.createdAt))
                )
              )
            )
          : [el('div', { style: 'font-size:14px;color:#4A4A63;' }, 'No workspace audit events recorded yet.')])
      );
    }
  }
}
