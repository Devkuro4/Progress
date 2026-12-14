import {
  deleteWorkspaceRecord,
  saveWorkspaceRecord,
  sendTeamMessage,
  toggleDecisionVote,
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
} from '../lib/ui';

let junctionsZoom = 1;
let activeCriterionId = '';

export function renderJunctions(ctx: AppContext) {
  const aside = document.querySelector<HTMLElement>('body[data-screen="junctions"] aside');
  const mainCol = aside?.previousElementSibling as HTMLElement | undefined;
  if (!mainCol || !aside) return;
  mainCol.dataset.pCanvasMain = '1';
  mainCol.parentElement!.dataset.pCanvasLayout = '1';

  const records = ctx.snapshot.records || [];
  const questionRec = records.find(
    (r) => r.kind === 'board_summary' && r.meta?.subType === 'decision_question'
  );
  const options = records.filter((r) => r.kind === 'decision');
  const criteria = records.filter((r) => r.kind === 'criterion');
  const facts = records.filter((r) => r.kind === 'fact');
  const assumptions = records.filter((r) => r.kind === 'assumption');
  const risks = records.filter((r) => r.kind === 'risk');
  const votes = ctx.snapshot.decisionVotes || [];

  // Score & vote helper
  const optionScore = (opt: T.WorkspaceRecord, codeIdx: number) => {
    const code = ['A', 'B', 'C', 'D'][codeIdx] || '';
    const vCount = votes.filter((v) => v.decisionId === opt.id).length;
    let critTotal = 0;
    for (const c of criteria) {
      const w = c.meta?.weight === 'high' ? 2 : c.meta?.weight === 'medium' ? 1.5 : 1;
      const sc = Number(c.meta?.scores?.[opt.id] ?? c.meta?.scores?.[code] ?? 0);
      critTotal += sc * w;
    }
    return { vCount, critTotal };
  };

  const ranked = options
    .map((o, idx) => ({ opt: o, idx, ...optionScore(o, idx) }))
    .sort((a, b) => b.vCount - a.vCount || b.critTotal - a.critTotal);
  const leading = ranked[0] || null;

  // 1. Hero header
  const hero = mainCol.children[0] as HTMLElement | undefined;
  if (hero) {
    const subSpan = hero.querySelector<HTMLElement>('h1 + span');
    const voterSet = new Set(votes.map((v) => v.voterId));
    if (subSpan) {
      subSpan.textContent = `${options.length} option${options.length === 1 ? '' : 's'} · ${criteria.length} criteria · ${voterSet.size}/${ctx.members.length || 1} voters`;
    }
    const btns = [...hero.querySelectorAll<HTMLButtonElement>('button')];
    const critBtn = btns.find((b) => b.textContent?.includes('Criteria'));
    const assumpBtn = btns.find((b) => b.textContent?.includes('Assumptions'));
    const addOptBtn = btns.find((b) => b.textContent?.includes('Add option'));

    if (critBtn) {
      critBtn.textContent = `Criteria · ${criteria.length}`;
      critBtn.onclick = () => {
        aside.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        aside.querySelector<HTMLTextAreaElement>('textarea')?.focus();
      };
    }
    if (assumpBtn) {
      assumpBtn.onclick = () => openEvidenceModal(ctx, 'assumption', facts, assumptions, risks);
    }
    if (addOptBtn) {
      addOptBtn.disabled = !ctx.writable;
      addOptBtn.onclick = () => openOptionModal(ctx);
    }
  }

  // 2. KPI Pills (Facts, Assumptions, Risks, Votes)
  const kpiWrap = mainCol.children[1] as HTMLElement | undefined;
  if (kpiWrap) {
    const pills = [...kpiWrap.querySelectorAll<HTMLElement>(':scope > div:first-child > span')];
    const specs: { count: number; kind?: 'fact' | 'assumption' | 'risk' }[] = [
      { count: facts.length, kind: 'fact' },
      { count: assumptions.length, kind: 'assumption' },
      { count: risks.length, kind: 'risk' },
      { count: votes.length },
    ];
    pills.forEach((pill, i) => {
      const sp = specs[i];
      if (!sp) return;
      const numEl = pill.querySelector<HTMLElement>(':scope > span:last-child');
      if (numEl) numEl.textContent = String(sp.count);
      if (sp.kind) {
        pill.style.cursor = 'pointer';
        pill.onclick = () => openEvidenceModal(ctx, sp.kind!, facts, assumptions, risks);
      }
    });
  }

  // 3. Dominant Dotted Canvas Board
  const boardContainer = mainCol.children[2] as HTMLElement | undefined;
  if (boardContainer) {
    boardContainer.dataset.pBoard = '1';
    const bgDecor = [...boardContainer.children].slice(0, 2);

    let viewport = boardContainer.querySelector<HTMLElement>('.p-board-viewport');
    let world = boardContainer.querySelector<HTMLElement>('.p-board-world');
    if (!viewport || !world) {
      boardContainer.replaceChildren(...bgDecor);
      viewport = el('div', { class: 'p-board-viewport', role: 'region', 'aria-label': 'Decision board' });
      world = el('div', { class: 'p-board-world', style: 'width:1000px;height:760px;' });
      viewport.append(world);
      boardContainer.append(viewport);
    }

    const applyScale = () => {
      const rect = viewport!.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const baseScale = Math.min(rect.width / 1000, rect.height / 760);
      const eff = baseScale * junctionsZoom;
      const dx = Math.max(0, (rect.width - 1000 * eff) / 2);
      const dy = Math.max(0, (rect.height - 760 * eff) / 2);
      world!.style.transform = `translate(${dx}px, ${dy}px) scale(${eff})`;
    };
    requestAnimationFrame(applyScale);
    if (!(viewport as any)._ro) {
      const ro = new ResizeObserver(applyScale);
      ro.observe(viewport);
      (viewport as any)._ro = ro;
    }

    // Build SVG curved paths
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 1000 760');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;');

    const shownOptions = options.slice(0, 3);
    const optYs = [155, 345, 535];
    const optStrokeColors = ['#6B4DF0', '#C8497A', '#2A9D94'];
    shownOptions.forEach((opt, i) => {
      const y = optYs[i];
      const isLead = leading?.opt.id === opt.id;
      const p1 = document.createElementNS(ns, 'path');
      p1.setAttribute('d', `M290 320 C335 320 335 ${y} 370 ${y}`);
      p1.setAttribute('fill', 'none');
      p1.setAttribute('stroke', optStrokeColors[i]);
      p1.setAttribute('stroke-width', isLead ? '4' : '2.5');
      p1.setAttribute('stroke-linecap', 'round');

      const p2 = document.createElementNS(ns, 'path');
      p2.setAttribute('d', `M630 ${y} C675 ${y} 675 ${290 + i * 28} 710 ${290 + i * 28}`);
      p2.setAttribute('fill', 'none');
      p2.setAttribute('stroke', optStrokeColors[i]);
      p2.setAttribute('stroke-width', isLead ? '4' : '2.5');
      p2.setAttribute('stroke-linecap', 'round');
      svg.append(p1, p2);
    });

    // Column labels
    const colLabels = [
      el('div', { style: 'position:absolute;left:30px;top:18px;font:700 28px Caveat,cursive;color:#4A4A63;' }, 'The question'),
      el('div', { style: 'position:absolute;left:370px;top:18px;font:700 28px Caveat,cursive;color:#4A4A63;' }, 'Options on the table'),
      el('div', { style: 'position:absolute;left:710px;top:18px;font:700 28px Caveat,cursive;color:#4A4A63;' }, 'What decides it'),
    ];

    // Decision question sticky note
    const qNote = el(
      'div',
      {
        'data-note': '',
        class: 'p-clickable',
        style: 'position:absolute;left:30px;top:255px;width:260px;min-height:132px;padding:18px 20px;background:#CBC1FF;--r:-1.5deg;transform:rotate(var(--r));border-radius:4px 4px 24px 4px;box-shadow:0 14px 18px -10px rgba(27,27,47,.4),0 1px 0 rgba(27,27,47,.1);',
      },
      createTape(),
      el('div', { style: 'font-size:12px;font-weight:600;letter-spacing:.07em;color:#3A3A52;' }, 'DECISION'),
      el('div', { style: 'font:700 30px/1 Caveat,cursive;margin:6px 0 8px;' }, questionRec?.title || 'Frame a team decision'),
      el('div', { style: 'font-size:14px;line-height:1.45;color:#3A3A52;' }, questionRec?.text || 'Click to define the decision question and deadline.')
    );
    qNote.onclick = () => {
      if (!ctx.writable) return;
      promptDialog({
        title: 'Decision question',
        submitLabel: 'Save question',
        fields: [
          { name: 'title', label: 'Question', value: questionRec?.title || '', placeholder: 'e.g. Pick the real-time approach' },
          { name: 'text', label: 'Context & deadline', type: 'textarea', value: questionRec?.text || '', placeholder: 'e.g. For the hackathon. Decide by Friday, 5 PM.' },
        ],
        onSubmit: async (vals, close) => {
          if (!vals.title.trim()) throw new Error('Enter a decision question.');
          await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
            id: questionRec?.id,
            kind: 'board_summary',
            title: vals.title.trim(),
            text: vals.text.trim(),
            meta: { subType: 'decision_question' },
          });
          close();
          notify('Saved decision question', 'success');
          await ctx.reload();
        },
      });
    };

    // Option cards (A, B, C)
    const optionBgs = ['#FFE680', '#FFB3CB', '#A6EDE6'];
    const optionRots = [-1, 1.2, -0.8];
    const optionTops = [70, 260, 450];
    const optionNodes = shownOptions.length
      ? shownOptions.map((opt, idx) => {
          const optVotes = votes.filter((v) => v.decisionId === opt.id);
          const myVoted = optVotes.some((v) => v.voterId === ctx.user.uid);
          const isLead = leading?.opt.id === opt.id;
          const activeCrit = criteria.find((c) => c.id === activeCriterionId);
          const critHighlight = activeCrit ? activeCrit.meta?.scores?.[opt.id] : null;
          const card = el(
            'div',
            {
              'data-note': '',
              class: 'p-clickable',
              style: `position:absolute;left:370px;top:${optionTops[idx]}px;width:260px;min-height:166px;padding:18px 20px;background:${
                optionBgs[idx % 3]
              };--r:${optionRots[idx % 3]}deg;transform:rotate(var(--r));border-radius:4px 4px 24px 4px;box-shadow:${
                isLead || myVoted ? '0 0 0 4px #6B4DF0,' : ''
              }0 14px 18px -10px rgba(27,27,47,.4),0 1px 0 rgba(27,27,47,.1);`,
            },
            createTape(),
            el(
              'span',
              {
                style: `position:absolute;top:-14px;right:16px;font-size:13px;font-weight:600;padding:3px 12px;border-radius:99px;background:${
                  myVoted ? '#4ECDC4' : '#FFD23F'
                };border:2px solid #1B1B2F;`,
              },
              `${optVotes.length} vote${optVotes.length === 1 ? '' : 's'}${myVoted ? ' · You' : ''}`
            ),
            el('div', { style: 'font-size:12px;font-weight:600;letter-spacing:.07em;color:#3A3A52;' }, `OPTION ${['A', 'B', 'C'][idx]}${opt.done ? ' · CHOSEN' : ''}`),
            el('div', { style: 'font:700 30px/1 Caveat,cursive;margin:6px 0 8px;' }, opt.title),
            el('div', { style: 'font-size:14px;line-height:1.45;color:#3A3A52;' }, critHighlight ? `${activeCrit!.title}: ${critHighlight}/5 · ${opt.text}` : opt.text || 'Click to vote, compare, or edit.')
          );
          card.onclick = () => openInspectOptionModal(ctx, opt, options, criteria, votes, idx);
          return card;
        })
      : [
          el(
            'div',
            { style: 'position:absolute;left:350px;top:210px;width:300px;' },
            emptyState(
              'No decision options yet',
              'Add options to compare against criteria and gather team votes.',
              ctx.writable ? '+ Add first option' : undefined,
              () => openOptionModal(ctx)
            )
          ),
        ];

    // Leaning sticky card
    const leadLabel = leading ? `Option ${['A', 'B', 'C'][leading.idx]} · ${leading.opt.title}` : 'No leader yet';
    const leaningCard = el(
      'div',
      {
        'data-note': '',
        style: 'position:absolute;left:710px;top:215px;width:260px;min-height:166px;padding:18px 20px;background:#fff;--r:1.5deg;transform:rotate(var(--r));border-radius:4px 4px 24px 4px;box-shadow:0 14px 18px -10px rgba(27,27,47,.4),0 1px 0 rgba(27,27,47,.1);',
      },
      createTape(),
      el('div', { style: 'font-size:12px;font-weight:600;letter-spacing:.07em;color:#3A3A52;' }, 'LEANING'),
      el('div', { style: 'font:700 28px/1.05 Caveat,cursive;margin:6px 0 8px;' }, leadLabel),
      el('div', { style: 'font-size:14px;line-height:1.45;color:#3A3A52;' }, leading ? `${leading.vCount} vote${leading.vCount === 1 ? '' : 's'}. Advisory only: the team decides.` : 'Add options and cast team votes to surface a clear recommendation.')
    );

    // Confetti Turn into a project button
    const partyLabel = el(
      'label',
      { class: 'party', style: 'position:absolute;left:710px;top:415px;width:260px;' },
      el('input', { type: 'checkbox' }),
      el('span', { class: 'face' }, el('span', { class: 'todo' }, 'Turn into a project'), el('span', { class: 'done' }, 'Project created. Nice work!')),
      el('i', { style: '--x:-90px;--y:-60px;background:#FF6B9D' }),
      el('i', { style: '--x:-50px;--y:-90px;background:#FFD23F' }),
      el('i', { style: '--x:0px;--y:-100px;background:#4ECDC4' }),
      el('i', { style: '--x:50px;--y:-90px;background:#6B4DF0' }),
      el('i', { style: '--x:90px;--y:-60px;background:#FF9F45' })
    );
    const partyInput = partyLabel.querySelector<HTMLInputElement>('input')!;
    partyInput.onchange = async () => {
      if (!ctx.writable) {
        partyInput.checked = false;
        notify('Viewers cannot create projects.', 'error');
        return;
      }
      const chosen = leading?.opt;
      if (!chosen) {
        partyInput.checked = false;
        openOptionModal(ctx);
        return;
      }
      try {
        if (!chosen.done) {
          await saveWorkspaceRecord(ctx.spaceId, ctx.profile, { id: chosen.id, kind: 'decision', title: chosen.title, done: true });
        }
        const projId = await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
          kind: 'project',
          title: chosen.title,
          text: `Decided in Junctions${questionRec ? ` (${questionRec.title})` : ''}.`,
          referenceId: chosen.id,
          meta: { status: 'In progress', startWeek: 1, spanWeeks: 3, color: '#FFD23F' },
        });
        await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
          kind: 'task',
          title: `Kickoff: ${chosen.title}`,
          referenceId: projId,
          meta: { priority: 'High', status: 'To do' },
        });
        notify('Decision turned into a project in Ship!', 'success');
        setTimeout(() => { location.href = '/ship.html'; }, 850);
      } catch (err) {
        partyInput.checked = false;
        notify(err instanceof Error ? err.message : 'Unable to create project.', 'error');
      }
    };

    // Who chose what voter roster card
    const votersMap = new Map<string, string[]>();
    for (const v of votes) {
      const optIdx = shownOptions.findIndex((o) => o.id === v.decisionId);
      const label = optIdx >= 0 ? `Option ${['A', 'B', 'C'][optIdx]}` : 'an option';
      const arr = votersMap.get(v.voterId) || [];
      arr.push(label);
      votersMap.set(v.voterId, arr);
    }
    const votedCount = ctx.members.filter((m) => votersMap.has(m.uid)).length;
    const rosterCard = el(
      'div',
      {
        style: 'position:absolute;left:30px;bottom:20px;width:305px;padding:16px 20px;background:#fff;border:2px solid #1B1B2F;border-radius:16px;',
      },
      el('div', { style: 'font:700 17px Bricolage Grotesque,sans-serif;margin-bottom:6px;' }, `Who chose what · ${votedCount} of ${ctx.members.length || 1} are in`),
      el(
        'div',
        { style: 'display:grid;grid-template-columns:1fr;' },
        ...ctx.members.slice(0, 4).map((m, i) => {
          const choices = votersMap.get(m.uid);
          const col = memberColor(m.uid, ctx.members, i);
          const row = el(
            'div',
            { style: 'display:flex;align-items:center;gap:10px;min-height:40px;font-size:14px;' },
            avatarCircle(m.initials, col, 32),
            el('span', {}, el('b', {}, `${m.displayName} `), choices ? `voted ${choices.join(', ')}` : "hasn't voted yet — nudge?")
          );
          if (!choices && ctx.writable && m.uid !== ctx.user.uid) {
            row.classList.add('p-clickable');
            row.onclick = async () => {
              await sendTeamMessage(ctx.spaceId, 'general', ctx.profile, `Friendly nudge for ${m.displayName}: please cast your vote in Junctions!`);
              notify(`Nudged ${m.displayName} in #general`, 'success');
            };
          }
          return row;
        })
      )
    );

    clearAndAppend(world, svg, ...colLabels, qNote, ...optionNodes, leaningCard, partyLabel, rosterCard);

    // Zoom controls HUD
    for (const old of boardContainer.querySelectorAll('.p-board-zoom-bar')) old.remove();
    const zOut = el('button', { type: 'button', 'aria-label': 'Zoom out' }, '–');
    const zLbl = el('span', { style: 'min-width:44px;text-align:center;font-weight:700;font-size:13px;' }, `${Math.round(junctionsZoom * 100)}%`);
    const zIn = el('button', { type: 'button', 'aria-label': 'Zoom in' }, '+');
    zOut.onclick = () => { junctionsZoom = Math.max(0.7, +(junctionsZoom - 0.15).toFixed(2)); renderJunctions(ctx); };
    zIn.onclick = () => { junctionsZoom = Math.min(1.5, +(junctionsZoom + 0.15).toFixed(2)); renderJunctions(ctx); };
    boardContainer.append(el('div', { class: 'p-board-zoom-bar', style: 'top:auto;bottom:16px;right:16px;' }, zOut, zLbl, zIn));
  }

  // 4. Right Sidebar (#a -> Criteria + Assumptions + Add criterion)
  const headRow = aside.children[0];
  const introP = aside.children[1];
  const criteriaNodes = criteria.map((c) => {
    const weight = String(c.meta?.weight || 'medium');
    const isActive = activeCriterionId === c.id;
    const card = el(
      'div',
      {
        class: 'p-clickable',
        style: `padding:16px;border:2px solid #1B1B2F;border-radius:14px;background:${isActive ? '#FFE680' : '#FFF8EC'};`,
      },
      el(
        'div',
        { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;' },
        el('span', { style: 'font-size:12px;font-weight:600;padding:3px 10px;border-radius:99px;background:#FFD23F;border:1.5px solid #1B1B2F;' }, `weight: ${weight}`),
        el('span', { style: 'font-size:12px;color:#4A4A63;' }, `by ${c.authorName}`)
      ),
      el('div', { style: 'font-weight:700;font-size:16px;margin:10px 0;' }, c.title),
      el(
        'div',
        { style: 'display:flex;gap:6px;flex-wrap:wrap;' },
        ...options.slice(0, 3).map((opt, idx) => {
          const code = ['A', 'B', 'C'][idx];
          const val = Number(c.meta?.scores?.[opt.id] ?? c.meta?.scores?.[code] ?? 3);
          return el(
            'span',
            { style: `font-size:12.5px;font-weight:600;padding:3px 10px;border-radius:99px;background:${['#FFE680', '#FFB3CB', '#A6EDE6'][idx]};border:1.5px solid #1B1B2F;` },
            `${code} ${val}/5`
          );
        })
      )
    );
    card.onclick = () => {
      activeCriterionId = activeCriterionId === c.id ? '' : c.id;
      renderJunctions(ctx);
    };
    card.ondblclick = () => {
      if (ctx.writable) openCriterionModal(ctx, c, options);
    };
    return card;
  });

  // Assumptions card
  const ns = 'http://www.w3.org/2000/svg';
  const stickySvg = document.createElementNS(ns, 'svg');
  stickySvg.setAttribute('width', '58');
  stickySvg.setAttribute('height', '58');
  stickySvg.setAttribute('viewBox', '0 0 64 64');
  stickySvg.setAttribute('fill', 'none');
  stickySvg.setAttribute('style', 'flex:none;');
  const rectEl = document.createElementNS(ns, 'rect');
  rectEl.setAttribute('x', '8');
  rectEl.setAttribute('y', '10');
  rectEl.setAttribute('width', '46');
  rectEl.setAttribute('height', '46');
  rectEl.setAttribute('rx', '4');
  rectEl.setAttribute('fill', '#FFE680');
  rectEl.setAttribute('stroke', '#1B1B2F');
  rectEl.setAttribute('stroke-width', '2.5');
  rectEl.setAttribute('transform', 'rotate(-6 31 33)');
  const qPath = document.createElementNS(ns, 'path');
  qPath.setAttribute('d', 'M24 26c0-6 14-6 14 1 0 5-7 5-7 10M31 45v1');
  qPath.setAttribute('stroke', '#1B1B2F');
  qPath.setAttribute('stroke-width', '3');
  qPath.setAttribute('stroke-linecap', 'round');
  qPath.setAttribute('transform', 'rotate(-6 31 33)');
  stickySvg.append(rectEl, qPath);

  const assumptionsBox = el(
    'div',
    {
      class: 'p-clickable',
      style: 'display:flex;gap:14px;align-items:center;padding:16px;border:2px dashed #1B1B2F;border-radius:16px;background:#fff;',
    },
    stickySvg,
    assumptions.length
      ? el(
          'div',
          {},
          el('div', { style: 'font:700 24px/1 Caveat,cursive;' }, `${assumptions.length} assumption${assumptions.length === 1 ? '' : 's'} logged`),
          el('div', { style: 'font-size:13.5px;line-height:1.45;color:#4A4A63;margin-top:4px;' }, assumptions.slice(0, 2).map((a) => `• ${a.title}`).join(' '))
        )
      : el(
          'div',
          {},
          el('div', { style: 'font:700 26px/1 Caveat,cursive;' }, 'No assumptions yet'),
          el('div', { style: 'font-size:14px;line-height:1.45;color:#4A4A63;margin-top:4px;' }, "What are we taking for granted? Jot one down and we'll flag it when a vote depends on it.")
        )
  );
  assumptionsBox.onclick = () => openEvidenceModal(ctx, 'assumption', facts, assumptions, risks);

  const addLabel = el('div', { style: 'font-size:12px;font-weight:600;letter-spacing:.07em;color:#4A4A63;margin-top:4px;' }, 'ADD A CRITERION');
  const ta = el('textarea', {
    'aria-label': 'New criterion',
    placeholder: 'What else matters here? Say it in your own words.',
    style: 'box-sizing:border-box;width:100%;height:78px;padding:12px 14px;border:2px solid #1B1B2F;border-radius:12px;font:400 15px Schibsted Grotesk,sans-serif;resize:none;',
  });
  const addCritBtn = el(
    'button',
    {
      type: 'button',
      style: 'min-height:46px;padding:0 22px;border-radius:99px;border:2px solid #1B1B2F;background:#FFD23F;font:600 15px Schibsted Grotesk,sans-serif;color:#1B1B2F;display:flex;align-items:center;justify-content:center;',
    },
    'Add criterion'
  );
  addCritBtn.disabled = !ctx.writable;
  addCritBtn.onclick = async () => {
    const val = ta.value.trim();
    if (!val) {
      ta.focus();
      return;
    }
    const defaultScores: Record<string, number> = {};
    options.forEach((o) => { defaultScores[o.id] = 3; });
    await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
      kind: 'criterion',
      title: val,
      meta: { weight: 'medium', scores: defaultScores },
    });
    ta.value = '';
    notify('Added criterion', 'success');
    await ctx.reload();
  };

  clearAndAppend(aside, headRow, introP, ...criteriaNodes, assumptionsBox, addLabel, ta, addCritBtn);
}

