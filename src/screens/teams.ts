import {
  createTeamSpace,
  joinSpaceByInviteCode,
  rotateInviteCode,
  saveWorkspaceRecord,
  sendDirectMessage,
  sendTeamMessage,
  updateMemberProfile,
  updateMemberRole,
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

let rangeMode: 'week' | 'last_week' | 'month' = 'week';
let memberSearch = '';
let inviteHandled = false;

function inWindow(ms: number): boolean {
  if (!ms) return true;
  const age = Date.now() - ms;
  const day = 86_400_000;
  if (rangeMode === 'week') return age <= 7 * day;
  if (rangeMode === 'last_week') return age > 7 * day && age <= 14 * day;
  return age <= 30 * day;
}

function openTeamChatModal(ctx: AppContext, initialDmUid = '') {
  let mode: 'general' | 'dm' = initialDmUid ? 'dm' : 'general';
  let selectedDmUid = initialDmUid || ctx.members.find((m) => m.uid !== ctx.user.uid)?.uid || '';

  openDialog('Team messaging & announcements', (_close, container) => {
    const renderChat = () => {
      clearAndAppend(container);
      const tabRow = el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' });
      const genBtn = el('button', { type: 'button', class: `p-btn p-btn-sm ${mode === 'general' ? 'p-btn-primary' : ''}` }, '#general');
      genBtn.onclick = () => {
        mode = 'general';
        renderChat();
      };
      tabRow.append(genBtn);
      for (const m of ctx.members) {
        if (m.uid === ctx.user.uid) continue;
        const b = el(
          'button',
          { type: 'button', class: `p-btn p-btn-sm ${mode === 'dm' && selectedDmUid === m.uid ? 'p-btn-primary' : ''}` },
          `DM: ${m.displayName}`
        );
        b.onclick = () => {
          mode = 'dm';
          selectedDmUid = m.uid;
          renderChat();
        };
        tabRow.append(b);
      }
      container.append(tabRow);

      const list = el('div', {
        style: 'display:flex;flex-direction:column;gap:8px;max-height:240px;overflow:auto;padding:10px;border:2px solid #1B1B2F;border-radius:12px;background:#FFF8EC;',
      });
      if (mode === 'general') {
        const msgs = (ctx.snapshot.messages || []).slice().sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt));
        if (!msgs.length) list.append(el('div', { style: 'font-size:13px;color:#4A4A63;' }, 'No messages in #general yet.'));
        for (const msg of msgs) {
          list.append(
            el(
              'div',
              { style: 'padding:8px 10px;border-radius:10px;background:#fff;border:1.5px solid #1B1B2F;' },
              el('div', { style: 'font-weight:700;font-size:13px;' }, `${msg.authorName} `, el('span', { style: 'font-weight:400;color:#4A4A63;font-size:11px;' }, relativeTime(msg.createdAt))),
              el('div', { style: 'font-size:14px;' }, msg.text)
            )
          );
        }
      } else {
        const dms = (ctx.snapshot.directMessages || [])
          .filter((d) => d.participants.includes(selectedDmUid))
          .sort((a, b) => tsMillis(a.createdAt) - tsMillis(b.createdAt));
        const peerName = ctx.members.find((m) => m.uid === selectedDmUid)?.displayName || 'Teammate';
        if (!dms.length) list.append(el('div', { style: 'font-size:13px;color:#4A4A63;' }, `Start a direct message with ${peerName}.`));
        for (const d of dms) {
          list.append(
            el(
              'div',
              { style: 'padding:8px 10px;border-radius:10px;background:#fff;border:1.5px solid #1B1B2F;' },
              el('div', { style: 'font-weight:700;font-size:13px;' }, `${d.authorName} `, el('span', { style: 'font-weight:400;color:#4A4A63;font-size:11px;' }, relativeTime(d.createdAt))),
              el('div', { style: 'font-size:14px;' }, d.text)
            )
          );
        }
      }
      container.append(list);

      if (ctx.writable && !ctx.space?.personal) {
        const form = el('form', { style: 'display:flex;gap:8px;' });
        const inp = el('input', { type: 'text', class: 'p-input', placeholder: mode === 'general' ? 'Message #general...' : 'Write direct message...' });
        const send = el('button', { type: 'submit', class: 'p-btn p-btn-primary p-btn-sm' }, 'Send');
        form.onsubmit = async (e) => {
          e.preventDefault();
          const txt = inp.value.trim();
          if (!txt) return;
          send.disabled = true;
          try {
            if (mode === 'general') await sendTeamMessage(ctx.spaceId, 'general', ctx.profile, txt);
            else if (selectedDmUid) await sendDirectMessage(ctx.spaceId, selectedDmUid, ctx.profile, txt);
            inp.value = '';
            await ctx.reload();
            renderChat();
          } finally {
            send.disabled = false;
          }
        };
        form.append(inp, send);
        container.append(form);
      }
    };
    renderChat();
  });
}

