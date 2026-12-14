import { onAuthStateChanged, signInLocal, signOut, auth, type User, type Unsubscribe } from './lib/localAuth';
import {
  addRecordComment,
  createBoard,
  createTeamSpace,
  deleteExperiment,
  deleteHarborEntry,
  deleteRecordComment,
  deleteWorkspaceRecord,
  ensureUserAndPersonalSpace,
  joinSpaceByInviteCode,
  rotateInviteCode,
  saveExperiment,
  saveHarborEntry,
  saveSprintSession,
  saveWorkspaceRecord,
  sendDirectMessage,
  sendTeamMessage,
  subscribeDecisionVotes,
  subscribeDirectMessages,
  subscribeExperiments,
  subscribeHarborEntries,
  subscribeIdeaVotes,
  subscribeRecordComments,
  subscribeSpace,
  subscribeSpaceBoards,
  subscribeSpaceMembers,
  subscribeSpaceRecords,
  subscribeSprintSessions,
  subscribeTeamMessages,
  subscribeUserSpaces,
  toggleBoardDone,
  toggleDecisionVote,
  toggleIdeaVote,
  updateMemberProfile,
  updateMemberRole,
  updateSpaceGithubRepo,
  updateUserProfile,
} from './lib/localService';
import { mindMap, showPeers } from './mind-map';
import { mountScreen } from './screen-layout';
import {
  ACCENT_COLORS,
  STICKY_COLORS,
  type BrainstormBoard,
  type BrainstormNodeType,
  type DecisionVote,
  type DirectMessage,
  type ExperimentEntry,
  type HarborEntry,
  type IdeaVote,
  type MemberAvailability,
  type PeerCursor,
  type Point2D,
  type RecordComment,
  type RecordKind,
  type RoundState,
  type SprintRoomState,
  type SprintSession,
  type TeamMessage,
  type UserPublicProfile,
  type UserSpaceMembershipIndex,
  type WorkspaceMember,
  type WorkspaceRecord,
  type WorkspaceRole,
  type WorkspaceSpace,
} from './types/progress';

const screen = document.body.dataset.screen || 'signin';
const routes = [
  'home',
  'workspace',
  'junctions',
  'sprint',
  'ship',
  'lantern',
  'harbor',
  'teams',
  'settings',
];
const route = (name: string) => (name === 'signin' ? '/' : `/${name}.html`);
const byText = (text: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('button, a')].find(
    (node) => node.textContent?.trim() === text
  );

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  attributes: Record<string, string> = {}
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function button(label: string, handler: () => unknown, attributes: Record<string, string> = {}): HTMLButtonElement {
  const node = element('button', label, { type: 'button', ...attributes });
  node.addEventListener('click', () => {
    void handler();
  });
  return node;
}

function field(
  name: string,
  label: string,
  options: Record<string, string | number> = {}
): HTMLInputElement {
  const attrs: Record<string, string> = { name, placeholder: label, 'aria-label': label };
  for (const [k, v] of Object.entries(options)) attrs[k] = String(v);
  return element('input', undefined, attrs);
}

function select(
  name: string,
  label: string,
  choices: [string, string][]
): HTMLSelectElement {
  const node = element('select', undefined, { name, 'aria-label': label });
  for (const [id, title] of choices) {
    node.append(element('option', title, { value: id }));
  }
  return node;
}

function form(
  fields: HTMLElement[],
  label: string,
  submit: (data: Record<string, string>, formEl: HTMLFormElement) => unknown
): HTMLFormElement {
  const node = element('form');
  const submitBtn = element('button', label, { type: 'submit' });
  node.append(...fields, submitBtn);
  node.addEventListener('submit', async (event) => {
    event.preventDefault();
    submitBtn.disabled = true;
    try {
      const data: Record<string, string> = {};
      new FormData(node).forEach((val, key) => {
        data[key] = typeof val === 'string' ? val : '';
      });
      await submit(data, node);
    } finally {
      submitBtn.disabled = false;
    }
  });
  return node;
}

function formatRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(totalSec / 60)).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}`;
}

const AVAILABILITY_LABELS: Record<MemberAvailability, string> = {
  available: 'Available',
  focus: 'Deep focus',
  away: 'Away',
  offline: 'Offline',
};

// --- Sign-in Screen ---
if (screen === 'signin') {
  const google = byText('Continue with Google') as HTMLButtonElement | undefined;
  const signin = byText('Sign in') as HTMLButtonElement | undefined;
  const message = element('p', '', { id: 'progress-login-status', role: 'status' });
  const email = document.querySelector<HTMLInputElement>('#email');
  const password = document.querySelector<HTMLInputElement>('#password');
  if (email) email.autocomplete = 'email';
  if (password) password.autocomplete = 'current-password';

  if (signin) signin.after(message);
  else if (google) google.after(message);

  const inviteCode = new URLSearchParams(location.search).get('invite');

  const doLocalSignIn = async (create = false) => {
    if (signin) signin.disabled = true;
    message.textContent = create ? 'Creating local account…' : 'Signing in…';
    try {
      await signInLocal(email?.value || '', password?.value || '', create);
      sessionStorage.removeItem('progress-space');
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : 'Unable to sign in.';
      if (signin) signin.disabled = false;
    }
  };
  if (google) google.hidden = true;
  signin?.addEventListener('click', event => { event.preventDefault(); void doLocalSignIn(); });
  password?.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); void doLocalSignIn(); }
  });
  const signup = button('Create local account', () => doLocalSignIn(true), {'data-progress-signup':''});
  message.after(signup);
  byText('Create or join a workspace')?.addEventListener('click', event => {
    event.preventDefault();
    message.textContent = 'Create a local account with your email and a password of at least 8 characters. Use Teams to create or join a workspace.';
    email?.focus();
  });

  onAuthStateChanged(auth, async (user) => {
    if (!user) return;
    try {
      await ensureUserAndPersonalSpace(user);
      location.replace(
        inviteCode ? `/teams.html?invite=${encodeURIComponent(inviteCode)}` : route('home')
      );
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : 'Unable to load account.';
    }
  });
} else {
  void runApp();
}

// --- Authenticated App Screens ---
async function runApp() {
  const nav = document.querySelector<HTMLElement>('nav');
  [...(nav?.querySelectorAll<HTMLAnchorElement>('a') || [])].forEach((link, index) => {
    const name = (link.getAttribute('aria-label') || link.textContent?.trim() || '').toLowerCase();
    if (routes.includes(name)) link.href = route(name);
    else if (routes[index]) link.href = route(routes[index]);
  });

  const panel = element('section', undefined, {
    id: 'progress-panel',
    'aria-label': 'Progress workspace',
  });
  const bar = element('div', undefined, { class: 'progress-session' });
  const status = element('p', 'Loading workspace…', {
    role: 'status',
    'data-progress-status': '',
  });
  const body = element('div');
  const layout = mountScreen(screen, nav, panel, bar, status, body);
  if (screen === 'home') panel.append(body);

  const focusedScreen = ['brainstorm', 'junctions', 'teams', 'lantern', 'sprint'].includes(screen);
  const boardScreen = screen === 'brainstorm' || screen === 'junctions';

  function fitBoard() {
    const stage = panel.querySelector<HTMLElement>('.canvas-scroll');
    if (!stage) return;
    const firstEl = document.body.firstElementChild as HTMLElement | null;
    const pageScale = (firstEl ? Number(getComputedStyle(firstEl).zoom) : 1) || 1;
    const top = stage.getBoundingClientRect().top + window.scrollY;
    const available = (document.documentElement.clientHeight - top - 12) / pageScale;
    stage.style.maxHeight = `${Math.max(120, Math.floor(available))}px`;
  }

  if (boardScreen) {
    window.addEventListener('resize', fitBoard);
    new ResizeObserver(fitBoard).observe(status);
    document.fonts.ready.then(fitBoard);
  }

  const params = new URLSearchParams(location.search);
  const invite = params.get('invite');
  const focusRecordId = params.get('focus') || '';
  let focusHandled = false;
  if (screen === 'brainstorm' && params.has('space')) {
    sessionStorage.setItem('progress-space', params.get('space')!);
  }

  let selectedBoard = params.get('board') || sessionStorage.getItem('progress-board') || '';
  let mode: 'select' | 'draw' = 'select';
  let boardZoom = 1;
  let peers: PeerCursor[] = [];
  let ws: WebSocket | null = null;
  let lastCursorSent = 0;
  let roundState: RoundState | null = null;
  let sprintRoomState: SprintRoomState | null = null;
  let activeSprintRoomId = '';

  let sessionUser: User | null = null;
  let profile: UserPublicProfile | null = null;
  let userSpaces: UserSpaceMembershipIndex[] = [];
  let activeSpaceId = sessionStorage.getItem('progress-space') || '';
  let activeSpace: WorkspaceSpace | null = null;
  let members: WorkspaceMember[] = [];
  let boards: BrainstormBoard[] = [];
  let records: WorkspaceRecord[] = [];
  let votes: DecisionVote[] = [];
  let ideaVotes: IdeaVote[] = [];
  let comments: RecordComment[] = [];
  let teamMessages: TeamMessage[] = [];
  let directMessages: DirectMessage[] = [];
  let harborEntries: HarborEntry[] = [];
  let sprintSessions: SprintSession[] = [];
  let experiments: ExperimentEntry[] = [];

  type EditTarget =
    | {
        kind: RecordKind | 'wellbeing' | 'journal' | 'experiment';
        id: string;
        title: string;
        text: string;
        referenceId?: string;
        assigneeId?: string;
        assigneeIds?: string[];
        nodeType?: BrainstormNodeType;
        dueDate?: string;
        estimateMinutes?: number;
        tags?: string;
        x?: number;
        y?: number;
        done?: boolean;
        color?: string;
        mood?: string;
      }
    | undefined;
  type AssistResult = {
    headline: string;
    summary: string;
    points: string[];
    connections: string[];
    nextStep: string;
  };
  interface GitHubSummary {
    repo: string;
    commitCount: number;
    openPrCount: number;
    mergedPrCount: number;
    openIssueCount: number;
    closedIssueCount: number;
    contributors: { author: string; commits: number; prs: number; issues: number }[];
    commits: { sha: string; message: string; author: string; date: string; url: string }[];
    pulls: { number: number; title: string; state: string; author: string; url: string }[];
    issues: { number: number; title: string; state: string; author: string; url: string }[];
  }

  let edit: EditTarget;
  let briefingResult: { source: string; summary: string; nextAction?: string; highlights?: string[] } | null = null;
  const assistResults: Partial<Record<string, AssistResult>> = {};
  let githubData: GitHubSummary | null = null;
  let githubRepoLoaded = '';
  let githubLoading = false;

  // Screen sub-states
  let workspaceSearch = '';
  let workspaceTab: 'notes' | 'docs' = 'notes';
  let shipTab: 'roadmap' | 'goals' = 'roadmap';
  let sprintTab: 'solo' | 'group' = 'solo';
  let teamsTab: 'contributions' | 'directory' | 'messaging' | 'calendar' = 'contributions';
  let activeChannel = 'general';
  let activeDmUid = '';
  let teamRangeDays = 0;
  const expandedMembers = new Set<string>();
  const openCommentThreads = new Set<string>();
  let wordSpark = '';
  const SPARK_WORDS = [
    'Lighthouse',
    'Shortcut',
    'Clockwork',
    'Harbor',
    'Bridge',
    'Telescope',
    'Anchor',
    'Mosaic',
    'Compass',
    'Prism',
    'Seedling',
    'Lantern',
  ];

  let spaceUnsubs: Unsubscribe[] = [];
  let userUnsubs: Unsubscribe[] = [];

  function cleanupSpaceSubscriptions() {
    for (const u of spaceUnsubs) u();
    spaceUnsubs = [];
  }

  function cleanupUserSubscriptions() {
    for (const u of userUnsubs) u();
    userUnsubs = [];
  }

  function closeWebSocket() {
    if (ws && ws.readyState <= 1) ws.close();
    ws = null;
  }

  async function connectPresence(roomOverride?: string) {
    closeWebSocket();
    if (!['brainstorm', 'sprint'].includes(screen) || !sessionUser || !profile || !activeSpaceId) {
      return;
    }
    const boardRoom =
      screen === 'sprint'
        ? activeSprintRoomId || 'sprint_lobby'
        : selectedBoard || 'default';
    const targetRoom = roomOverride || boardRoom;
    const token = await sessionUser.getIdToken().catch(() => null);
    if (!token) return;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${location.host}/ws`);
    ws = socket;

    socket.onopen = () => {
      if (socket.readyState !== 1) return;
      socket.send(
        JSON.stringify({
          type: 'auth',
          token,
          spaceId: activeSpaceId,
          boardId: targetRoom,
          name: profile?.displayName || 'Teammate',
          color: profile?.accentColor || '#6B4DF0',
        })
      );
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type: string;
          peers?: PeerCursor[];
          uid?: string;
          name?: string;
          initials?: string;
          color?: string;
          x?: number | null;
          y?: number | null;
          round?: RoundState | null;
          sprint?: SprintRoomState | null;
        };
        if (msg.type === 'presence:state' && Array.isArray(msg.peers)) {
          peers = msg.peers.filter((p) => p.uid !== sessionUser?.uid);
          if (screen === 'sprint') scheduleRender();
        } else if (msg.type === 'cursor:moved' && msg.uid && msg.uid !== sessionUser?.uid) {
          const rest = peers.filter((p) => p.uid !== msg.uid);
          peers = [
            ...rest,
            {
              uid: msg.uid,
              name: msg.name || 'Teammate',
              initials: msg.initials || 'T',
              color: msg.color || '#6B4DF0',
              x: msg.x ?? null,
              y: msg.y ?? null,
            },
          ];
        } else if (msg.type === 'round:state') {
          roundState = msg.round && msg.round.endsAt > Date.now() ? msg.round : null;
          scheduleRender(true);
          return;
        } else if (msg.type === 'sprint:state') {
          sprintRoomState = msg.sprint
            ? {
                ...msg.sprint,
                participants: peers.map((p) => ({ uid: p.uid, name: p.name })),
              }
            : null;
          scheduleRender(true);
          return;
        }
        const badge = panel.querySelector('[data-presence]');
        if (badge) {
          badge.textContent = peers.length
            ? `With you: ${[...new Set(peers.map((p) => p.name))].join(', ')}`
            : screen === 'sprint'
            ? 'Solo in this room — invite teammates to focus together'
            : 'You’re alone on this board';
        }
        showPeers(panel.querySelector<HTMLElement>('.canvas'), peers);
      } catch {
        // ignore malformed presence frame
      }
    };
  }

  function sendCursor(x: number | null, y: number | null) {
    const now = performance.now();
    if (x !== null && now - lastCursorSent < 65) return;
    lastCursorSent = now;
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'cursor:moved', x, y }));
    }
  }

  function sendWsMessage(payload: Record<string, unknown>) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  }

  async function loadGithubActivity(repo: string, quiet = false) {
    if (!repo || !sessionUser || githubLoading) return;
    githubLoading = true;
    githubRepoLoaded = repo;
    if (!quiet) status.textContent = `Fetching GitHub activity for ${repo}…`;
    try {
      const token = await sessionUser.getIdToken();
      const res = await fetch(`/api/github/activity?repo=${encodeURIComponent(repo)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as GitHubSummary & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Unable to load GitHub activity.');
      githubData = data;
      if (!quiet) status.textContent = `Synced ${data.commits.length} commits and ${data.pulls.length} PRs from ${repo}.`;
      scheduleRender(true);
    } catch (error) {
      githubData = null;
      if (!quiet) {
        status.textContent = error instanceof Error ? error.message : 'Unable to fetch GitHub repository.';
      }
    } finally {
      githubLoading = false;
    }
  }

  function selectSpace(spaceId: string) {
    if (!spaceId || spaceId === activeSpaceId) return;
    activeSpaceId = spaceId;
    sessionStorage.setItem('progress-space', spaceId);
    if (screen === 'brainstorm') {
      history.replaceState(null, '', route('brainstorm'));
      selectedBoard = '';
      peers = [];
      roundState = null;
      sessionStorage.removeItem('progress-board');
    }
    edit = undefined;
    briefingResult = null;
    githubData = null;
    githubRepoLoaded = '';
    activeChannel = 'general';
    activeDmUid = '';
    subscribeToActiveSpace(spaceId);
    if (screen === 'brainstorm' || screen === 'sprint') void connectPresence();
  }

  function subscribeToActiveSpace(spaceId: string) {
    cleanupSpaceSubscriptions();
    if (!spaceId || !sessionUser) return;
    spaceUnsubs = [
      subscribeSpace(spaceId, (s) => {
        activeSpace = s;
        if (!s?.githubRepo) {
          githubData = null;
          githubRepoLoaded = '';
        } else if (s.githubRepo !== githubRepoLoaded && ['teams', 'settings'].includes(screen)) {
          void loadGithubActivity(s.githubRepo, true);
        }
        scheduleRender();
      }),
      subscribeSpaceMembers(spaceId, (m) => {
        members = m;
        scheduleRender();
      }),
      subscribeSpaceBoards(spaceId, (b) => {
        boards = b;
        scheduleRender();
      }),
      subscribeSpaceRecords(spaceId, (r) => {
        records = r;
        if (focusRecordId && !focusHandled) {
          const target = r.find((rec) => rec.id === focusRecordId);
          if (target) {
            if (target.kind === 'doc') workspaceTab = 'docs';
            if (target.kind === 'goal') shipTab = 'goals';
            if ((target.kind === 'idea' || target.kind === 'board_summary') && target.boardId) {
              selectedBoard = target.boardId;
              sessionStorage.setItem('progress-board', target.boardId);
            }
          }
        }
        scheduleRender();
      }),
      subscribeDecisionVotes(spaceId, (v) => {
        votes = v;
        scheduleRender();
      }),
      subscribeIdeaVotes(spaceId, (v) => {
        ideaVotes = v;
        scheduleRender();
      }),
      subscribeRecordComments(spaceId, (c) => {
        comments = c;
        scheduleRender();
      }),
      subscribeTeamMessages(spaceId, (m) => {
        teamMessages = m;
        scheduleRender();
      }),
      subscribeDirectMessages(spaceId, sessionUser.uid, (d) => {
        directMessages = d;
        scheduleRender();
      }),
    ];
  }

  const timerKey = () => `progress-timer-${profile?.uid || 'anon'}`;
  const getTimer = (): {
    start: number;
    title: string;
    minutes: number;
    paused?: number | null;
    taskId?: string;
  } | null => {
    try {
      return JSON.parse(localStorage.getItem(timerKey()) || 'null');
    } catch {
      return null;
    }
  };
  const setTimer = (
    val: { start: number; title: string; minutes: number; paused?: number | null; taskId?: string } | null
  ) => {
    localStorage.setItem(timerKey(), JSON.stringify(val));
  };

  function updateClock() {
    const display = panel.querySelector('[data-clock]');
    if (display && profile) {
      const t = getTimer();
      const elapsed = Math.floor(((t?.paused || Date.now()) - (t?.start || Date.now())) / 1000);
      const remaining = Math.max(0, (t?.minutes ?? (params.has('recovery') ? 10 : 25)) * 60 - elapsed);
      display.textContent = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(
        remaining % 60
      ).padStart(2, '0')}`;
    }

    const roundDisplay = panel.querySelector('[data-round-clock]');
    if (roundDisplay) {
      if (roundState && roundState.endsAt > Date.now()) {
        roundDisplay.textContent = `Round "${roundState.title}" (${roundState.startedBy}): ${formatRemaining(
          roundState.endsAt - Date.now()
        )}`;
      } else if (roundState) {
        roundState = null;
        roundDisplay.textContent = 'Timed round finished — review and vote on ideas.';
      }
    }

    const groupDisplay = panel.querySelector('[data-group-clock]');
    if (groupDisplay) {
      if (sprintRoomState && sprintRoomState.endsAt > Date.now()) {
        groupDisplay.textContent = `${sprintRoomState.title} · ${formatRemaining(
          sprintRoomState.endsAt - Date.now()
        )} left (started by ${sprintRoomState.startedBy})`;
      } else if (sprintRoomState) {
        sprintRoomState = null;
        groupDisplay.textContent = 'Group focus session completed.';
      }
    }
  }

  let renderQueued = false;
  function scheduleRender(force = false) {
    const canvas = panel.querySelector<HTMLElement>('.canvas');
    if (!force && canvas?.dataset.interacting) return;
    const editing =
      body.contains(document.activeElement) &&
      document.activeElement?.matches('input, textarea, select');
    if (!force && editing) return;
    if (renderQueued) return;
    renderQueued = true;
    queueMicrotask(() => {
      renderQueued = false;
      render();
    });
  }

  const go = (name: string) => location.assign(route(name));

  function screenForRecordKind(kind: RecordKind): string {
    switch (kind) {
      case 'note':
      case 'doc':
      case 'source':
        return 'workspace';
      case 'idea':
      case 'stroke':
      case 'board_summary':
        return 'brainstorm';
      case 'decision':
        return 'junctions';
      case 'retrospective':
        return 'lantern';
      case 'announcement':
      case 'event':
        return 'teams';
      case 'sprint_room':
        return 'sprint';
      case 'team_reflection':
        return 'harbor';
      default:
        return 'ship';
    }
  }

  function openSourceRecord(target: WorkspaceRecord) {
    const dest = screenForRecordKind(target.kind);
    const url = new URL(route(dest), location.origin);
    url.searchParams.set('space', activeSpaceId);
    url.searchParams.set('focus', target.id);
    if ((target.kind === 'idea' || target.kind === 'board_summary') && target.boardId) {
      url.searchParams.set('board', target.boardId);
    }
    location.assign(url.pathname + url.search);
  }

  function getLineageChain(item: WorkspaceRecord): WorkspaceRecord[] {
    const chain: WorkspaceRecord[] = [];
    const seen = new Set<string>([item.id]);
    let curId = item.referenceId;
    while (curId && !seen.has(curId) && chain.length < 5) {
      seen.add(curId);
      const found = records.find((r) => r.id === curId);
      if (!found) break;
      chain.push(found);
      curId = found.referenceId;
    }
    return chain;
  }

  function currentRole(): WorkspaceRole {
    if (!profile) return 'viewer';
    return members.find((m) => m.uid === profile?.uid)?.role || 'member';
  }

  function isAssignedToMember(item: WorkspaceRecord, uid: string): boolean {
    return item.assigneeId === uid || (Array.isArray(item.assigneeIds) && item.assigneeIds.includes(uid));
  }

  function render() {
    if (!profile || !sessionUser || !activeSpaceId) return;
    const role = currentRole();
    const myUid = profile.uid;
    const myMember = members.find((m) => m.uid === myUid);
    const currentSpaceName =
      activeSpace?.name ||
      userSpaces.find((s) => s.spaceId === activeSpaceId)?.spaceName ||
      'Workspace';
    const isPersonalSpace =
      activeSpace?.personal ??
      userSpaces.find((s) => s.spaceId === activeSpaceId)?.personal ??
      true;

    const chooser = select(
      'space',
      'Workspace',
      userSpaces.map((s) => [s.spaceId, s.spaceName])
    );
    chooser.value = activeSpaceId;
    chooser.onchange = () => selectSpace(chooser.value);

    bar.replaceChildren(
      chooser,
      element(
        'span',
        `${profile.displayName}${myMember?.availability ? ` (${AVAILABILITY_LABELS[myMember.availability] || 'Available'})` : ''}`
      ),
      button('Sign out', async () => {
        await signOut(auth);
        location.assign('/');
      })
    );

    const sidebar = layout.sidebar;
    if (screen !== 'home') {
      sidebar.replaceChildren();
      const card = element('section', undefined, { class: 'progress-card' });
      sidebar.append(card);
      card.append(
        element('h2', screen === 'brainstorm' ? 'In this brainstorm' : 'Workspace'),
        element('p', `${currentSpaceName}${isPersonalSpace ? ' (Personal)' : ' (Team)'}`),
        element(
          'p',
          members
            .map((m) => `${m.displayName}${m.availability && m.availability !== 'available' ? ` [${AVAILABILITY_LABELS[m.availability]}]` : ''}`)
            .join(' · ')
        )
      );
      if (screen === 'brainstorm') {
        card.append(
          element(
            'p',
            'Drag a card to move it. Click a card to edit, vote, comment, or link it to another idea.'
          )
        );
        if (layout.celebration && boards.find((b) => b.id === selectedBoard)?.done) {
          card.append(layout.celebration);
        }
      }
      if (screen === 'harbor') {
        card.append(
          element('p', 'Check-ins and journal entries above are strictly private to you.'),
          button('Start a recovery break', () => location.assign('/sprint.html?recovery=1'))
        );
        if (!isPersonalSpace && role !== 'viewer') {
          const teamRefCard = element('section', undefined, { class: 'progress-card' });
          teamRefCard.append(
            element('h2', 'Optional team reflection'),
            element('p', `Shared inside ${currentSpaceName} (optional — private journal stays private).`),
            form(
              [
                field('title', 'Team reflection headline', { required: '', maxlength: 200 }),
                element('textarea', '', {
                  name: 'text',
                  placeholder: 'What clarity or boundary helps our team today?',
                  maxlength: '4000',
                }),
              ],
              'Share team reflection',
              (data) =>
                runAction(
                  () =>
                    saveWorkspaceRecord(activeSpaceId, profile!, {
                      kind: 'team_reflection',
                      title: data.title,
                      text: data.text,
                    }),
                  'Shared with team.'
                )
            )
          );
          for (const tr of records.filter((r) => r.kind === 'team_reflection').slice(0, 6)) {
            const row = element('article', undefined, { class: 'record' });
            row.append(
              element('strong', tr.title),
              element('p', `By ${tr.authorName}`),
              ...(tr.text ? [element('p', tr.text)] : [])
            );
            if (['owner', 'admin'].includes(role) || tr.authorId === myUid) {
              row.append(
                button('Delete', () =>
                  runAction(() => deleteWorkspaceRecord(activeSpaceId, tr.id), 'Removed.')
                )
              );
            }
            teamRefCard.append(row);
          }
          sidebar.append(teamRefCard);
        }
      }
      if (screen === 'ship') {
        const tasks = records.filter((r) => r.kind === 'task');
        const goals = records.filter((r) => r.kind === 'goal');
        const openBlockers = records.filter((r) => r.kind === 'blocker' && !r.done);
        card.append(
          element('p', `${tasks.filter((t) => t.done).length} delivered · ${tasks.filter((t) => !t.done).length} open`),
          element('p', `${goals.filter((g) => g.done).length}/${goals.length} goals achieved`),
          element('p', `${openBlockers.length} active blockers`)
        );
      }
    }

    const scroller = panel.querySelector('.canvas-scroll');
    const scroll = scroller ? ([scroller.scrollLeft, scroller.scrollTop] as const) : null;

    let content: HTMLElement = body;
    let primary: HTMLElement = body;
    let rail: HTMLElement = body;
    body.replaceChildren();

    if (focusedScreen) {
      body.classList.add('progress-focused-content');
      primary = element('div', undefined, { class: 'progress-primary' });
      rail = element('div', undefined, { class: 'progress-rail' });
      body.append(primary, rail);
    }

    const useCard = (key: string, title: string, destination: HTMLElement = primary) => {
      content = layout.slots[key] || element('section', undefined, { class: 'progress-card' });
      content.replaceChildren(element('h2', title));
      destination.append(content);
    };

    const byKind = (kind: RecordKind) =>
      records.filter(
        (item) =>
          item.kind === kind &&
          (screen !== 'brainstorm' ||
            !['idea', 'stroke', 'board_summary'].includes(kind) ||
            (item.boardId || '') === selectedBoard)
      );

    const memberNames = Object.fromEntries(members.map((m) => [m.uid, m.displayName]));

    const runAction = async (fn: () => Promise<unknown>, report = 'Saved.') => {
      status.textContent = '';
      try {
        const res = await fn();
        edit = undefined;
        status.textContent = report;
        scheduleRender(true);
        return res;
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : 'Unable to save.';
        return null;
      }
    };

    const requestAssist = async (
      assistMode: string,
      payload: { prompt?: string; items?: unknown[]; metrics?: Record<string, unknown> },
      loadingLabel = 'Thinking…'
    ) => {
      status.textContent = loadingLabel;
      try {
        const token = await sessionUser!.getIdToken();
        const res = await fetch('/api/assist', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: assistMode,
            spaceName: currentSpaceName,
            spaceId: activeSpaceId,
            ...payload,
          }),
        });
        const data = (await res.json()) as Partial<AssistResult> & { error?: string };
        if (!res.ok) throw new Error(data.error || 'Unable to generate AI insight.');
        assistResults[assistMode] = {
          headline: data.headline || 'AI Analysis',
          summary: data.summary || '',
          points: Array.isArray(data.points) ? data.points : [],
          connections: Array.isArray(data.connections) ? data.connections : [],
          nextStep: data.nextStep || '',
        };
        status.textContent = '';
        scheduleRender(true);
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : 'Unable to reach AI assistant.';
      }
    };

    const renderAssistResult = (assistMode: string, target: HTMLElement = content) => {
      const res = assistResults[assistMode];
      if (!res) return;
      const box = element('article', undefined, { class: 'record' });
      box.append(element('strong', res.headline));
      if (res.summary) box.append(element('p', res.summary));
      for (const pt of res.points) {
        box.append(element('p', `• ${pt}`));
      }
      for (const conn of res.connections) {
        box.append(element('p', `⇄ ${conn}`));
      }
      if (res.nextStep) box.append(element('p', `Next: ${res.nextStep}`));
      target.append(box);
    };

    const renderCommentSection = (recordId: string, target: HTMLElement) => {
      const threadComments = comments.filter((c) => c.recordId === recordId);
      const isOpen = openCommentThreads.has(recordId);
      target.append(
        button(
          `${isOpen ? 'Hide' : 'Comments'} (${threadComments.length})`,
          () => {
            if (openCommentThreads.has(recordId)) openCommentThreads.delete(recordId);
            else openCommentThreads.add(recordId);
            scheduleRender(true);
          }
        )
      );
      if (!isOpen) return;
      const box = element('div');
      for (const c of threadComments) {
        const line = element('p', `${c.authorName}: ${c.text}`);
        if (role !== 'viewer' && (['owner', 'admin'].includes(role) || c.authorId === myUid)) {
          line.append(
            ' ',
            button('×', () => runAction(() => deleteRecordComment(activeSpaceId, c.id), 'Comment removed.'))
          );
        }
        box.append(line);
      }
      if (role !== 'viewer') {
        box.append(
          form(
            [field('comment', 'Add a comment', { required: '', maxlength: 1000 })],
            'Post',
            (data) =>
              runAction(() => addRecordComment(activeSpaceId, recordId, profile!, data.comment), 'Comment added.')
          )
        );
      }
      target.append(box);
    };

    const renderRecordForm = (
      kind: RecordKind,
      titleLabel: string,
      extraFields: (rec: EditTarget) => HTMLElement[] = () => [],
      references: WorkspaceRecord[] = []
    ) => {
      if (role === 'viewer') return;
      const rec = edit?.kind === kind ? edit : undefined;
      const titleInput = field('title', titleLabel, {
        required: '',
        maxlength: 200,
        value: rec?.title ?? '',
      });
      if (rec) titleInput.dataset.edit = '';
      const notes = element('textarea', rec?.text ?? '', {
        name: 'text',
        'aria-label': kind === 'idea' ? 'Details or image URL' : 'Details',
        placeholder: kind === 'idea' ? 'Details (or https:// image URL for image card)' : 'Details',
        maxlength: '4000',
      });
      const fields: HTMLElement[] = [titleInput, notes, ...extraFields(rec)];
      if (references.length) {
        const refMap = new Map(references.map((r) => [r.id, r.referenceId || '']));
        const wouldCycle = (candidateId: string): boolean => {
          if (!rec?.id) return false;
          let cur: string | undefined = candidateId;
          const seen = new Set<string>();
          while (cur && !seen.has(cur)) {
            if (cur === rec.id) return true;
            seen.add(cur);
            cur = refMap.get(cur);
          }
          return false;
        };
        const ref = select('referenceId', 'Link to', [
          ['', 'No link'],
          ...references
            .filter((r) => r.id !== rec?.id && !wouldCycle(r.id))
            .map((r) => [r.id, r.title] as [string, string]),
        ]);
        ref.value = rec?.referenceId ?? '';
        fields.push(ref);
      }

      const controls = form(fields, rec ? 'Save changes' : `Add ${titleLabel.toLowerCase()}`, async (data, formEl) => {
        const checkedAssignees = [...formEl.querySelectorAll<HTMLInputElement>('input[name="assigneeIds"]:checked')].map(
          (box) => box.value
        );
        const assigneeIds = checkedAssignees.length
          ? checkedAssignees
          : data.assigneeId
          ? [data.assigneeId]
          : [];
        const primaryAssigneeId = assigneeIds[0] || '';
        const assigneeNameStr = assigneeIds.map((uid) => memberNames[uid] || 'Member').join(', ');
        const authorName = data.anonymous === 'anon' ? 'Anonymous' : undefined;
        const estimateMinutes = data.estimateMinutes ? Number(data.estimateMinutes) : rec?.estimateMinutes;

        await runAction(async () => {
          await saveWorkspaceRecord(activeSpaceId, profile!, {
            id: rec?.id,
            kind,
            title: data.title,
            text: data.text,
            authorName,
            boardId: kind === 'idea' ? selectedBoard : '',
            referenceId: data.referenceId || '',
            assigneeId: primaryAssigneeId,
            assigneeName: assigneeNameStr,
            assigneeIds,
            nodeType: (data.nodeType as BrainstormNodeType) || rec?.nodeType || 'sticky',
            dueDate: data.dueDate !== undefined ? data.dueDate : rec?.dueDate,
            estimateMinutes,
            tags: data.tags !== undefined ? data.tags : rec?.tags,
            done: rec?.done,
            x: data.x !== undefined ? Number(data.x) : rec?.x,
            y: data.y !== undefined ? Number(data.y) : rec?.y,
            color: data.color || rec?.color,
          });
        });
      });

      if (rec) {
        controls.append(
          button('Cancel', () => {
            edit = undefined;
            scheduleRender(true);
          })
        );
      }
      content.append(controls);
    };

    const renderRecordList = (
      kind: RecordKind,
      {
        complete = false,
        editable = true,
        filterText = '',
        convertToProject = false,
        withComments = false,
        allowCollaborativeComplete = false,
      }: {
        complete?: boolean;
        editable?: boolean;
        filterText?: string;
        convertToProject?: boolean;
        withComments?: boolean;
        allowCollaborativeComplete?: boolean;
      } = {}
    ) => {
      const needle = filterText.trim().toLowerCase();
      const filtered = byKind(kind).filter((item) =>
        !needle
          ? true
          : item.title.toLowerCase().includes(needle) ||
            item.text.toLowerCase().includes(needle) ||
            (item.tags || '').toLowerCase().includes(needle)
      );
      if (needle && filtered.length === 0) {
        content.append(element('p', `No matching ${kind}s.`));
      }
      for (const item of filtered) {
        const row = element('article', undefined, {
          class: 'record',
          'data-record-id': item.id,
          'data-search-text': `${item.title} ${item.text} ${item.tags || ''}`.toLowerCase(),
        });
        if (focusRecordId && item.id === focusRecordId) {
          row.dataset.focusedRecord = 'true';
        }
        row.append(element('strong', `${item.done ? '✓ ' : ''}${item.title}`));
        if (item.text) row.append(element('p', item.text));
        const metaBits: string[] = [];
        if (item.authorName) metaBits.push(`By ${item.authorName}`);
        if (item.dueDate) metaBits.push(`Due ${item.dueDate}`);
        if (item.estimateMinutes) metaBits.push(`${item.estimateMinutes}m est.`);
        if (item.tags) metaBits.push(`Tags: ${item.tags}`);
        if (metaBits.length) row.append(element('p', metaBits.join(' · ')));

        const lineage = getLineageChain(item);
        if (lineage.length) {
          const trail = element('p', 'Trace: ');
          for (const [idx, ancestor] of lineage.entries()) {
            if (idx > 0) trail.append(' ← ');
            trail.append(
              button(
                `${ancestor.kind}: ${ancestor.title}`,
                () => openSourceRecord(ancestor),
                { class: 'progress-link-inline', title: `Open ${ancestor.kind} source` }
              )
            );
          }
          row.append(trail);
        }

        const assignees =
          Array.isArray(item.assigneeIds) && item.assigneeIds.length
            ? item.assigneeIds.map((uid) => memberNames[uid] || 'Member').join(', ')
            : item.assigneeName || (item.assigneeId ? memberNames[item.assigneeId] || 'Member' : '');
        if (assignees) {
          row.append(element('p', `Assigned to ${assignees}`));
        }
        if (item.done && item.completedBy) {
          row.append(
            element(
              'p',
              `${kind === 'blocker' ? 'Resolved' : 'Completed'} by ${memberNames[item.completedBy] || 'Teammate'}`
            )
          );
        }

        if (kind === 'decision') {
          const itemVotes = votes.filter((v) => v.decisionId === item.id);
          const myVote = itemVotes.some((v) => v.voterId === myUid);
          row.append(
            element('p', `${itemVotes.length} ${itemVotes.length === 1 ? 'vote' : 'votes'}`)
          );
          if (!item.done && role !== 'viewer') {
            row.append(
              button(myVote ? 'Remove vote' : 'Vote', () =>
                runAction(
                  () => toggleDecisionVote(activeSpaceId, item.id, profile!, myVote),
                  myVote ? 'Vote removed.' : 'Vote recorded.'
                )
              )
            );
          }
          if (convertToProject && role !== 'viewer') {
            row.append(
              button('Convert to project', () =>
                runAction(
                  () =>
                    saveWorkspaceRecord(activeSpaceId, profile!, {
                      kind: 'project',
                      title: item.title,
                      text: item.text
                        ? `${item.text}\n\nOrigin: Decision by ${item.authorName}`
                        : `Origin: Decision by ${item.authorName}`,
                      referenceId: item.id,
                    }),
                  'Converted to Ship project.'
                )
              )
            );
          }
        }
        if (editable && role !== 'viewer') {
          row.append(
            button('Edit', () => {
              edit = {
                kind: item.kind,
                id: item.id,
                title: item.title,
                text: item.text,
                referenceId: item.referenceId,
                assigneeId: item.assigneeId,
                assigneeIds: item.assigneeIds,
                nodeType: item.nodeType,
                dueDate: item.dueDate,
                estimateMinutes: item.estimateMinutes,
                tags: item.tags,
                x: item.x,
                y: item.y,
                done: item.done,
                color: item.color,
              };
              scheduleRender(true);
              body.querySelector<HTMLElement>('form [data-edit]')?.focus();
            })
          );
        }
        const canComplete =
          complete &&
          role !== 'viewer' &&
          (allowCollaborativeComplete ||
            ['owner', 'admin'].includes(role) ||
            item.authorId === myUid ||
            isAssignedToMember(item, myUid));
        if (canComplete) {
          row.append(
            button(
              item.done ? 'Reopen' : kind === 'blocker' ? 'Resolve blocker' : 'Complete',
              () =>
                runAction(() =>
                  saveWorkspaceRecord(activeSpaceId, profile!, {
                    id: item.id,
                    kind: item.kind,
                    title: item.title,
                    text: item.text,
                    referenceId: item.referenceId,
                    assigneeId: item.assigneeId,
                    assigneeName: item.assigneeName,
                    assigneeIds: item.assigneeIds,
                    dueDate: item.dueDate,
                    estimateMinutes: item.estimateMinutes,
                    tags: item.tags,
                    done: !item.done,
                    completedBy: !item.done ? myUid : '',
                    x: item.x,
                    y: item.y,
                    color: item.color,
                  })
                )
            )
          );
        }
        if (role !== 'viewer' && (['owner', 'admin'].includes(role) || item.authorId === myUid)) {
          row.append(
            button('Delete', () =>
              runAction(() => deleteWorkspaceRecord(activeSpaceId, item.id), 'Removed.')
            )
          );
        }
        if (withComments) {
          renderCommentSection(item.id, row);
        }
        content.append(row);
      }
    };

    const renderGraph = (kind: 'idea' | 'decision') => {
      const isIdea = kind === 'idea';
      const items = byKind(kind);
      const closed = isIdea && Boolean(boards.find((b) => b.id === selectedBoard)?.done);
      if (!closed && role !== 'viewer') {
        renderRecordForm(
          kind,
          isIdea ? 'Idea' : 'Decision option',
          (rec) => {
            const idx = items.length;
            const fields: HTMLElement[] = [
              field('x', 'Horizontal position', {
                type: 'number',
                min: 0,
                max: 1000,
                value: rec?.x ?? 20 + (idx % 5) * 180,
              }),
              field('y', 'Vertical position', {
                type: 'number',
                min: 0,
                max: 1000,
                value: rec?.y ?? 20 + (Math.floor(idx / 5) % 11) * 90,
              }),
            ];
            if (isIdea) {
              const typeSel = select('nodeType', 'Card type', [
                ['sticky', 'Sticky note'],
                ['text', 'Text block'],
                ['image', 'Image card (URL in details)'],
              ]);
              typeSel.value = rec?.nodeType || 'sticky';
              const colorSel = select('color', 'Note color', [
                [STICKY_COLORS[0], 'Yellow'],
                [STICKY_COLORS[1], 'Teal'],
                [STICKY_COLORS[2], 'Orange'],
                [STICKY_COLORS[3], 'Pink'],
                [STICKY_COLORS[4], 'Lavender'],
              ]);
              colorSel.value = rec?.color || STICKY_COLORS[idx % STICKY_COLORS.length];
              fields.push(typeSel, colorSel);
              if (!rec) {
                fields.push(
                  select('anonymous', 'Attribution', [
                    ['named', 'Show my name'],
                    ['anon', 'Post anonymously'],
                  ])
                );
              }
            }
            return fields;
          },
          isIdea ? items : [...byKind('idea'), ...items]
        );
      }

      const voteCounts: Record<string, number> = {};
      for (const v of ideaVotes) voteCounts[v.ideaId] = (voteCounts[v.ideaId] || 0) + 1;
      for (const v of votes) voteCounts[v.decisionId] = (voteCounts[v.decisionId] || 0) + 1;

      const commentCounts: Record<string, number> = {};
      for (const c of comments) commentCounts[c.recordId] = (commentCounts[c.recordId] || 0) + 1;

      const scrollerEl = mindMap({
        nodes: items,
        strokes: isIdea ? byKind('stroke') : [],
        board: selectedBoard,
        mode,
        zoom: boardZoom,
        voteCounts,
        commentCounts,
        style: layout.canvas,
        writable: !closed && role !== 'viewer',
        onEdit: (item) => {
          edit = {
            kind: item.kind,
            id: item.id,
            title: item.title,
            text: item.text,
            referenceId: item.referenceId,
            nodeType: item.nodeType,
            x: item.x,
            y: item.y,
            color: item.color,
            done: item.done,
          };
          openCommentThreads.add(item.id);
          scheduleRender(true);
          body.querySelector<HTMLElement>('[data-edit]')?.focus();
        },
        onMove: async (item, x, y) => {
          await runAction(() =>
            saveWorkspaceRecord(activeSpaceId, profile!, {
              id: item.id,
              kind: item.kind,
              title: item.title,
              text: item.text,
              referenceId: item.referenceId,
              nodeType: item.nodeType,
              done: item.done,
              completedBy: item.completedBy,
              x,
              y,
              color: item.color,
            })
          );
        },
        onDraw: async (points: Point2D[]) => {
          await runAction(() =>
            saveWorkspaceRecord(activeSpaceId, profile!, {
              kind: 'stroke',
              title: 'Sketch',
              boardId: selectedBoard,
              points,
            })
          );
        },
        onPointer: (x, y) => sendCursor(x, y),
      });

      content.append(scrollerEl);
      fitBoard();
      showPeers(scrollerEl.querySelector<HTMLElement>('.canvas'), peers);

      if (!isIdea) {
        useCard('options', 'Decision options & analysis', rail);
        content.append(
          button('Challenge assumptions & root cause (AI)', () => {
            const ideas = byKind('idea').slice(0, 12);
            const decisionItems = items.map((d) => ({
              kind: 'decision',
              title: d.title,
              text: d.text,
              done: d.done,
              votes: votes.filter((v) => v.decisionId === d.id).length,
            }));
            void requestAssist(
              'junctions',
              {
                prompt:
                  'Separate facts from assumptions, uncover root causes and risks, and list alternative paths.',
                items: [
                  ...decisionItems,
                  ...ideas.map((i) => ({ kind: 'idea', title: i.title, text: i.text })),
                ],
                metrics: {
                  openDecisions: items.filter((d) => !d.done).length,
                  totalVotes: votes.length,
                },
              },
              'Testing assumptions…'
            );
          })
        );
        renderAssistResult('junctions');
        renderRecordList(kind, {
          complete: true,
          editable: false,
          convertToProject: true,
          withComments: true,
        });
      }
    };

    if (status.textContent === 'Loading workspace…') status.textContent = '';

    switch (screen) {
      case 'home': {
        const openTasks = records.filter((r) => r.kind === 'task' && !r.done);
        const myOpenTasks = openTasks.filter((t) => isAssignedToMember(t, myUid));
        const notesCount = records.filter((r) => r.kind === 'note' || r.kind === 'doc').length;
        const sourcesCount = records.filter((r) => r.kind === 'source').length;
        const openBoardsCount = boards.filter((b) => !b.done).length;
        const openDecisionsCount = records.filter((r) => r.kind === 'decision' && !r.done).length;
        const activeProjectsCount = records.filter((r) => r.kind === 'project' && !r.done).length;
        const openBlockersCount = records.filter((r) => r.kind === 'blocker' && !r.done).length;
        const recentCheckins = records
          .filter((r) => r.kind === 'checkin')
          .slice(0, 6)
          .map((c) => `${c.authorName}: ${c.title}`);
        const upcomingEvents = records
          .filter((r) => r.kind === 'event' || (r.kind === 'task' && !r.done && r.dueDate))
          .slice(0, 6)
          .map((e) => `${e.title}${e.dueDate ? ` (${e.dueDate})` : ''}`);
        const recentAnnouncements = records
          .filter((r) => r.kind === 'announcement')
          .slice(0, 4)
          .map((a) => `${a.authorName}: ${a.title}`);

        if (layout.slots.greeting) {
          layout.slots.greeting.textContent = `Welcome, ${profile.displayName}`;
        }
        content.append(
          element(
            'p',
            `${openTasks.length} open tasks (${myOpenTasks.length} assigned to you) · ${openBlockersCount} blockers · ${openDecisionsCount} open decisions`
          ),
          button('Get workspace briefing', async () => {
            status.textContent = 'Preparing morning briefing…';
            try {
              const token = await sessionUser!.getIdToken();
              const res = await fetch('/api/briefing', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                  spaceName: currentSpaceName,
            spaceId: activeSpaceId,
                  openTaskCount: openTasks.length,
                  assignedToMeCount: myOpenTasks.length,
                  openBoardsCount,
                  openDecisionsCount,
                  activeProjectsCount,
                  openBlockersCount,
                  sprintSessionsCount: sprintSessions.length,
                  tasks: openTasks.slice(0, 20).map((t) => ({
                    title: t.title,
                    assigneeName: t.assigneeName,
                    assignedToMe: isAssignedToMember(t, myUid),
                    dueDate: t.dueDate,
                  })),
                  recentCheckins,
                  upcomingEvents,
                  recentAnnouncements,
                }),
              });
              const data = (await res.json()) as {
                source?: string;
                summary?: string;
                nextAction?: string;
                highlights?: string[];
                error?: string;
              };
              if (!res.ok) throw new Error(data.error || 'Unable to generate briefing.');
              briefingResult = {
                source: data.source || 'Morning Briefing',
                summary: data.summary || '',
                nextAction: data.nextAction,
                highlights: Array.isArray(data.highlights) ? data.highlights : [],
              };
              const highlightText = briefingResult.highlights?.length
                ? `\n• ${briefingResult.highlights.join('\n• ')}`
                : '';
              status.textContent = `${briefingResult.source}\n${briefingResult.summary}${highlightText}${
                briefingResult.nextAction ? `\nNext: ${briefingResult.nextAction}` : ''
              }`;
            } catch (error) {
              status.textContent =
                error instanceof Error ? error.message : 'Unable to fetch briefing.';
            }
          })
        );
        if (briefingResult && !status.textContent) {
          const highlightText = briefingResult.highlights?.length
            ? `\n• ${briefingResult.highlights.join('\n• ')}`
            : '';
          status.textContent = `${briefingResult.source}\n${briefingResult.summary}${highlightText}${
            briefingResult.nextAction ? `\nNext: ${briefingResult.nextAction}` : ''
          }`;
        }

        const cards: [string, string, string][] = [
          ['Workspace', `${notesCount} notes & docs · ${sourcesCount} sources`, 'workspace'],
          ['Live brainstorm', `${openBoardsCount} open sessions`, 'brainstorm'],
          ['Decide', `${openDecisionsCount} open decisions`, 'junctions'],
          ['Focus', `${sprintSessions.length} logged sessions`, 'sprint'],
          ['Ship', `${openTasks.length} open tasks · ${activeProjectsCount} projects`, 'ship'],
        ];
        [...(layout.slots.cards?.children || [])]
          .filter((node) => node.tagName === 'DIV')
          .forEach((card, index) => {
            const [label, detail, to] = cards[index] || [];
            if (!to) {
              (card as HTMLElement).hidden = true;
              return;
            }
            card.replaceChildren(
              element('h2', label),
              element('p', detail),
              element('a', `Open ${label}`, { href: route(to) })
            );
          });
        break;
      }

      case 'workspace': {
        const knowledgeLinks = [...byKind('note'), ...byKind('doc'), ...byKind('source')];
        useCard('notes', 'Knowledge, notes & workflows');
        const tabs = element('div', undefined, { class: 'progress-tabs' });
        tabs.append(
          button(
            'Notes & Scratchpad',
            () => {
              workspaceTab = 'notes';
              scheduleRender(true);
            },
            { 'aria-pressed': String(workspaceTab === 'notes') }
          ),
          button(
            'Shared Docs & Workflows',
            () => {
              workspaceTab = 'docs';
              scheduleRender(true);
            },
            { 'aria-pressed': String(workspaceTab === 'docs') }
          ),
          button('Open live brainstorm', () => go('brainstorm'))
        );
        content.append(tabs);

        const searchField = field('search', 'Search notes, docs, tags, and sources', {
          value: workspaceSearch,
        });
        searchField.addEventListener('input', () => {
          workspaceSearch = searchField.value;
          const q = workspaceSearch.trim().toLowerCase();
          for (const row of body.querySelectorAll<HTMLElement>('[data-search-text]')) {
            row.hidden = Boolean(q && !row.dataset.searchText?.includes(q));
          }
        });
        content.append(searchField);

        if (workspaceTab === 'notes') {
          renderRecordForm(
            'note',
            'Note',
            (rec) => [field('tags', 'Tags (comma separated)', { value: rec?.tags ?? '', maxlength: 120 })],
            knowledgeLinks
          );
          renderRecordList('note', { filterText: workspaceSearch, withComments: true });
        } else {
          renderRecordForm(
            'doc',
            'Document or workflow',
            (rec) => [field('tags', 'Category or workflow tag', { value: rec?.tags ?? '', maxlength: 120 })],
            knowledgeLinks
          );
          renderRecordList('doc', { filterText: workspaceSearch, withComments: true });
        }

        useCard('research', 'Research library & AI synthesis');
        renderRecordForm('source', 'Research source', undefined, knowledgeLinks);
        content.append(
          form(
            [field('question', 'Ask AI to compare sources, find gaps, or build a workflow', {})],
            'Analyze knowledge base (AI)',
            (data) =>
              requestAssist(
                'workspace',
                {
                  prompt:
                    data.question ||
                    'Compare our notes, docs, and research sources, highlight contradictions or gaps, and suggest next connections.',
                  items: knowledgeLinks.slice(0, 30).map((r) => ({
                    kind: r.kind,
                    title: r.title,
                    text: r.text,
                  })),
                },
                'Synthesizing knowledge base…'
              )
          )
        );
        renderAssistResult('workspace');
        renderRecordList('source', { filterText: workspaceSearch, withComments: true });
        break;
      }

      case 'brainstorm': {
        useCard('brainstorm', 'Live mind map');
        content.append(
          button('Open Junctions', () => go('junctions')),
          button('Word spark', () => {
            wordSpark = SPARK_WORDS[Math.floor(Math.random() * SPARK_WORDS.length)];
            status.textContent = `Association spark: ${wordSpark} — how could "${wordSpark}" inspire a fresh angle?`;
          }),
          button(`Zoom −`, () => {
            boardZoom = Math.max(0.7, Math.round((boardZoom - 0.15) * 100) / 100);
            scheduleRender(true);
          }),
          button(`${Math.round(boardZoom * 100)}%`, () => {
            boardZoom = 1;
            scheduleRender(true);
          }),
          button(`Zoom +`, () => {
            boardZoom = Math.min(1.8, Math.round((boardZoom + 0.15) * 100) / 100);
            scheduleRender(true);
          }),
          element(
            'p',
            peers.length
              ? `With you: ${[...new Set(peers.map((p) => p.name))].join(', ')}`
              : 'You’re alone on this board',
            { 'data-presence': '' }
          )
        );

        if (role !== 'viewer') {
          sidebar.firstElementChild?.append(
            form([field('title', 'Brainstorm title', { required: '' })], 'Start brainstorm', async (data) => {
              const id = await runAction(() => createBoard(activeSpaceId, profile!, data.title));
              if (typeof id === 'string') {
                selectedBoard = id;
                sessionStorage.setItem('progress-board', id);
                void connectPresence();
              }
            })
          );
        }

        const boardSelect = select('board', 'Brainstorm session', [
          ['', 'Workspace mind map'],
          ...boards.map((b) => [b.id, `${b.title}${b.done ? ' (Ended)' : ''}`] as [string, string]),
        ]);
        boardSelect.value = selectedBoard;
        boardSelect.onchange = () => {
          selectedBoard = boardSelect.value;
          sessionStorage.setItem('progress-board', selectedBoard);
          edit = undefined;
          peers = [];
          roundState = null;
          void connectPresence();
          scheduleRender(true);
        };
        content.append(boardSelect);

        const currentBoard = boards.find((b) => b.id === selectedBoard);
        if (role !== 'viewer' && !currentBoard?.done) {
          content.append(
            button(mode === 'select' ? 'Draw mode' : 'Select mode', () => {
              mode = mode === 'select' ? 'draw' : 'select';
              scheduleRender(true);
            })
          );
        }

        const shareUrl = new URL('/brainstorm.html', location.origin);
        shareUrl.searchParams.set('space', activeSpaceId);
        if (selectedBoard) shareUrl.searchParams.set('board', selectedBoard);
        content.append(
          button('Copy board link', async () => {
            try {
              await navigator.clipboard.writeText(shareUrl.href);
              status.textContent = 'Board link copied.';
            } catch {
              status.textContent = shareUrl.href;
            }
          })
        );

        if (
          currentBoard &&
          (['owner', 'admin'].includes(role) || currentBoard.authorId === myUid) &&
          role !== 'viewer'
        ) {
          content.append(
            button(currentBoard.done ? 'Reopen brainstorm' : 'End brainstorm', async () => {
              const nextDone = !currentBoard.done;
              await runAction(() => toggleBoardDone(activeSpaceId, currentBoard.id, nextDone));
              if (nextDone) {
                const celebrate = layout.celebration?.querySelector<HTMLInputElement>('input');
                if (celebrate) celebrate.checked = true;
              }
            })
          );
        }

        // Timed Round Controls (real-time via WebSocket)
        if (role !== 'viewer' && !currentBoard?.done) {
          if (roundState && roundState.endsAt > Date.now()) {
            content.append(
              element(
                'p',
                `Round "${roundState.title}" (${roundState.startedBy}): ${formatRemaining(roundState.endsAt - Date.now())}`,
                { 'data-round-clock': '' }
              ),
              button('Stop round', () => sendWsMessage({ type: 'round:stop' }))
            );
          } else {
            content.append(
              form(
                [
                  field('roundTitle', 'Timed round prompt', { value: 'Rapid ideation' }),
                  field('roundMins', 'Minutes', { type: 'number', min: 1, max: 30, value: 3 }),
                ],
                'Start timed round',
                (data) => {
                  sendWsMessage({
                    type: 'round:start',
                    title: data.roundTitle,
                    durationSeconds: Math.max(1, Number(data.roundMins) || 3) * 60,
                  });
                  status.textContent = 'Timed round started for all participants on this board.';
                }
              )
            );
          }
        }

        renderGraph('idea');

        // AI Facilitator, Voting, Comments, Summary History & Idea-to-Action in Brainstorm sidebar
        const boardIdeas = byKind('idea');
        const facilitatorCard = element('section', undefined, { class: 'progress-card' });
        facilitatorCard.append(
          element('h2', 'AI facilitator'),
          button('Cluster & connect (AI)', () =>
            requestAssist(
              'brainstorm',
              {
                prompt: currentBoard
                  ? `Session: ${currentBoard.title}. Cluster ideas, find connections, and ask 2-3 challenging questions.`
                  : 'Workspace mind map. Cluster ideas, find connections, and ask 2-3 challenging questions.',
                items: boardIdeas.slice(0, 30).map((i) => ({
                  kind: 'idea',
                  title: i.title,
                  text: i.text,
                  authorName: i.authorName,
                  votes: ideaVotes.filter((v) => v.ideaId === i.id).length,
                })),
              },
              'Clustering ideas & finding connections…'
            )
          ),
          button('Challenge thinking (AI)', () =>
            requestAssist(
              'brainstorm',
              {
                prompt: 'Pose sharp questions that challenge blind spots without taking over.',
                items: boardIdeas.slice(0, 25).map((i) => ({
                  kind: 'idea',
                  title: i.title,
                  text: i.text,
                })),
              },
              'Generating facilitator questions…'
            )
          )
        );
        renderAssistResult('brainstorm', facilitatorCard);
        if (assistResults.brainstorm && role !== 'viewer') {
          facilitatorCard.append(
            button('Save session summary', () => {
              const res = assistResults.brainstorm!;
              return runAction(
                () =>
                  saveWorkspaceRecord(activeSpaceId, profile!, {
                    kind: 'board_summary',
                    title: `${currentBoard?.title || 'Mind map'} summary`,
                    text: `${res.summary}\n\n${res.points.map((p) => `• ${p}`).join('\n')}\nNext: ${res.nextStep}`,
                    boardId: selectedBoard,
                  }),
                'Session summary saved to history.'
              );
            })
          );
        }

        const summaries = byKind('board_summary');
        if (summaries.length) {
          facilitatorCard.append(element('h2', 'Session summaries'));
          for (const sum of summaries.slice(0, 4)) {
            const box = element('article', undefined, { class: 'record', 'data-record-id': sum.id });
            if (focusRecordId && sum.id === focusRecordId) {
              box.dataset.focusedRecord = 'true';
            }
            box.append(element('strong', sum.title), element('p', sum.text));
            if (role !== 'viewer' && (['owner', 'admin'].includes(role) || sum.authorId === myUid)) {
              box.append(
                button('Delete', () =>
                  runAction(() => deleteWorkspaceRecord(activeSpaceId, sum.id), 'Summary removed.')
                )
              );
            }
            facilitatorCard.append(box);
          }
        }

        if (boardIdeas.length) {
          facilitatorCard.append(element('h2', 'Ideas, votes & actions'));
          for (const idea of boardIdeas.slice(0, 12)) {
            const iVotes = ideaVotes.filter((v) => v.ideaId === idea.id);
            const myIdeaVote = iVotes.some((v) => v.voterId === myUid);
            const row = element('article', undefined, { class: 'record' });
            row.append(
              element('strong', idea.title),
              element('p', `By ${idea.authorName} · ${iVotes.length} votes`)
            );
            if (idea.text) row.append(element('p', idea.text));
            if (role !== 'viewer') {
              row.append(
                button(myIdeaVote ? 'Unvote' : 'Vote', () =>
                  runAction(
                    () => toggleIdeaVote(activeSpaceId, idea.id, profile!, myIdeaVote),
                    myIdeaVote ? 'Vote removed.' : 'Idea upvoted.'
                  )
                ),
                button('To Decision', () =>
                  runAction(
                    () =>
                      saveWorkspaceRecord(activeSpaceId, profile!, {
                        kind: 'decision',
                        title: idea.title,
                        text: idea.text
                          ? `${idea.text}\n\nOrigin: Brainstorm by ${idea.authorName}`
                          : `Origin: Brainstorm by ${idea.authorName}`,
                        referenceId: idea.id,
                      }),
                    'Sent to Junctions.'
                  )
                ),
                button('To Project', () =>
                  runAction(
                    () =>
                      saveWorkspaceRecord(activeSpaceId, profile!, {
                        kind: 'project',
                        title: idea.title,
                        text: idea.text
                          ? `${idea.text}\n\nOrigin: Brainstorm by ${idea.authorName}`
                          : `Origin: Brainstorm by ${idea.authorName}`,
                        referenceId: idea.id,
                      }),
                    'Created project in Ship.'
                  )
                ),
                button('To Task', () =>
                  runAction(
                    () =>
                      saveWorkspaceRecord(activeSpaceId, profile!, {
                        kind: 'task',
                        title: idea.title,
                        text: idea.text
                          ? `${idea.text}\n\nOrigin: Brainstorm by ${idea.authorName}`
                          : `Origin: Brainstorm by ${idea.authorName}`,
                        referenceId: idea.id,
                      }),
                    'Created task in Ship.'
                  )
                )
              );
            }
            renderCommentSection(idea.id, row);
            facilitatorCard.append(row);
          }
        }
        sidebar.append(facilitatorCard);
        break;
      }

      case 'junctions':
        useCard('junctions', 'Decision tree & problem analysis');
        content.append(button('Plan in Ship', () => go('ship')));
        renderGraph('decision');
        break;

      case 'ship': {
        const projects = byKind('project');
        const tasks = byKind('task');
        const goals = byKind('goal');
        const blockers = byKind('blocker');
        if (sidebar.firstElementChild && projects.length) {
          for (const proj of projects.slice(0, 5)) {
            const pTasks = tasks.filter((t) => t.referenceId === proj.id);
            const pDone = pTasks.filter((t) => t.done).length;
            sidebar.firstElementChild.append(
              element('p', `${proj.title}: ${pDone}/${pTasks.length} tasks done`)
            );
          }
        }

        useCard('projects', 'Roadmap, milestones & goals');
        const shipTabs = element('div', undefined, { class: 'progress-tabs' });
        shipTabs.append(
          button(
            `Projects (${projects.length})`,
            () => {
              shipTab = 'roadmap';
              scheduleRender(true);
            },
            { 'aria-pressed': String(shipTab === 'roadmap') }
          ),
          button(
            `Team Goals (${goals.length})`,
            () => {
              shipTab = 'goals';
              scheduleRender(true);
            },
            { 'aria-pressed': String(shipTab === 'goals') }
          )
        );
        content.append(shipTabs);

        if (shipTab === 'roadmap') {
          renderRecordForm(
            'project',
            'Project',
            (rec) => [
              field('dueDate', 'Milestone due date', { type: 'date', value: rec?.dueDate ?? '' }),
            ],
            byKind('decision')
          );
          renderRecordList('project', { complete: true, withComments: true });
        } else {
          renderRecordForm(
            'goal',
            'Team goal',
            (rec) => [
              field('dueDate', 'Target date', { type: 'date', value: rec?.dueDate ?? '' }),
              field('tags', 'Department or focus area', { value: rec?.tags ?? '', maxlength: 120 }),
            ],
            projects
          );
          renderRecordList('goal', { complete: true, withComments: true });
        }

        useCard('tasks', 'Tasks & dependencies');
        renderRecordForm(
          'task',
          'Task',
          (rec) => {
            const selectedSet = new Set(
              rec?.assigneeIds?.length
                ? rec.assigneeIds
                : rec?.assigneeId
                ? [rec.assigneeId]
                : []
            );
            const checksWrap = element('div', undefined, { class: 'progress-checks' });
            checksWrap.append(element('span', 'Assignees:'));
            for (const m of members) {
              const lbl = element('label');
              const box = element('input', undefined, {
                type: 'checkbox',
                name: 'assigneeIds',
                value: m.uid,
              });
              box.checked = selectedSet.has(m.uid);
              lbl.append(box, m.displayName);
              checksWrap.append(lbl);
            }
            return [
              checksWrap,
              field('dueDate', 'Due date', { type: 'date', value: rec?.dueDate ?? '' }),
              field('estimateMinutes', 'Estimate (mins)', {
                type: 'number',
                min: 0,
                max: 10000,
                value: rec?.estimateMinutes ?? 60,
              }),
            ];
          },
          [...projects, ...tasks]
        );
        renderRecordList('task', { complete: true, withComments: true });

        useCard('checkins', 'Daily check-ins, blockers & handover');
        content.append(
          button('Delivery & handover report (AI)', () =>
            requestAssist(
              'ship',
              {
                items: [
                  ...projects.slice(0, 10).map((p) => ({
                    kind: 'project',
                    title: p.title,
                    text: p.text,
                    dueDate: p.dueDate,
                    done: p.done,
                  })),
                  ...tasks.slice(0, 18).map((t) => ({
                    kind: 'task',
                    title: t.title,
                    assigneeName: t.assigneeName,
                    dueDate: t.dueDate,
                    estimateMinutes: t.estimateMinutes,
                    done: t.done,
                  })),
                  ...blockers.slice(0, 8).map((b) => ({
                    kind: 'blocker',
                    title: b.title,
                    text: b.text,
                    done: b.done,
                  })),
                  ...byKind('checkin')
                    .slice(0, 8)
                    .map((c) => ({
                      kind: 'checkin',
                      title: c.title,
                      text: c.text,
                      authorName: c.authorName,
                    })),
                ],
                metrics: {
                  totalTasks: tasks.length,
                  completedTasks: tasks.filter((t) => t.done).length,
                  openBlockers: blockers.filter((b) => !b.done).length,
                  goalsCount: goals.length,
                },
              },
              'Preparing delivery report…'
            )
          )
        );
        renderAssistResult('ship');
        renderRecordForm('checkin', 'Daily check-in (update / plan / blocker)');
        renderRecordList('checkin', { withComments: true });
        if (blockers.length) {
          content.append(element('h2', 'Team blockers'));
          renderRecordList('blocker', {
            complete: true,
            editable: false,
            withComments: true,
            allowCollaborativeComplete: true,
          });
        }
        break;
      }

      case 'sprint': {
        useCard('focus', params.has('recovery') ? 'Recovery break' : 'Focus & execution');
        const sprintTabs = element('div', undefined, { class: 'progress-tabs' });
        sprintTabs.append(
          button(
            'Solo focus',
            () => {
              sprintTab = 'solo';
              scheduleRender(true);
            },
            { 'aria-pressed': String(sprintTab === 'solo') }
          ),
          button(
            'Group focus room',
            () => {
              sprintTab = 'group';
              void connectPresence(activeSprintRoomId || 'sprint_lobby');
              scheduleRender(true);
            },
            { 'aria-pressed': String(sprintTab === 'group') }
          )
        );
        content.append(sprintTabs);

        const openTasks = records.filter((r) => r.kind === 'task' && !r.done);
        const sprintRooms = byKind('sprint_room');
        const openBlockers = records.filter((r) => r.kind === 'blocker' && !r.done);

        if (sprintTab === 'solo') {
          content.append(element('strong', '25:00', { 'data-clock': '' }));
          const currentTimer = getTimer();
          if (!currentTimer) {
            const taskChoice = select('taskId', 'Link to task', [
              ['', 'No linked task'],
              ...openTasks.map((t) => [t.id, t.title] as [string, string]),
            ]);
            const goalInput = field('title', 'Focus goal', {
              required: '',
              value: params.has('recovery') ? 'Recovery break' : '',
            });
            taskChoice.onchange = () => {
              const chosen = openTasks.find((t) => t.id === taskChoice.value);
              if (chosen && !goalInput.value) goalInput.value = chosen.title;
            };
            content.append(
              form(
                [
                  goalInput,
                  taskChoice,
                  field('minutes', 'Minutes', {
                    type: 'number',
                    min: 1,
                    max: 180,
                    value: params.has('recovery') ? 10 : 25,
                    required: '',
                  }),
                ],
                'Start',
                (data) => {
                  setTimer({
                    start: Date.now(),
                    title: data.title,
                    minutes: Number(data.minutes),
                    taskId: data.taskId || undefined,
                  });
                  scheduleRender(true);
                }
              )
            );
          } else {
            const linkedTask = currentTimer.taskId
              ? openTasks.find((t) => t.id === currentTimer.taskId)
              : undefined;
            const finishSoloSession = async (markTaskDone: boolean) => {
              const t = getTimer();
              if (!t) return;
              const seconds = Math.max(0, Math.round(((t.paused || Date.now()) - t.start) / 1000));
              await runAction(async () => {
                await saveSprintSession(
                  myUid,
                  activeSpaceId,
                  params.has('recovery') ? 'recovery' : 'focus',
                  t.title,
                  seconds,
                  t.minutes
                );
                if (markTaskDone && linkedTask && role !== 'viewer') {
                  await saveWorkspaceRecord(activeSpaceId, profile!, {
                    id: linkedTask.id,
                    kind: linkedTask.kind,
                    title: linkedTask.title,
                    text: linkedTask.text,
                    referenceId: linkedTask.referenceId,
                    assigneeId: linkedTask.assigneeId,
                    assigneeName: linkedTask.assigneeName,
                    assigneeIds: linkedTask.assigneeIds,
                    dueDate: linkedTask.dueDate,
                    estimateMinutes: linkedTask.estimateMinutes,
                    tags: linkedTask.tags,
                    done: true,
                    completedBy: myUid,
                    x: linkedTask.x,
                    y: linkedTask.y,
                    color: linkedTask.color,
                  });
                }
                setTimer(null);
              }, markTaskDone && linkedTask ? 'Session recorded & task completed.' : 'Session recorded.');
            };
            content.append(
              element('p', `Current goal: ${currentTimer.title} (${currentTimer.minutes}m planned)`),
              button(currentTimer.paused ? 'Resume' : 'Pause', () => {
                const t = getTimer();
                if (!t) return;
                const now = Date.now();
                setTimer(
                  t.paused
                    ? { ...t, start: t.start + now - t.paused, paused: null }
                    : { ...t, paused: now }
                );
                scheduleRender(true);
              }),
              button('Finish', () => finishSoloSession(false)),
              ...(linkedTask && role !== 'viewer'
                ? [button('Finish & complete task', () => finishSoloSession(true))]
                : [])
            );
          }
          updateClock();
        } else {
          // Group Focus Room
          if (!activeSprintRoomId && sprintRooms[0]) {
            activeSprintRoomId = sprintRooms[0].id;
          }
          const roomSelect = select('sprintRoom', 'Group focus room', [
            ['sprint_lobby', `${currentSpaceName} focus room`],
            ...sprintRooms.filter((r) => !r.done).map((r) => [r.id, r.title] as [string, string]),
          ]);
          roomSelect.value = activeSprintRoomId || 'sprint_lobby';
          roomSelect.onchange = () => {
            activeSprintRoomId = roomSelect.value;
            sprintRoomState = null;
            void connectPresence(activeSprintRoomId);
            scheduleRender(true);
          };
          content.append(
            roomSelect,
            element(
              'p',
              peers.length
                ? `Focusing together: ${[profile.displayName, ...new Set(peers.map((p) => p.name))].join(', ')}`
                : 'Solo in this room — share space with teammates to focus together',
              { 'data-presence': '' }
            ),
            element(
              'p',
              sprintRoomState && sprintRoomState.endsAt > Date.now()
                ? `${sprintRoomState.title} · ${formatRemaining(sprintRoomState.endsAt - Date.now())} left`
                : 'No shared timer running right now.',
              { 'data-group-clock': '' }
            )
          );
          if (role !== 'viewer') {
            content.append(
              form(
                [field('roomTitle', 'Shared room goal', { required: '', maxlength: 140 })],
                'Create group room',
                async (data) => {
                  const id = await runAction(
                    () =>
                      saveWorkspaceRecord(activeSpaceId, profile!, {
                        kind: 'sprint_room',
                        title: data.roomTitle,
                      }),
                    'Group focus room created.'
                  );
                  if (typeof id === 'string') {
                    activeSprintRoomId = id;
                    void connectPresence(id);
                  }
                }
              ),
              form(
                [
                  field('groupTitle', 'Group session goal', { value: 'Deep work block', required: '' }),
                  field('groupMins', 'Minutes', { type: 'number', min: 5, max: 120, value: 25 }),
                ],
                'Start shared timer',
                (data) => {
                  sendWsMessage({
                    type: 'sprint:start',
                    title: data.groupTitle,
                    targetMinutes: Number(data.groupMins) || 25,
                  });
                  status.textContent = 'Shared focus timer started.';
                }
              ),
              button('Log completed group session', () =>
                runAction(
                  () =>
                    saveSprintSession(
                      myUid,
                      activeSpaceId,
                      'focus',
                      sprintRoomState?.title || 'Group focus session',
                      (sprintRoomState?.targetMinutes || 25) * 60,
                      sprintRoomState?.targetMinutes || 25
                    ),
                  'Group session logged to your Sprint history.'
                )
              )
            );
          }
          updateClock();
        }

        // Blocker Coach & Collaborative Blocker Help
        content.append(
          form(
            [field('blocker', 'Hit a blocker or distraction? Describe it briefly', { required: '' })],
            'Unblock me (AI)',
            (data) =>
              requestAssist(
                'sprint',
                {
                  prompt: data.blocker,
                  items: openTasks.slice(0, 6).map((t) => ({ kind: 'task', title: t.title })),
                },
                'Finding a next micro-step…'
              )
          )
        );
        renderAssistResult('sprint');

        if (role !== 'viewer') {
          content.append(
            form(
              [
                field('blockerTitle', 'Need team help? Post blocker', { required: '', maxlength: 200 }),
                field('blockerDetail', 'Context or what you tried', { maxlength: 1000 }),
              ],
              'Request team help',
              (data) =>
                runAction(
                  () =>
                    saveWorkspaceRecord(activeSpaceId, profile!, {
                      kind: 'blocker',
                      title: data.blockerTitle,
                      text: data.blockerDetail,
                    }),
                  'Blocker posted for collaborative resolution.'
                )
            )
          );
        }

        useCard('sessions', 'Recorded sessions & blockers', rail);
        if (openBlockers.length) {
          content.append(element('h2', `Active blockers (${openBlockers.length})`));
          renderRecordList('blocker', {
            complete: true,
            editable: false,
            withComments: true,
            allowCollaborativeComplete: true,
          });
        }
        for (const s of sprintSessions) {
          const actualMinutes = Math.max(1, Math.round(s.durationSeconds / 60));
          const row = element('article', undefined, { class: 'record' });
          row.append(
            element('strong', `✓ ${s.title}`),
            element(
              'p',
              `${s.kind === 'recovery' ? 'Recovery' : 'Focus'} · Planned ${s.targetMinutes}m · Actual ${actualMinutes}m (${s.durationSeconds}s)`
            )
          );
          content.append(row);
        }
        break;
      }

      case 'lantern': {
        useCard('review', 'Weekly insights & work debugging');
        const completedByMe = records.filter(
          (r) => r.kind === 'task' && r.done && r.completedBy === myUid
        ).length;
        const resolvedBlockers = records.filter((r) => r.kind === 'blocker' && r.done).length;
        const plannedMins = sprintSessions.reduce((acc, s) => acc + s.targetMinutes, 0);
        const actualMins = Math.round(
          sprintSessions.reduce((acc, s) => acc + s.durationSeconds, 0) / 60
        );
        content.append(
          element(
            'p',
            `${sprintSessions.length} sessions (${plannedMins}m planned / ${actualMins}m actual) · ${completedByMe} tasks completed · ${resolvedBlockers} blockers resolved · ${experiments.filter((e) => e.done).length}/${experiments.length} experiments done`
          ),
          form(
            [field('debugPrompt', 'Optional work-debugging question (e.g., where did time drift?)', {})],
            'Analyze patterns (AI)',
            (data) =>
              requestAssist(
                'lantern',
                {
                  prompt:
                    data.debugPrompt ||
                    'Debug our recorded work patterns, highlight recurring friction without judging worth, and recommend 1 concrete experiment.',
                  metrics: {
                    sessionsCount: sprintSessions.length,
                    plannedMinutes: plannedMins,
                    actualMinutes: actualMins,
                    completedTasks: completedByMe,
                    resolvedBlockers,
                    openTasks: records.filter((r) => r.kind === 'task' && !r.done).length,
                  },
                  items: [
                    ...sprintSessions.slice(0, 8).map((s) => ({
                      kind: s.kind,
                      title: s.title,
                      text: `Planned ${s.targetMinutes}m, actual ${Math.round(s.durationSeconds / 60)}m`,
                    })),
                    ...experiments.slice(0, 6).map((e) => ({
                      kind: 'experiment',
                      title: e.title,
                      text: e.text,
                      done: e.done,
                    })),
                    ...byKind('blocker')
                      .slice(0, 5)
                      .map((b) => ({ kind: 'blocker', title: b.title, done: b.done })),
                    ...byKind('retrospective')
                      .slice(0, 6)
                      .map((r) => ({
                        kind: 'retrospective',
                        title: r.title,
                        text: r.text,
                      })),
                  ],
                },
                'Analyzing work patterns…'
              )
          )
        );
        renderAssistResult('lantern');

        useCard('experiments', 'Experiments & habits');
        const expRec = edit?.kind === 'experiment' ? edit : undefined;
        const expTitle = field('title', 'Experiment or habit', {
          required: '',
          maxlength: 200,
          value: expRec?.title ?? '',
        });
        if (expRec) expTitle.dataset.edit = '';
        const expNotes = element('textarea', expRec?.text ?? '', {
          name: 'text',
          'aria-label': 'Details',
          placeholder: 'Hypothesis and recorded observation',
          maxlength: '4000',
        });
        const expForm = form([expTitle, expNotes], expRec ? 'Save changes' : 'Add experiment', (data) =>
          runAction(() =>
            saveExperiment(myUid, data.title, data.text, expRec?.done ?? false, expRec?.id)
          )
        );
        if (expRec) {
          expForm.append(
            button('Cancel', () => {
              edit = undefined;
              scheduleRender(true);
            })
          );
        }
        content.append(expForm);
        for (const exp of experiments) {
          const row = element('article', undefined, { class: 'record' });
          row.append(element('strong', `${exp.done ? '✓ ' : ''}${exp.title}`));
          if (exp.text) row.append(element('p', exp.text));
          row.append(
            button('Edit', () => {
              edit = { kind: 'experiment', id: exp.id, title: exp.title, text: exp.text, done: exp.done };
              scheduleRender(true);
            }),
            button(exp.done ? 'Reopen' : 'Complete', () =>
              runAction(() => saveExperiment(myUid, exp.title, exp.text, !exp.done, exp.id))
            ),
            button('Delete', () => runAction(() => deleteExperiment(myUid, exp.id), 'Removed.'))
          );
          content.append(row);
        }

        useCard('retrospective', 'Team retrospective', rail);
        renderRecordForm('retrospective', 'Retrospective note');
        renderRecordList('retrospective', { withComments: true });
        break;
      }

      case 'harbor': {
        const renderHarborSection = (
          slot: 'wellbeing' | 'journal',
          headingText: string,
          kind: 'wellbeing' | 'journal',
          label: string
        ) => {
          useCard(slot, headingText);
          const rec = edit?.kind === kind ? edit : undefined;
          const titleEl = field('title', label, {
            required: '',
            maxlength: 200,
            value: rec?.title ?? '',
          });
          if (rec) titleEl.dataset.edit = '';
          const textEl = element('textarea', rec?.text ?? '', {
            name: 'text',
            'aria-label': 'Details',
            placeholder: 'Details',
            maxlength: '4000',
          });
          const extra: HTMLElement[] = [];
          if (kind === 'wellbeing') {
            const moodSel = select('mood', 'Current mood', [
              ['Calm', 'Calm'],
              ['Steady', 'Steady'],
              ['Focused', 'Focused'],
              ['Stretched', 'Stretched'],
              ['Overwhelmed', 'Overwhelmed'],
              ['Energized', 'Energized'],
            ]);
            moodSel.value = rec?.mood || 'Steady';
            extra.push(moodSel);
          }
          const f = form(
            [titleEl, textEl, ...extra],
            rec ? 'Save changes' : `Add ${label.toLowerCase()}`,
            (data) =>
              runAction(() =>
                saveHarborEntry(
                  myUid,
                  kind,
                  data.title,
                  data.text,
                  data.mood || rec?.mood || 'Steady',
                  rec?.id
                )
              )
          );
          if (rec) {
            f.append(
              button('Cancel', () => {
                edit = undefined;
                scheduleRender(true);
              })
            );
          }
          content.append(f);
          if (kind === 'journal') {
            content.append(
              form(
                [field('pauseTopic', 'Decision or pressure on your mind (optional)', {})],
                'Guided decision pause (AI)',
                (data) =>
                  requestAssist(
                    'harbor',
                    {
                      prompt: data.pauseTopic || 'Help me separate emotions from facts and take one calm next step.',
                      items: harborEntries.slice(0, 6).map((h) => ({
                        kind: h.kind,
                        title: h.title,
                        text: h.text,
                        mood: h.mood,
                      })),
                    },
                    'Preparing calm reflection…'
                  )
              )
            );
            renderAssistResult('harbor');
          }
          for (const item of harborEntries.filter((h) => h.kind === kind)) {
            const row = element('article', undefined, { class: 'record' });
            row.append(
              element('strong', item.kind === 'wellbeing' ? `${item.title} (${item.mood})` : item.title)
            );
            if (item.text) row.append(element('p', item.text));
            row.append(
              button('Edit', () => {
                edit = { kind: item.kind, id: item.id, title: item.title, text: item.text, mood: item.mood };
                scheduleRender(true);
              }),
              button('Delete', () => runAction(() => deleteHarborEntry(myUid, item.id), 'Removed.'))
            );
            content.append(row);
          }
        };
        renderHarborSection('wellbeing', 'How are you arriving?', 'wellbeing', 'Wellbeing check-in');
        renderHarborSection('journal', 'Private journal', 'journal', 'Journal entry');
        break;
      }

      case 'teams': {
        useCard('membership', 'Team access & invites', rail);
        content.append(
          form([field('name', 'Team name', { required: '' })], 'Create team', async (data) => {
            const spaceId = await runAction(
              () => createTeamSpace(myUid, profile!, data.name),
              'Team created.'
            );
            if (typeof spaceId === 'string') selectSpace(spaceId);
          }),
          form(
            [field('invite', 'Invite code', { value: invite ?? '', required: '' })],
            'Join team',
            async (data) => {
              const spaceId = await runAction(
                () => joinSpaceByInviteCode(myUid, profile!, data.invite),
                'Team joined.'
              );
              if (typeof spaceId === 'string') selectSpace(spaceId);
            }
          )
        );
        if (['owner', 'admin'].includes(role) && !isPersonalSpace && activeSpace) {
          content.append(
            button(activeSpace.inviteCode ? 'Replace invite' : 'Create invite', () =>
              runAction(() => rotateInviteCode(myUid, activeSpace!))
            )
          );
          if (activeSpace.inviteCode) {
            const inviteHref = `${location.origin}/teams.html?invite=${activeSpace.inviteCode}`;
            content.append(
              element('a', 'Open team invite link', {
                href: `/teams.html?invite=${activeSpace.inviteCode}`,
              }),
              button('Copy invite link', async () => {
                try {
                  await navigator.clipboard.writeText(inviteHref);
                  status.textContent = 'Invite link copied.';
                } catch {
                  status.textContent = inviteHref;
                }
              }),
              field('copy-invite', 'Invite code', {
                value: activeSpace.inviteCode,
                readonly: '',
              })
            );
          }
        }

        useCard('members', `${currentSpaceName} hub`);
        const tTabs = element('div', undefined, { class: 'progress-tabs' });
        tTabs.append(
          button(
            'Contributions & AI',
            () => {
              teamsTab = 'contributions';
              scheduleRender(true);
            },
            { 'aria-pressed': String(teamsTab === 'contributions') }
          ),
          button(
            `Members & Depts (${members.length})`,
            () => {
              teamsTab = 'directory';
              scheduleRender(true);
            },
            { 'aria-pressed': String(teamsTab === 'directory') }
          ),
          button(
            'Messaging & Announcements',
            () => {
              teamsTab = 'messaging';
              scheduleRender(true);
            },
            { 'aria-pressed': String(teamsTab === 'messaging') }
          ),
          button(
            'Calendar & Activity',
            () => {
              teamsTab = 'calendar';
              scheduleRender(true);
            },
            { 'aria-pressed': String(teamsTab === 'calendar') }
          )
        );
        content.append(tTabs);

        const cutoffMs = teamRangeDays > 0 ? Date.now() - teamRangeDays * 86400_000 : 0;
        const inWindow = (rec: WorkspaceRecord) => {
          if (!cutoffMs) return true;
          const ms = rec.createdAt?.toMillis?.() ?? Date.now();
          return ms >= cutoffMs;
        };
        const scopedRecords = records.filter(inWindow);

        if (teamsTab === 'contributions') {
          const rangeSelect = select('range', 'Contribution window', [
            ['0', 'All time'],
            ['7', 'Last 7 days'],
            ['30', 'Last 30 days'],
          ]);
          rangeSelect.value = String(teamRangeDays);
          rangeSelect.onchange = () => {
            teamRangeDays = Number(rangeSelect.value);
            scheduleRender(true);
          };
          content.append(rangeSelect);

          const totalDelivered = scopedRecords.filter((r) => r.kind === 'task' && r.done).length;
          const totalIdeas = scopedRecords.filter((r) => r.kind === 'idea' && r.authorName !== 'Anonymous').length;
          const totalResolved = scopedRecords.filter((r) => r.kind === 'blocker' && r.done).length;
          content.append(
            element(
              'p',
              `Workspace outcomes: ${totalDelivered} tasks completed · ${totalIdeas} ideas shared · ${totalResolved} blockers resolved`
            )
          );

          // AI Team Intelligence Q&A
          const leaderQuestion = field(
            'teamQuestion',
            'Ask Team AI (e.g., Why are we constantly missing deadlines?)',
            {}
          );
          const aiForm = form([leaderQuestion], 'Ask Team AI', (data) => {
            const tasks = records.filter((r) => r.kind === 'task');
            const blockers = records.filter((r) => r.kind === 'blocker');
            const checkins = records.filter((r) => r.kind === 'checkin');
            const byId = new Map(records.map((r) => [r.id, r.title]));
            return requestAssist(
              'teams',
              {
                prompt:
                  data.teamQuestion ||
                  'Why might our team miss deadlines or hit bottlenecks? Identify structural patterns, overloaded roles, or unresolved dependencies without blaming individuals.',
                metrics: {
                  memberCount: members.length,
                  openTasks: tasks.filter((t) => !t.done).length,
                  completedTasks: tasks.filter((t) => t.done).length,
                  unresolvedBlockers: blockers.filter((b) => !b.done).length,
                  githubRepo: activeSpace?.githubRepo || 'none',
                  githubCommits: githubData?.commitCount || 0,
                  githubOpenPRs: githubData?.openPrCount || 0,
                },
                items: [
                  ...members.map((m) => ({
                    kind: 'member',
                    title: m.displayName,
                    department: m.department,
                    skills: m.skills,
                    availability: m.availability,
                    text: m.responsibilities,
                  })),
                  ...tasks.slice(0, 15).map((t) => ({
                    kind: 'task',
                    title: t.title,
                    assigneeName: t.assigneeName,
                    dueDate: t.dueDate,
                    estimateMinutes: t.estimateMinutes,
                    referenceTitle: t.referenceId ? byId.get(t.referenceId) : undefined,
                    done: t.done,
                  })),
                  ...blockers.slice(0, 8).map((b) => ({
                    kind: 'blocker',
                    title: b.title,
                    text: b.text,
                    done: b.done,
                  })),
                  ...checkins.slice(0, 6).map((c) => ({
                    kind: 'checkin',
                    title: c.title,
                    text: c.text,
                    authorName: c.authorName,
                  })),
                ],
              },
              'Analyzing team structure and dependencies…'
            );
          });
          content.append(
            aiForm,
            button('Why are deadlines slipping?', () => {
              leaderQuestion.value = 'Why are we constantly missing deadlines?';
              aiForm.requestSubmit();
            }),
            button('Suggest task assignments', () => {
              leaderQuestion.value =
                'Based on member skills, availability, and current workload, suggest how to assign open tasks.';
              aiForm.requestSubmit();
            }),
            button('Generate meeting agenda', () => {
              leaderQuestion.value =
                'Generate a concise team sync meeting agenda prioritizing blockers, dependencies, and upcoming milestones.';
              aiForm.requestSubmit();
            })
          );
          renderAssistResult('teams');

          for (const member of members) {
            const authored = scopedRecords.filter(
              (r) => r.authorId === member.uid && r.authorName !== 'Anonymous'
            );
            const notes = authored.filter((r) => r.kind === 'note' || r.kind === 'doc').length;
            const sources = authored.filter((r) => r.kind === 'source').length;
            const ideas = authored.filter((r) => r.kind === 'idea').length;
            const decisions = authored.filter((r) => r.kind === 'decision').length;
            const tasksDone = scopedRecords.filter(
              (r) => r.kind === 'task' && r.done && r.completedBy === member.uid
            );
            const blockersHelped = scopedRecords.filter(
              (r) => r.kind === 'blocker' && r.done && r.completedBy === member.uid
            );
            const checkins = authored.filter((r) => r.kind === 'checkin').length;
            const retros = authored.filter((r) => r.kind === 'retrospective').length;

            const row = element('article', undefined, { class: 'record' });
            row.append(
              element(
                'strong',
                `${member.displayName} · ${member.role}${member.department ? ` · ${member.department}` : ''}`
              ),
              element(
                'p',
                `${tasksDone.length} delivered · ${blockersHelped.length} blockers resolved · ${ideas} ideas · ${decisions} decisions · ${notes} notes/docs · ${sources} research · ${checkins} check-ins · ${retros} retros`
              ),
              button(expandedMembers.has(member.uid) ? 'Hide evidence' : 'Show evidence', () => {
                if (expandedMembers.has(member.uid)) expandedMembers.delete(member.uid);
                else expandedMembers.add(member.uid);
                scheduleRender(true);
              })
            );
            if (expandedMembers.has(member.uid)) {
              const evidenceRecords = [
                ...tasksDone,
                ...blockersHelped,
                ...authored.filter((r) => r.kind !== 'stroke'),
              ].slice(0, 10);
              if (!evidenceRecords.length) {
                row.append(element('p', 'No recorded contributions in this period.'));
              } else {
                const evidenceWrap = element('p', 'Evidence: ');
                for (const ev of evidenceRecords) {
                  const prefix =
                    ev.kind === 'task' && ev.done
                      ? 'Delivered task'
                      : ev.kind === 'blocker' && ev.done
                      ? 'Resolved blocker'
                      : ev.kind;
                  evidenceWrap.append(
                    button(`${prefix}: ${ev.title}`, () => openSourceRecord(ev), {
                      class: 'progress-link-inline',
                      title: 'Open source item and trace its origin',
                    })
                  );
                }
                row.append(evidenceWrap);
              }
            }
            content.append(row);
          }

          // GitHub Integration Summary
          if (activeSpace?.githubRepo) {
            const ghBox = element('article', undefined, { class: 'record' });
            ghBox.append(
              element('strong', `GitHub activity: ${activeSpace.githubRepo}`),
              button('Refresh GitHub', () => loadGithubActivity(activeSpace!.githubRepo!))
            );
            if (githubData) {
              ghBox.append(
                element(
                  'p',
                  `${githubData.commitCount} recent commits · ${githubData.openPrCount} open PRs (${githubData.mergedPrCount} merged) · ${githubData.openIssueCount} open / ${githubData.closedIssueCount} closed issues`
                )
              );
              for (const contrib of githubData.contributors.slice(0, 6)) {
                ghBox.append(
                  element(
                    'p',
                    `${contrib.author}: ${contrib.commits} commits · ${contrib.prs} PRs · ${contrib.issues} issues`
                  )
                );
              }
            } else {
              ghBox.append(element('p', 'Click Refresh GitHub to load commits, pull requests, and issues.'));
            }
            content.append(ghBox);
          }
        } else if (teamsTab === 'directory') {
          const departments = [...new Set(members.map((m) => m.department).filter(Boolean))];
          if (departments.length) {
            content.append(element('p', `Departments: ${departments.join(' · ')}`));
          }
          for (const member of members) {
            const row = element('article', undefined, { class: 'record' });
            const avail = AVAILABILITY_LABELS[member.availability || 'available'];
            row.append(
              element('strong', `${member.displayName} · ${member.role} (${avail})`),
              element(
                'p',
                `Department: ${member.department || 'General'} · Skills: ${member.skills || 'Not listed'}`
              ),
              ...(member.responsibilities ? [element('p', `Responsibilities: ${member.responsibilities}`)] : [])
            );

            if (member.uid === myUid) {
              const availSel = select('availability', 'My availability', [
                ['available', 'Available'],
                ['focus', 'Deep focus'],
                ['away', 'Away'],
                ['offline', 'Offline'],
              ]);
              availSel.value = member.availability || 'available';
              row.append(
                form(
                  [
                    availSel,
                    field('department', 'Department', { value: member.department || '' }),
                    field('skills', 'Skills', { value: member.skills || '' }),
                    field('responsibilities', 'Responsibilities', { value: member.responsibilities || '' }),
                  ],
                  'Update my profile',
                  (data) =>
                    runAction(() =>
                      updateMemberProfile(activeSpaceId, myUid, {
                        availability: data.availability as MemberAvailability,
                        department: data.department,
                        skills: data.skills,
                        responsibilities: data.responsibilities,
                      })
                    )
                )
              );
            } else if (['owner', 'admin'].includes(role)) {
              row.append(
                form(
                  [
                    field('department', 'Department', { value: member.department || '' }),
                    field('responsibilities', 'Responsibilities', { value: member.responsibilities || '' }),
                  ],
                  'Assign department',
                  (data) =>
                    runAction(() =>
                      updateMemberProfile(activeSpaceId, member.uid, {
                        department: data.department,
                        responsibilities: data.responsibilities,
                      })
                    )
                )
              );
            }

            if (role === 'owner' && member.role !== 'owner') {
              const roles = select('role', `Role for ${member.displayName}`, [
                ['admin', 'Admin'],
                ['member', 'Member'],
                ['viewer', 'Viewer'],
              ]);
              roles.value = member.role;
              row.append(
                form([roles], 'Update role', (data) =>
                  runAction(() =>
                    updateMemberRole(activeSpaceId, member.uid, data.role as WorkspaceRole)
                  )
                )
              );
            }
            content.append(row);
          }
        } else if (teamsTab === 'messaging') {
          content.append(element('h2', 'Announcements'));
          if (role !== 'viewer') {
            renderRecordForm('announcement', 'Announcement');
          }
          renderRecordList('announcement', { withComments: true });

          content.append(element('h2', 'Project & team channels'));
          const projects = records.filter((r) => r.kind === 'project');
          const channelSel = select('channel', 'Channel', [
            ['general', '#general'],
            ...projects.map((p) => [p.id, `#${p.title}`] as [string, string]),
          ]);
          channelSel.value = activeChannel;
          channelSel.onchange = () => {
            activeChannel = channelSel.value;
            scheduleRender(true);
          };
          content.append(channelSel);

          for (const msg of teamMessages.filter((m) => m.channel === activeChannel).slice(-25)) {
            const box = element('article', undefined, { class: 'record' });
            box.append(element('strong', msg.authorName), element('p', msg.text));
            content.append(box);
          }
          if (role !== 'viewer') {
            content.append(
              form(
                [field('text', `Message #${activeChannel === 'general' ? 'general' : projects.find((p) => p.id === activeChannel)?.title || activeChannel}`, { required: '', maxlength: 2000 })],
                'Send message',
                (data) =>
                  runAction(
                    () => sendTeamMessage(activeSpaceId, activeChannel, profile!, data.text),
                    'Message sent.'
                  )
              )
            );
          }

          const peersList = members.filter((m) => m.uid !== myUid);
          if (peersList.length) {
            content.append(element('h2', 'Direct messages (private)'));
            if (!activeDmUid || !peersList.some((p) => p.uid === activeDmUid)) {
              activeDmUid = peersList[0].uid;
            }
            const dmSel = select(
              'dmPeer',
              'Direct message teammate',
              peersList.map((p) => [p.uid, p.displayName])
            );
            dmSel.value = activeDmUid;
            dmSel.onchange = () => {
              activeDmUid = dmSel.value;
              scheduleRender(true);
            };
            content.append(dmSel);

            const convo = directMessages.filter(
              (dm) =>
                (dm.authorId === myUid && dm.recipientId === activeDmUid) ||
                (dm.authorId === activeDmUid && dm.recipientId === myUid)
            );
            for (const dm of convo.slice(-20)) {
              const box = element('article', undefined, { class: 'record' });
              box.append(element('strong', dm.authorName), element('p', dm.text));
              content.append(box);
            }
            if (role !== 'viewer') {
              content.append(
                form(
                  [field('dmText', `Direct message ${memberNames[activeDmUid] || 'teammate'}`, { required: '', maxlength: 2000 })],
                  'Send DM',
                  (data) =>
                    runAction(
                      () => sendDirectMessage(activeSpaceId, activeDmUid, profile!, data.dmText),
                      'Direct message sent.'
                    )
                )
              );
            }
          }
        } else {
          // Calendar & Activity
          content.append(element('h2', 'Team calendar & deadlines'));
          renderRecordForm('event', 'Event or session', (rec) => [
            field('dueDate', 'Date', { type: 'date', required: '', value: rec?.dueDate ?? '' }),
            field('tags', 'Type (Meeting, Deadline, Session)', { value: rec?.tags ?? 'Meeting' }),
          ]);
          renderRecordList('event');

          const scheduledItems = records.filter(
            (r) => r.kind !== 'event' && r.dueDate
          );
          if (scheduledItems.length) {
            content.append(element('h2', 'Scheduled tasks, milestones & goals'));
            for (const s of scheduledItems.slice(0, 12)) {
              const row = element('article', undefined, { class: 'record' });
              row.append(
                element('strong', `${s.dueDate} · ${s.title}`),
                element('p', `${s.kind}${s.assigneeName ? ` · ${s.assigneeName}` : ''}${s.done ? ' · Done' : ''}`)
              );
              content.append(row);
            }
          }

          content.append(element('h2', 'Recent workspace activity'));
          for (const rec of records.filter((r) => r.kind !== 'stroke').slice(0, 18)) {
            const row = element('article', undefined, { class: 'record' });
            row.append(
              element('strong', `${rec.authorName} · ${rec.kind}: ${rec.title}`),
              ...(rec.text ? [element('p', rec.text.slice(0, 140))] : [])
            );
            content.append(row);
          }
        }
        break;
      }

      case 'settings': {
        useCard('profile', 'Profile, integrations & permissions');
        const colorSelect = select('accentColor', 'Accent color', [
          [ACCENT_COLORS[0], 'Violet'],
          [ACCENT_COLORS[1], 'Teal'],
          [ACCENT_COLORS[2], 'Orange'],
          [ACCENT_COLORS[3], 'Pink'],
          [ACCENT_COLORS[4], 'Yellow'],
        ]);
        colorSelect.value = profile.accentColor || ACCENT_COLORS[0];

        const availSel = select('availability', 'Availability', [
          ['available', 'Available'],
          ['focus', 'Deep focus'],
          ['away', 'Away'],
          ['offline', 'Offline'],
        ]);
        availSel.value = myMember?.availability || 'available';

        content.append(
          element('p', sessionUser.email || ''),
          element(
            'p',
            `Workspace role in ${currentSpaceName}: ${role}. Harbor check-ins, private journal entries, Sprint sessions, and personal Experiments remain strictly private to your account.`
          ),
          form(
            [
              field('name', 'Display name', { value: profile.displayName, required: '' }),
              colorSelect,
              availSel,
              field('department', 'Department', { value: myMember?.department || '' }),
              field('skills', 'Skills (for team assignment AI)', { value: myMember?.skills || '' }),
              field('responsibilities', 'Responsibilities', { value: myMember?.responsibilities || '' }),
            ],
            'Save profile',
            (data) =>
              runAction(async () => {
                const nextColor = data.accentColor || profile!.accentColor;
                await updateUserProfile(
                  myUid,
                  data.name,
                  nextColor,
                  userSpaces.map((s) => s.spaceId)
                );
                await updateMemberProfile(activeSpaceId, myUid, {
                  availability: data.availability as MemberAvailability,
                  department: data.department,
                  skills: data.skills,
                  responsibilities: data.responsibilities,
                });
                profile = { ...profile!, displayName: data.name.trim(), accentColor: nextColor };
              })
          )
        );

        if (['owner', 'admin'].includes(role) && activeSpace) {
          content.append(
            element('h2', 'GitHub integration'),
            element(
              'p',
              'Link a public GitHub repository (owner/repo) to include real commits, pull requests, and issues in Contribution Intelligence.'
            ),
            form(
              [
                field('githubRepo', 'Repository (e.g. Devkuro4/Progress)', {
                  value: activeSpace.githubRepo || '',
                }),
              ],
              'Save GitHub repo',
              async (data) => {
                await runAction(
                  () => updateSpaceGithubRepo(activeSpaceId, data.githubRepo),
                  data.githubRepo.trim() ? 'GitHub repository connected.' : 'GitHub repository cleared.'
                );
                if (data.githubRepo.trim()) {
                  await loadGithubActivity(data.githubRepo.trim());
                }
              }
            )
          );
        }

        content.append(button('Open Teams & contributions', () => go('teams')));
        break;
      }
    }

    if (screen === 'brainstorm') rail.append(sidebar);
    if (boardScreen) fitBoard();
    if (scroll) {
      const next = panel.querySelector('.canvas-scroll');
      if (next) [next.scrollLeft, next.scrollTop] = scroll;
    }
    if (focusRecordId && !focusHandled) {
      const focusedEl =
        panel.querySelector<HTMLElement>(`[data-record-id="${CSS.escape(focusRecordId)}"]`) ||
        panel.querySelector<HTMLElement>(`[data-node="${CSS.escape(focusRecordId)}"]`);
      if (focusedEl) {
        focusHandled = true;
        focusedEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  // Wire original hero buttons cleanly
  const links: Record<string, string> = {
    'Start my day': 'sprint',
    'Start live brainstorm': 'brainstorm',
    'Send to Ship': 'ship',
    'View my contribution record': 'teams',
    'Plan the day': 'ship',
    'Invite the team': 'teams',
    'Start a recovery session': 'sprint',
    'Start voting': 'junctions',
  };
  const forms: Record<string, string> = {
    'New note': 'Note',
    'New research': 'Research source',
    'Start a session': 'Focus goal',
    'New project': 'Project',
    'Add task': 'Task',
    'Post check-in': 'Daily check-in (update / plan / blocker)',
    'Start an experiment': 'Experiment or habit',
    'Check in': 'Wellbeing check-in',
    'Open journal': 'Journal entry',
    'Add member': 'Invite code',
    Permissions: 'Team name',
    'Team retrospective': 'Retrospective note',
    'Save changes': 'Display name',
    'Add option': 'Decision option',
    'Add idea': 'Idea',
  };

  for (const [title, node] of layout.original) {
    if (!node.isConnected) continue;
    if (links[title]) {
      node.hidden = false;
      node.onclick = () =>
        title === 'Start a recovery session'
          ? location.assign('/sprint.html?recovery=1')
          : go(links[title]);
    } else if (forms[title]) {
      node.hidden = false;
      node.onclick = () =>
        [...body.querySelectorAll<HTMLInputElement>('input')]
          .find((f) => f.getAttribute('aria-label') === forms[title])
          ?.focus();
    } else if (title === 'Delivery report' || title === 'Weekly insights') {
      node.hidden = false;
      node.onclick = () => {
        if (title === 'Delivery report') layout.sidebar.scrollIntoView({ block: 'nearest' });
        else layout.slots.review?.scrollIntoView({ block: 'start' });
      };
    } else {
      node.hidden = true;
    }
  }

  if (screen === 'sprint' || screen === 'brainstorm') {
    window.setInterval(updateClock, 1000);
  }

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      cleanupSpaceSubscriptions();
      cleanupUserSubscriptions();
      closeWebSocket();
      location.replace(invite ? `/?invite=${encodeURIComponent(invite)}` : '/');
      return;
    }

    sessionUser = user;
    try {
      profile = await ensureUserAndPersonalSpace(user);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Unable to load workspace.';
      return;
    }

    cleanupUserSubscriptions();
    userUnsubs = [
      subscribeUserSpaces(user.uid, (list) => {
        userSpaces = list;
        if (!activeSpaceId || !list.some((s) => s.spaceId === activeSpaceId)) {
          activeSpaceId = list[0]?.spaceId || '';
          if (activeSpaceId) sessionStorage.setItem('progress-space', activeSpaceId);
        }
        if (activeSpaceId && spaceUnsubs.length === 0) {
          subscribeToActiveSpace(activeSpaceId);
          if (screen === 'brainstorm' || screen === 'sprint') void connectPresence();
        }
        scheduleRender();
      }),
      subscribeHarborEntries(user.uid, (items) => {
        harborEntries = items;
        scheduleRender();
      }),
      subscribeSprintSessions(user.uid, (items) => {
        sprintSessions = items;
        scheduleRender();
      }),
      subscribeExperiments(user.uid, (items) => {
        experiments = items;
        scheduleRender();
      }),
    ];

    if (invite && screen === 'teams') {
      status.textContent = 'Select Join team to accept the invite.';
    }
  });
}