function openOptionModal(ctx: AppContext, existing?: T.WorkspaceRecord) {
  const ideas = (ctx.snapshot.records || []).filter((r) => r.kind === 'idea');
  promptDialog({
    title: existing ? 'Edit decision option' : 'Add decision option',
    submitLabel: existing ? 'Save option' : 'Add option',
    fields: [
      { name: 'title', label: 'Option title', value: existing?.title || '', placeholder: 'e.g. Managed realtime service' },
      { name: 'text', label: 'Trade-offs & summary', type: 'textarea', value: existing?.text || '' },
      {
        name: 'referenceId',
        label: 'Source brainstorm idea',
        type: 'select',
        value: existing?.referenceId || '',
        options: [['', 'None'], ...ideas.map((i): [string, string] => [i.id, i.title])],
      },
    ],
    onSubmit: async (vals, close) => {
      if (!vals.title.trim()) throw new Error('Enter an option title.');
      await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
        id: existing?.id,
        kind: 'decision',
        title: vals.title.trim(),
        text: vals.text.trim(),
        referenceId: vals.referenceId || '',
      });
      close();
      notify(existing ? 'Option updated' : 'Option added', 'success');
      await ctx.reload();
    },
    extraButton: existing && ctx.writable
      ? {
          label: 'Delete',
          className: 'p-btn-danger',
          onClick: async (close) => {
            await deleteWorkspaceRecord(ctx.spaceId, existing.id);
            close();
            notify('Option deleted', 'info');
            await ctx.reload();
          },
        }
      : undefined,
  });
}

