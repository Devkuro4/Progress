import { onAuthStateChanged, signOut, auth, type User } from './localAuth';
import {
  createTeamSpace,
  ensureUserAndPersonalSpace,
  fetchSnapshot,
  joinSpaceByInviteCode,
  loadDemoWorkspace,
  subscribeSnapshot,
  updateMemberProfile,
  type SnapshotPayload,
} from './localService';
import type * as T from '../types/progress';
import { avatarCircle, clearAndAppend, el, memberColor, notify, openDialog, promptDialog } from './ui';

export interface AppContext {
  screen: T.ScreenId;
  user: User;
  spaceId: string;
  snapshot: SnapshotPayload;
  profile: T.UserPublicProfile;
  space: T.WorkspaceSpace | null | undefined;
  members: T.WorkspaceMember[];
  role: T.WorkspaceRole;
  writable: boolean;
  manager: boolean;
  isDemo: boolean;
  switchSpace: (spaceId: string) => void;
  reload: () => Promise<void>;
}

const ROUTES = ['home', 'workspace', 'junctions', 'sprint', 'ship', 'lantern', 'harbor', 'teams', 'settings'] as const;

export function screenHref(name: string): string {
  return name === 'signin' ? '/' : `/${name}.html`;
}

export function selectedSpaceStorageKey(uid: string): string {
  return `progress-space:${uid}`;
}

function wireNavigation(screen: T.ScreenId) {
  const nav = document.querySelector<HTMLElement>('nav');
  if (!nav) return;
  const links = [...nav.querySelectorAll<HTMLAnchorElement>('a')];
  links.forEach((link, idx) => {
    const label = (link.getAttribute('aria-label') || link.querySelector('.lbl')?.textContent || link.textContent || '').trim().toLowerCase();
    const routeName = (ROUTES as readonly string[]).includes(label) ? label : ROUTES[idx];
    if (routeName) {
      link.href = screenHref(routeName);
      if (routeName === screen) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    }
  });
}

function showErrorBanner(message: string, onRetry: () => void) {
  document.documentElement.classList.remove('p-loading');
  document.getElementById('p-error-banner')?.remove();
  const retryBtn = el('button', { type: 'button', class: 'p-retry-btn' }, 'Retry');
  retryBtn.addEventListener('click', () => {
    document.getElementById('p-error-banner')?.remove();
    document.documentElement.classList.add('p-loading');
    onRetry();
  });
  const banner = el(
    'div',
    { id: 'p-error-banner', class: 'p-error-banner', role: 'alert' },
    el('div', {}, el('b', { style: 'display:block;font-size:15px;' }, 'Unable to load workspace'), el('span', { style: 'font-size:14px;color:#4A4A63;' }, message)),
    retryBtn
  );
  const root = document.body.firstElementChild;
  if (root) root.prepend(banner);
  else document.body.prepend(banner);
}

let activePopover: HTMLElement | null = null;
function closePopover() {
  activePopover?.remove();
  activePopover = null;
}

document.addEventListener('click', (e) => {
  if (!activePopover) return;
  const target = e.target as Node | null;
  if (target && !activePopover.contains(target) && !(target as HTMLElement).closest?.('.p-ws-wrap, [data-p-avatar-trigger]')) {
    closePopover();
  }
});