function openAddMemberModal(ctx: AppContext) {
  openDialog('Invite teammates or join a workspace', (close, container) => {
    const drawModal = () => {
      clearAndAppend(container);
      const isPersonal = !!ctx.space?.personal;
      const code = ctx.space?.inviteCode || '';
      const link = code ? `${location.origin}/?invite=${encodeURIComponent(code)}` : '';

      if (!isPersonal && code) {
        container.append(
          el('div', { style: 'font-weight:700;' }, `Invite to ${ctx.space?.name}`),
          el('div', { style: 'padding:12px;border:2px solid #1B1B2F;border-radius:12px;background:#FFF8EC;font-family:monospace;font-size:15px;' }, code),
          el(
            'div',
            { style: 'display:flex;gap:8px;flex-wrap:wrap;' },
            (() => {
              const copy = el('button', { type: 'button', class: 'p-btn p-btn-primary p-btn-sm' }, 'Copy invite link');
              copy.onclick = async () => {
                await navigator.clipboard?.writeText(link).catch(() => undefined);
                notify(`Copied invite code: ${code}`, 'success');
              };
              return copy;
            })(),
            ctx.manager
              ? (() => {
                  const rot = el('button', { type: 'button', class: 'p-btn p-btn-sm' }, 'Rotate invite code');
                  rot.onclick = async () => {
                    if (!ctx.space) return;
                    const newCode = await rotateInviteCode(ctx.user.uid, ctx.space);
                    ctx.space.inviteCode = newCode;
                    await ctx.reload();
                    drawModal();
                    notify('Invite code rotated', 'success');
                  };
                  return rot;
                })()
              : null
          ),
          el('div', { style: 'height:1px;background:#E5D9C3;margin:4px 0;' })
        );
      } else if (!isPersonal && ctx.manager) {
        const genBtn = el('button', { type: 'button', class: 'p-btn p-btn-primary p-btn-sm' }, 'Create invite link');
        genBtn.onclick = async () => {
          if (!ctx.space) return;
          const newCode = await rotateInviteCode(ctx.user.uid, ctx.space);
          ctx.space.inviteCode = newCode;
          await ctx.reload();
          drawModal();
          notify('Invite link created', 'success');
        };
        container.append(
          el('div', { style: 'font-size:14px;color:#4A4A63;' }, `Generate a shareable invite link for ${ctx.space?.name}.`),
          genBtn,
          el('div', { style: 'height:1px;background:#E5D9C3;margin:4px 0;' })
        );
      }

    const createBtn = el('button', { type: 'button', class: 'p-btn p-btn-sm' }, '+ Create a new team workspace');
    createBtn.onclick = () => {
      close();
      promptDialog({
        title: 'Create team workspace',
        submitLabel: 'Create workspace',
        fields: [{ name: 'name', label: 'Team name', placeholder: 'e.g. Product Launch' }],
        onSubmit: async (vals, c) => {
          if (!vals.name.trim()) throw new Error('Enter a team name.');
          const id = await createTeamSpace(ctx.user.uid, ctx.profile, vals.name.trim());
          c();
          ctx.switchSpace(id);
        },
      });
    };

    const joinForm = el('form', { style: 'display:flex;gap:8px;align-items:center;' });
    const joinInp = el('input', { type: 'text', class: 'p-input', placeholder: 'Paste invite code to join a team' });
    const joinBtn = el('button', { type: 'submit', class: 'p-btn p-btn-sm' }, 'Join team');
    joinForm.onsubmit = async (e) => {
      e.preventDefault();
      if (!joinInp.value.trim()) return;
      joinBtn.disabled = true;
      try {
        const id = await joinSpaceByInviteCode(ctx.user.uid, ctx.profile, joinInp.value.trim());
        close();
        ctx.switchSpace(id);
        notify('Joined workspace', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Invalid invite code.', 'error');
        joinBtn.disabled = false;
      }
    };
    joinForm.append(joinInp, joinBtn);

    container.append(createBtn, joinForm);
    };
    drawModal();
  });
}

function openMemberDetailModal(ctx: AppContext, member: T.WorkspaceMember, stats: { tasks: number; ideas: number; blockers: number }) {
  const canEdit = ctx.user.uid === member.uid || ctx.manager;
  openDialog(`${member.displayName} · ${member.role.toUpperCase()}`, (close, container) => {
    container.append(
      el('div', { style: 'font-size:14px;color:#4A4A63;' }, `${stats.tasks} tasks completed · ${stats.ideas} ideas · ${stats.blockers} blockers resolved`)
    );
    const deptInp = el('input', { type: 'text', class: 'p-input', value: member.department || member.role.toUpperCase(), placeholder: 'Role label (e.g. TEAM LEAD)' });
    const skillsInp = el('input', { type: 'text', class: 'p-input', value: member.skills || '', placeholder: 'Skills' });
    const respInp = el('input', { type: 'text', class: 'p-input', value: member.responsibilities || '', placeholder: 'Current focus summary' });
    const availSel = el(
      'select',
      { class: 'p-select' },
      ...([
        ['available', 'Available'],
        ['focus', 'In focus'],
        ['away', 'Blocked / Away'],
        ['offline', 'Offline'],
      ] as [T.MemberAvailability, string][]).map(([v, l]) => el('option', { value: v, ...(member.availability === v ? { selected: 'selected' } : {}) }, l))
    );
    const roleSel = el(
      'select',
      { class: 'p-select' },
      ...(['owner', 'admin', 'member', 'viewer'] as T.WorkspaceRole[]).map((r) =>
        el('option', { value: r, ...(member.role === r ? { selected: 'selected' } : {}) }, r)
      )
    );
    const canManageRole = ctx.manager && member.role !== 'owner' && member.uid !== ctx.user.uid;
    roleSel.disabled = !canManageRole;

    if (canEdit) {
      container.append(
        el('div', { class: 'p-field' }, el('label', {}, 'Department / Title'), deptInp),
        el('div', { class: 'p-field' }, el('label', {}, 'Skills'), skillsInp),
        el('div', { class: 'p-field' }, el('label', {}, 'Contribution summary'), respInp),
        el('div', { class: 'p-field' }, el('label', {}, 'Availability'), availSel)
      );
    }
    if (canManageRole) {
      container.append(el('div', { class: 'p-field' }, el('label', {}, 'Workspace role'), roleSel));
    }

    const actions = el('div', { class: 'p-dialog-actions' });
    if (member.uid !== ctx.user.uid && !ctx.space?.personal) {
      const dmBtn = el('button', { type: 'button', class: 'p-btn' }, 'Direct message');
      dmBtn.onclick = () => {
        close();
        openTeamChatModal(ctx, member.uid);
      };
      actions.append(dmBtn);
    }
    if (canEdit) {
      const save = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Save profile');
      save.onclick = async () => {
        await updateMemberProfile(ctx.spaceId, member.uid, {
          department: deptInp.value.trim(),
          skills: skillsInp.value.trim(),
          responsibilities: respInp.value.trim(),
          availability: availSel.value as T.MemberAvailability,
        });
        if (canManageRole && roleSel.value !== member.role) {
          await updateMemberRole(ctx.spaceId, member.uid, roleSel.value as T.WorkspaceRole);
        }
        close();
        await ctx.reload();
        notify(`Updated ${member.displayName}`, 'success');
      };
      actions.append(save);
    }
    container.append(actions);
  });
}

export function renderTeams(ctx: AppContext) {
  const aside = document.querySelector<HTMLElement>('aside');
  const main = aside?.previousElementSibling as HTMLElement | null;
  if (!main || !aside) return;

  // Handle ?invite=CODE if landing directly on teams.html
  if (!inviteHandled) {
    const inv = new URLSearchParams(location.search).get('invite');
    if (inv) {
      inviteHandled = true;
      void joinSpaceByInviteCode(ctx.user.uid, ctx.profile, inv)
        .then((spaceId) => {
          history.replaceState(null, '', '/teams.html');
          ctx.switchSpace(spaceId);
          notify('Joined team workspace via invite link', 'success');
        })
        .catch(() => undefined);
    }
  }

  const records = ctx.snapshot.records || [];
  const tasksDone = records.filter((r) => r.kind === 'task' && r.done && inWindow(tsMillis(r.updatedAt)));
  const ideas = records.filter((r) => (r.kind === 'idea' || r.kind === 'note' || r.kind === 'decision') && inWindow(tsMillis(r.createdAt)));
  const blockersResolved = records.filter((r) => r.kind === 'blocker' && r.done && inWindow(tsMillis(r.updatedAt)));
  const openBlockers = records.filter((r) => r.kind === 'blocker' && !r.done);
  const checkins = records.filter((r) => r.kind === 'checkin');

  const statsForMember = (uid: string) => {
    const t = tasksDone.filter((r) => r.completedBy === uid || r.assigneeId === uid || r.authorId === uid).length;
    const i = ideas.filter((r) => r.authorId === uid).length;
    const b = blockersResolved.filter((r) => r.completedBy === uid || r.assigneeId === uid || r.authorId === uid).length;
    return { tasks: t, ideas: i, blockers: b, total: t + i + b };
  };

  const filteredMembers = ctx.members.filter(
    (m) =>
      !memberSearch ||
      m.displayName.toLowerCase().includes(memberSearch) ||
      (m.department || '').toLowerCase().includes(memberSearch) ||
      (m.responsibilities || '').toLowerCase().includes(memberSearch)
  );

  // 1. Hero Controls
  const hero = main.children[0] as HTMLElement | undefined;
  if (hero) {
    const subSpan = hero.querySelector<HTMLElement>('h1 + span');
    const timeframeText = rangeMode === 'week' ? 'this week' : rangeMode === 'last_week' ? 'last week' : 'this month';
    if (subSpan) {
      subSpan.textContent = `${ctx.members.length} member${ctx.members.length === 1 ? '' : 's'} · ${timeframeText}`;
    }
    const searchInp = hero.querySelector<HTMLInputElement>('input');
    if (searchInp) {
      searchInp.value = memberSearch;
      searchInp.oninput = () => {
        memberSearch = searchInp.value.trim().toLowerCase();
        renderTeams(ctx);
      };
    }
    const btns = [...hero.querySelectorAll<HTMLButtonElement>('button')];
    const permBtn = btns.find((b) => b.textContent?.includes('Permissions'));
    const addBtn = btns.find((b) => b.textContent?.includes('Add member'));
    if (permBtn) {
      permBtn.onclick = () => openTeamChatModal(ctx);
      permBtn.title = 'Open team chat & announcements or review roles';
      // Keep "Permissions" label or let right-click / dialog offer both Permissions & Chat
      permBtn.onclick = () => {
        openDialog('Team permissions & messaging', (close, container) => {
          container.append(
            el('p', { style: 'margin:0;color:#4A4A63;font-size:14px;' }, `Your role in ${ctx.space?.name || 'this workspace'}: ${ctx.role.toUpperCase()}`),
            ...ctx.members.map((m) =>
              el(
                'div',
                { style: 'display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border:2px solid #1B1B2F;border-radius:10px;' },
                el('b', {}, m.displayName),
                el('span', { style: 'font-size:13px;font-weight:600;' }, m.role.toUpperCase())
              )
            ),
            el(
              'div',
              { style: 'display:flex;gap:8px;justify-content:flex-end;' },
              (() => {
                const chat = el('button', { type: 'button', class: 'p-btn' }, 'Open team chat (#general)');
                chat.onclick = () => {
                  close();
                  openTeamChatModal(ctx);
                };
                return chat;
              })(),
              (() => {
                const setBtn = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Permissions matrix');
                setBtn.onclick = () => (location.href = '/settings.html#permissions');
                return setBtn;
              })()
            )
          );
        });
      };
    }
    if (addBtn) {
      addBtn.onclick = () => openAddMemberModal(ctx);
    }
  }

  // 2. KPI Pills & Timeframe Tabs
  const kpiBar = main.children[1] as HTMLElement | undefined;
  if (kpiBar) {
    const statsWrap = kpiBar.children[0] as HTMLElement | undefined;
    const tabsWrap = kpiBar.children[1] as HTMLElement | undefined;
    if (statsWrap) {
      clearAndAppend(
        statsWrap,
        el('span', { style: 'min-height:40px;box-sizing:border-box;padding:0 16px;border-radius:99px;border:2px solid #1B1B2F;background:#fff;display:flex;align-items:center;gap:10px;font-weight:600;font-size:14px;' }, el('span', { style: 'width:10px;height:10px;border-radius:50%;background:#FFD23F;' }), 'Tasks completed', el('b', {}, String(tasksDone.length))),
        el('span', { style: 'min-height:40px;box-sizing:border-box;padding:0 16px;border-radius:99px;border:2px solid #1B1B2F;background:#fff;display:flex;align-items:center;gap:10px;font-weight:600;font-size:14px;' }, el('span', { style: 'width:10px;height:10px;border-radius:50%;background:#FF6B9D;' }), 'Ideas submitted', el('b', {}, String(ideas.length))),
        el('span', { style: 'min-height:40px;box-sizing:border-box;padding:0 16px;border-radius:99px;border:2px solid #1B1B2F;background:#fff;display:flex;align-items:center;gap:10px;font-weight:600;font-size:14px;' }, el('span', { style: 'width:10px;height:10px;border-radius:50%;background:#4ECDC4;' }), 'Blockers resolved', el('b', {}, String(blockersResolved.length)))
      );
    }
    if (tabsWrap) {
      const choices: ['week' | 'last_week' | 'month', string][] = [
        ['week', 'This week'],
        ['last_week', 'Last week'],
        ['month', 'This month'],
      ];
      clearAndAppend(
        tabsWrap,
        ...choices.map(([id, label]) => {
          const active = rangeMode === id;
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
            rangeMode = id;
            renderTeams(ctx);
          };
          return b;
        })
      );
    }
  }

  // 3. Contributor Sticky Cards Grid
  const boardWrap = main.children[2] as HTMLElement | undefined;
  if (boardWrap) {
    const grid = boardWrap.children[0] as HTMLElement | undefined;
    if (grid) {
      const cardColors = ['#FFF1D6', '#A6EDE6', '#FFB3CB', '#FFE680'];
      const tilts = ['-0.8deg', '0.9deg', '0.7deg', '-0.9deg'];
      if (!filteredMembers.length) {
        clearAndAppend(grid, emptyState('No matching members', 'Try a different search or invite teammates to collaborate.', 'Add member', () => openAddMemberModal(ctx)));
      } else {
        clearAndAppend(
          grid,
          ...filteredMembers.map((m, idx) => {
            const st = statsForMember(m.uid);
            const sum = Math.max(1, st.total);
            const col = memberColor(m.uid, ctx.members, idx);
            const avail = m.statusNote || (m.availability === 'focus' ? 'In focus' : m.availability === 'away' ? 'Away' : m.availability === 'offline' ? 'Offline' : 'Available');
            const availBg = avail.toLowerCase().includes('block') ? '#FF6B9D' : avail.toLowerCase().includes('focus') ? '#FFD23F' : '#fff';
            const summaryText = m.responsibilities || `${st.tasks} tasks · ${st.ideas} ideas · ${st.blockers} blockers resolved`;

            const card = el(
              'div',
              {
                'data-note': '',
                style: `--r:${tilts[idx % tilts.length]};transform:rotate(var(--r));position:relative;box-sizing:border-box;padding:30px 26px 24px;background:${
                  cardColors[idx % cardColors.length]
                };border-radius:4px 4px 22px 4px;box-shadow:0 14px 18px -10px rgba(27,27,47,.4),0 1px 0 rgba(27,27,47,.1);display:flex;flex-direction:column;gap:12px;cursor:pointer;`,
              },
              createTape(),
              el(
                'div',
                { style: 'display:flex;justify-content:space-between;align-items:center;' },
                avatarCircle(m.initials || m.displayName.slice(0, 1), col, 40),
                el('span', { style: 'font-size:12px;font-weight:600;letter-spacing:.07em;color:#3A3A52;' }, (m.department || m.role).toUpperCase())
              ),
              el(
                'div',
                { style: 'display:flex;align-items:baseline;justify-content:space-between;' },
                el('span', { style: 'font:700 32px Caveat,cursive;' }, m.displayName),
                el('span', { style: 'font-size:13px;color:#4A4A63;font-weight:600;' }, `${st.total} contribution${st.total === 1 ? '' : 's'}`)
              ),
              el('div', { style: 'font-size:14px;color:#4A4A63;line-height:1.45;' }, summaryText),
              el('div', { style: 'display:flex;gap:8px;align-items:center;' }, el('span', { style: `font-size:13px;font-weight:600;padding:4px 12px;border-radius:99px;background:${availBg};border:1.5px solid #1B1B2F;white-space:nowrap;` }, avail)),
              el(
                'div',
                { style: 'display:flex;gap:3px;height:10px;border:2px solid #1B1B2F;border-radius:99px;overflow:hidden;background:#fff;' },
                el('div', { style: `width:${Math.round((st.tasks / sum) * 100)}%;background:#FFD23F;` }),
                el('div', { style: `width:${Math.round((st.ideas / sum) * 100)}%;background:#FF6B9D;` }),
                el('div', { style: `width:${Math.round((st.blockers / sum) * 100)}%;background:#4ECDC4;` })
              )
            );
            card.onclick = () => openMemberDetailModal(ctx, m, st);
            return card;
          })
        );
      }
    }
  }

  // 4. Aside Team Pulse Sidebar
  const aHead = aside.children[0] as HTMLElement | undefined;
  const chatBtn = aHead?.querySelector<HTMLButtonElement>('button');
  if (chatBtn) {
    chatBtn.title = 'Open Team chat (#general & DMs)';
    chatBtn.onclick = () => openTeamChatModal(ctx);
  }
  const insightBox = aside.children[2] as HTMLElement | undefined;
  if (insightBox) {
    const desc = insightBox.children[2] as HTMLElement | undefined;
    if (desc) {
      desc.textContent = openBlockers.length
        ? `${openBlockers[0].title} Resolving this shared dependency unblocks teammates.`
        : `${ctx.members.length} team member${ctx.members.length === 1 ? '' : 's'} active with zero blocking dependencies right now.`;
    }
  }
  const needsHelpBox = aside.children[3] as HTMLElement | undefined;
  if (needsHelpBox) {
    const desc = needsHelpBox.children[2] as HTMLElement | undefined;
    if (desc) {
      desc.textContent = openBlockers.length
        ? openBlockers.slice(0, 2).map((b) => b.title).join(' · ')
        : 'Everyone is clear — no open help requests.';
    }
  }
  const checkinsBox = aside.children[4] as HTMLElement | undefined;
  if (checkinsBox) {
    const desc = checkinsBox.children[2] as HTMLElement | undefined;
    const distinctCheckinAuthors = new Set(checkins.map((c) => c.authorId)).size;
    if (desc) {
      desc.textContent = `${distinctCheckinAuthors} of ${Math.max(1, ctx.members.length)} shared today.`;
    }
    checkinsBox.style.cursor = 'pointer';
    checkinsBox.onclick = () => openTeamChatModal(ctx);
  }
}