function openInspectOptionModal(
  ctx: AppContext,
  opt: T.WorkspaceRecord,
  allOpts: T.WorkspaceRecord[],
  criteria: T.WorkspaceRecord[],
  votes: T.DecisionVote[],
  idx: number
) {
  const optVotes = votes.filter((v) => v.decisionId === opt.id);
  const myVoted = optVotes.some((v) => v.voterId === ctx.user.uid);
  openDialog(`Option ${['A', 'B', 'C'][idx] || ''}: ${opt.title}`, (close, body) => {
    const voteBtn = el(
      'button',
      { type: 'button', class: `p-btn ${myVoted ? 'p-btn-teal' : 'p-btn-primary'}` },
      myVoted ? `✓ Voted (${optVotes.length})` : `Vote for this option (${optVotes.length})`
    );
    voteBtn.disabled = !ctx.writable || opt.done;
    voteBtn.onclick = async () => {
      await toggleDecisionVote(ctx.spaceId, opt.id, ctx.profile, myVoted);
      close();
      await ctx.reload();
    };

    const editBtn = el('button', { type: 'button', class: 'p-btn' }, 'Edit option');
    editBtn.disabled = !ctx.writable;
    editBtn.onclick = () => {
      close();
      openOptionModal(ctx, opt);
    };

    const scoreList = el('div', { style: 'display:flex;flex-direction:column;gap:8px;' });
    for (const c of criteria) {
      const val = Number(c.meta?.scores?.[opt.id] ?? 3);
      const sel = el(
        'select',
        { class: 'p-select', style: 'width:90px;min-height:36px;' },
        ...[1, 2, 3, 4, 5].map((n) => {
          const o = el('option', { value: String(n) }, `${n}/5`);
          if (n === val) o.selected = true;
          return o;
        })
      );
      sel.disabled = !ctx.writable;
      sel.onchange = async () => {
        await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
          id: c.id,
          kind: 'criterion',
          title: c.title,
          meta: { ...(c.meta || {}), scores: { ...(c.meta?.scores || {}), [opt.id]: Number(sel.value) } },
        });
        await ctx.reload();
      };
      scoreList.append(
        el('div', { style: 'display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border:1.5px solid #1B1B2F;border-radius:10px;background:#fff;' }, el('b', { style: 'font-size:14px;' }, c.title), sel)
      );
    }

    body.append(
      el('p', { style: 'margin:0;font-size:15px;line-height:1.5;' }, opt.text || 'No notes attached.'),
      el('div', { style: 'font-size:13px;color:#4A4A63;' }, optVotes.length ? `Voters: ${optVotes.map((v) => v.voterName).join(', ')}` : 'No votes yet.')
    );
    if (criteria.length) {
      body.append(el('b', { style: 'font-size:13px;' }, 'Criteria scores'), scoreList);
    }
    body.append(el('div', { class: 'p-dialog-actions' }, editBtn, voteBtn));
  });
  void allOpts;
}