function mountHeaderControls(
  ctx: AppContext,
  onSelectSpace: (id: string) => void
) {
  if (ctx.screen === 'confetti') return;
  const header =
    document.querySelector<HTMLElement>('header') ||
    document.querySelector<HTMLElement>('div:has(> nav.pnav)') ||
    document.querySelector<HTMLElement>('body > div > div:first-child');
  if (!header) return;
  header.classList.add('p-header');
  header.setAttribute('data-p-header', '1');

  // Apply theme
  const theme = ctx.profile.preferences?.theme || 'light';
  document.documentElement.setAttribute('data-theme', theme);

  // Locate workspace switcher button
  const wsButton =
    header.querySelector<HTMLButtonElement>('button[data-p-ws-btn]') ||
    [...header.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('▾') || b.textContent?.includes('workspace') || b.textContent?.includes('Hub'));

  if (wsButton) {
    wsButton.dataset.pWsBtn = '1';
    wsButton.classList.add('p-ws-btn');
    if (!wsButton.parentElement?.classList.contains('p-ws-wrap')) {
      const wrap = el('span', { class: 'p-ws-wrap' });
      wsButton.replaceWith(wrap);
      wrap.append(wsButton);
    }
    const wrap = wsButton.parentElement!;
    const activeName = ctx.space?.name || 'Personal workspace';
    clearAndAppend(
      wsButton,
      ctx.screen !== 'home'
        ? el('span', { style: `width:12px;height:12px;border-radius:50%;background:${ctx.space?.personal ? '#FFD23F' : '#4ECDC4'};border:2px solid #1B1B2F;flex:none;` })
        : null,
      el('span', {}, activeName),
      ctx.isDemo ? el('span', { class: 'p-ws-badge' }, 'Demo') : null,
      el('span', { 'aria-hidden': 'true' }, '▾')
    );

    wsButton.onclick = (e) => {
      e.stopPropagation();
      if (activePopover && activePopover.dataset.kind === 'ws') {
        closePopover();
        return;
      }
      closePopover();
      const pop = el('div', { class: 'p-popover', 'data-kind': 'ws' });
      pop.append(el('div', { class: 'p-popover-title' }, 'Workspaces'));

      for (const s of ctx.snapshot.spaces) {
        const item = el(
          'button',
          { type: 'button', class: 'p-popover-item', 'aria-current': s.spaceId === ctx.spaceId ? 'true' : 'false' },
          el('span', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;' }, s.spaceName),
          s.demoKey ? el('span', { class: 'p-ws-badge' }, 'Demo') : s.personal ? el('span', { style: 'font-size:12px;color:#4A4A63;' }, 'Personal') : el('span', { style: 'font-size:12px;color:#4A4A63;' }, 'Team')
        );
        item.addEventListener('click', () => {
          closePopover();
          onSelectSpace(s.spaceId);
        });
        pop.append(item);
      }

      pop.append(el('div', { class: 'p-popover-sep' }));

      const createBtn = el('button', { type: 'button', class: 'p-popover-item' }, '+ Create team workspace');
      createBtn.addEventListener('click', () => {
        closePopover();
        promptDialog({
          title: 'Create team workspace',
          submitLabel: 'Create workspace',
          fields: [{ name: 'name', label: 'Team name', placeholder: 'e.g. Studio Five' }],
          onSubmit: async (vals, close) => {
            if (!vals.name.trim()) throw new Error('Enter a team name.');
            const id = await createTeamSpace(ctx.user.uid, ctx.profile, vals.name.trim());
            close();
            notify(`Created "${vals.name.trim()}"`, 'success');
            onSelectSpace(id);
          },
        });
      });

      const joinBtn = el('button', { type: 'button', class: 'p-popover-item' }, 'Join with invite code');
      joinBtn.addEventListener('click', () => {
        closePopover();
        promptDialog({
          title: 'Join a team workspace',
          submitLabel: 'Join workspace',
          fields: [{ name: 'code', label: 'Invite code', placeholder: 'Paste invite code' }],
          onSubmit: async (vals, close) => {
            const id = await joinSpaceByInviteCode(ctx.user.uid, ctx.profile, vals.code.trim());
            close();
            notify('Joined workspace', 'success');
            onSelectSpace(id);
          },
        });
      });

      const demoBtn = el('button', { type: 'button', class: 'p-popover-item' }, 'Explore design demo workspace');
      demoBtn.addEventListener('click', async () => {
        closePopover();
        try {
          const { spaceId } = await loadDemoWorkspace();
          notify('Loaded Progress Design Demo', 'success');
          onSelectSpace(spaceId);
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Could not load demo.', 'error');
        }
      });

      const brainstormBtn = el('button', { type: 'button', class: 'p-popover-item' }, 'Open Live Brainstorm →');
      brainstormBtn.addEventListener('click', () => {
        location.href = screenHref('brainstorm');
      });

      const signOutBtn = el('button', { type: 'button', class: 'p-popover-item', style: 'color:#C81E4A;' }, 'Sign out');
      signOutBtn.addEventListener('click', async () => {
        closePopover();
        await signOut(auth);
        location.replace(screenHref('signin'));
      });

      pop.append(createBtn, joinBtn, demoBtn, brainstormBtn, el('div', { class: 'p-popover-sep' }), signOutBtn);
      wrap.append(pop);
      activePopover = pop;
    };
  }

  // Wire right-hand header controls (live indicator + member avatar stack)
  if (ctx.screen === 'home') {
    const avatarBadge = header.querySelector<HTMLElement>(':scope > span');
    if (avatarBadge) {
      avatarBadge.dataset.pAvatarTrigger = '1';
      avatarBadge.style.cursor = 'pointer';
      avatarBadge.style.background = ctx.profile.accentColor || '#6B4DF0';
      avatarBadge.textContent = ctx.profile.initials || ctx.profile.displayName.slice(0, 2).toUpperCase();
      avatarBadge.title = `${ctx.profile.displayName} · Click for profile & sign out`;
      avatarBadge.onclick = (e) => openProfilePopover(e, avatarBadge, ctx);
    }
  } else {
    const rightGroup = header.querySelector<HTMLElement>(':scope > div:last-child');
    if (rightGroup) {
      const liveWrap = rightGroup.querySelector<HTMLElement>(':scope > span:first-child');
      if (liveWrap) {
        const openBoards = (ctx.snapshot.boards || []).filter((b) => !b.done).length;
        clearAndAppend(
          liveWrap,
          el('span', { style: 'width:10px;height:10px;border-radius:50%;background:#1E9E6A;display:inline-block;' }),
          el('span', {}, openBoards > 0 ? 'live' : 'ready')
        );
        liveWrap.style.cursor = 'pointer';
        liveWrap.title = 'Open Live Brainstorm';
        liveWrap.onclick = () => {
          location.href = screenHref('brainstorm');
        };
      }
      const stack = rightGroup.querySelector<HTMLElement>(':scope > div:last-child');
      if (stack) {
        stack.dataset.pAvatarTrigger = '1';
        stack.style.cursor = 'pointer';
        const shownMembers = ctx.members.length ? ctx.members.slice(0, 4) : [{ uid: ctx.user.uid, displayName: ctx.profile.displayName, initials: ctx.profile.initials, accentColor: ctx.profile.accentColor, role: ctx.role, inviteCodeUsed: '' }];
        clearAndAppend(
          stack,
          ...shownMembers.map((m, idx) =>
            avatarCircle(m.initials, memberColor(m.uid, ctx.members, idx), 36, idx > 0, `${m.displayName} (${m.role})`)
          )
        );
        stack.onclick = (e) => openProfilePopover(e, stack, ctx);
      }
    }
  }
}

function openProfilePopover(e: Event, anchor: HTMLElement, ctx: AppContext) {
  e.stopPropagation();
  if (activePopover && activePopover.dataset.kind === 'profile') {
    closePopover();
    return;
  }
  closePopover();
  const pop = el('div', { class: 'p-popover p-popover-right', 'data-kind': 'profile' });
  const me = ctx.members.find((m) => m.uid === ctx.user.uid);
  pop.append(
    el('div', { style: 'padding:4px 6px;' },
      el('div', { style: 'font-weight:700;font-size:15px;' }, ctx.profile.displayName),
      el('div', { style: 'font-size:12px;color:#4A4A63;' }, `${ctx.user.email} · ${ctx.role}`)
    ),
    el('div', { class: 'p-popover-sep' }),
    el('div', { class: 'p-popover-title' }, 'Availability')
  );
  const availChoices: [T.MemberAvailability, string][] = [
    ['available', 'Available'],
    ['focus', 'Deep focus'],
    ['away', 'Away'],
    ['offline', 'Offline'],
  ];
  for (const [val, label] of availChoices) {
    const item = el(
      'button',
      { type: 'button', class: 'p-popover-item', 'aria-current': (me?.availability || 'available') === val ? 'true' : 'false' },
      label
    );
    item.addEventListener('click', async () => {
      closePopover();
      try {
        await updateMemberProfile(ctx.spaceId, ctx.user.uid, { availability: val });
        await ctx.reload();
        notify(`Status set to ${label}`, 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to update status.', 'error');
      }
    });
    pop.append(item);
  }
  pop.append(el('div', { class: 'p-popover-sep' }));
  const settingsBtn = el('button', { type: 'button', class: 'p-popover-item' }, 'Settings & preferences');
  settingsBtn.addEventListener('click', () => {
    location.href = screenHref('settings');
  });
  const signOutBtn = el('button', { type: 'button', class: 'p-popover-item', style: 'color:#C81E4A;' }, 'Sign out');
  signOutBtn.addEventListener('click', async () => {
    closePopover();
    await signOut(auth);
    location.replace(screenHref('signin'));
  });
  pop.append(settingsBtn, signOutBtn);

  const header = anchor.closest('header, [data-p-header]') || document.body;
  header.append(pop);
  activePopover = pop;
}

export function startAuthenticatedScreen(
  screen: T.ScreenId,
  onRender: (ctx: AppContext) => void | Promise<void>
) {
  wireNavigation(screen);
  let unsub: (() => void) | undefined;
  let currentUser: User | null = null;
  let currentSpaceId = '';
  let lastSnapshot: SnapshotPayload | null = null;

  const pickSpaceId = (spaces: T.UserSpaceMembershipIndex[], prefs?: T.UserPreferences): string => {
    if (!spaces.length) return '';
    const urlSpace = new URLSearchParams(location.search).get('space');
    if (urlSpace && spaces.some((s) => s.spaceId === urlSpace)) return urlSpace;
    const saved = currentUser ? sessionStorage.getItem(selectedSpaceStorageKey(currentUser.uid)) || localStorage.getItem(selectedSpaceStorageKey(currentUser.uid)) : '';
    if (saved && spaces.some((s) => s.spaceId === saved)) return saved;
    if (prefs?.defaultSpaceId && spaces.some((s) => s.spaceId === prefs.defaultSpaceId)) return prefs.defaultSpaceId;
    return spaces[0].spaceId;
  };

  const renderFromSnapshot = async (snap: SnapshotPayload) => {
    if (!currentUser) return;
    lastSnapshot = snap;
    const members = snap.members || [];
    const me = members.find((m) => m.uid === currentUser!.uid);
    const role: T.WorkspaceRole = me?.role || 'owner';
    const ctx: AppContext = {
      screen,
      user: currentUser,
      spaceId: currentSpaceId,
      snapshot: snap,
      profile: snap.profile,
      space: snap.space,
      members,
      role,
      writable: role !== 'viewer',
      manager: role === 'owner' || role === 'admin',
      isDemo: Boolean(snap.space?.demoKey),
      switchSpace: (nextId: string) => void connectSpace(nextId),
      reload: async () => {
        const fresh = await fetchSnapshot(currentSpaceId);
        ctx.snapshot = fresh;
        ctx.profile = fresh.profile;
        ctx.space = fresh.space;
        ctx.members = fresh.members || [];
        await renderFromSnapshot(fresh);
      },
    };
    mountHeaderControls(ctx, (nextId) => void connectSpace(nextId));
    await onRender(ctx);
    document.documentElement.classList.remove('p-loading');
  };

  const connectSpace = async (spaceId: string) => {
    if (!currentUser) return;
    currentSpaceId = spaceId;
    sessionStorage.setItem(selectedSpaceStorageKey(currentUser.uid), spaceId);
    localStorage.setItem(selectedSpaceStorageKey(currentUser.uid), spaceId);
    unsub?.();
    try {
      const first = await fetchSnapshot(spaceId);
      await renderFromSnapshot(first);
      unsub = subscribeSnapshot(spaceId, (snap) => {
        void renderFromSnapshot(snap);
      });
    } catch (error) {
      showErrorBanner(
        error instanceof Error ? error.message : 'Unable to reach Progress server.',
        () => void connectSpace(spaceId)
      );
    }
  };

  const bootUser = async (user: User) => {
    currentUser = user;
    try {
      const profile = await ensureUserAndPersonalSpace(user);
      const baseSnap = await fetchSnapshot('');
      const initialSpaceId = pickSpaceId(baseSnap.spaces, profile.preferences);
      if (!initialSpaceId) {
        await renderFromSnapshot(baseSnap);
        return;
      }
      await connectSpace(initialSpaceId);
    } catch (error) {
      showErrorBanner(
        error instanceof Error ? error.message : 'Could not load your workspace.',
        () => void bootUser(user)
      );
    }
  };

  onAuthStateChanged(auth, (user) => {
    unsub?.();
    if (!user) {
      const next = encodeURIComponent(location.pathname + location.search);
      location.replace(next && next !== '%2F' ? `/?next=${next}` : '/');
      return;
    }
    void bootUser(user);
  });

  // Expose dialog helper for convenience if needed
  void openDialog;
  void lastSnapshot;
}