function openCriterionModal(ctx: AppContext, crit: T.WorkspaceRecord, options: T.WorkspaceRecord[]) {
  promptDialog({
    title: 'Edit criterion',
    submitLabel: 'Save',
    fields: [
      { name: 'title', label: 'Criterion', value: crit.title },
      {
        name: 'weight',
        label: 'Weight',
        type: 'select',
        value: String(crit.meta?.weight || 'medium'),
        options: [
          ['high', 'High'],
          ['medium', 'Medium'],
          ['low', 'Low'],
        ],
      },
    ],
    onSubmit: async (vals, close) => {
      if (!vals.title.trim()) throw new Error('Enter a title.');
      await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
        id: crit.id,
        kind: 'criterion',
        title: vals.title.trim(),
        meta: { ...(crit.meta || {}), weight: vals.weight as 'high' | 'medium' | 'low' },
      });
      close();
      await ctx.reload();
    },
    extraButton: {
      label: 'Delete',
      className: 'p-btn-danger',
      onClick: async (close) => {
        await deleteWorkspaceRecord(ctx.spaceId, crit.id);
        close();
        await ctx.reload();
      },
    },
  });
  void options;
}

function openEvidenceModal(
  ctx: AppContext,
  initialKind: 'fact' | 'assumption' | 'risk',
  facts: T.WorkspaceRecord[],
  assumptions: T.WorkspaceRecord[],
  risks: T.WorkspaceRecord[]
) {
  openDialog('Facts, assumptions & risks', (close, body) => {
    const groups: { kind: 'fact' | 'assumption' | 'risk'; label: string; items: T.WorkspaceRecord[]; bg: string }[] = [
      { kind: 'fact', label: 'Facts', items: facts, bg: '#A6EDE6' },
      { kind: 'assumption', label: 'Assumptions', items: assumptions, bg: '#FFE680' },
      { kind: 'risk', label: 'Risks', items: risks, bg: '#FFB3CB' },
    ];
    for (const g of groups) {
      const box = el('div', { style: 'padding:12px;border:2px solid #1B1B2F;border-radius:12px;background:#fff;display:flex;flex-direction:column;gap:8px;' });
      box.append(el('div', { style: `align-self:flex-start;font-size:12px;font-weight:700;padding:3px 10px;border-radius:99px;background:${g.bg};border:1.5px solid #1B1B2F;` }, `${g.label} (${g.items.length})`));
      for (const item of g.items) {
        const del = el('button', { type: 'button', class: 'p-btn p-btn-sm', style: 'min-height:28px;padding:0 8px;' }, '×');
        del.disabled = !ctx.writable;
        del.onclick = async () => {
          await deleteWorkspaceRecord(ctx.spaceId, item.id);
          close();
          await ctx.reload();
        };
        box.append(el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:14px;' }, el('span', {}, item.title), del));
      }
      if (!g.items.length) box.append(el('span', { style: 'font-size:13px;color:#4A4A63;' }, `No ${g.label.toLowerCase()} yet.`));
      body.append(box);
    }

    if (ctx.writable) {
      const kindSel = el(
        'select',
        { class: 'p-select' },
        el('option', { value: 'fact' }, 'Fact'),
        el('option', { value: 'assumption' }, 'Assumption'),
        el('option', { value: 'risk' }, 'Risk')
      );
      kindSel.value = initialKind;
      const titleInp = el('input', { class: 'p-input', placeholder: 'Add fact, assumption, or risk…' });
      const addBtn = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Add');
      addBtn.onclick = async () => {
        if (!titleInp.value.trim()) return;
        await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
          kind: kindSel.value as T.RecordKind,
          title: titleInp.value.trim(),
        });
        close();
        notify('Saved to Junctions', 'success');
        await ctx.reload();
      };
      body.append(el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, kindSel, titleInp, addBtn));
    }
  });
}
