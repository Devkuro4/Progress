import type { AppContext } from '../lib/shell';
import { avatarCircle, clearAndAppend, el, memberColor } from '../lib/ui';

export function renderConfetti(ctx: AppContext) {
  const stage = document.querySelector<HTMLElement>('body[data-screen="confetti"] > div:first-child');
  if (!stage) return;

  const boards = ctx.snapshot.boards || [];
  const board = boards.find((b) => !b.done) || boards[0];
  const ideas = (ctx.snapshot.records || []).filter((r) => r.kind === 'idea' && (!board || r.boardId === board.id));
  const votes = ctx.snapshot.ideaVotes || [];

  const topBar = stage.children[0] as HTMLElement | undefined;
  if (topBar) {
    const titleEl = topBar.querySelector('span');
    if (titleEl) {
      titleEl.textContent = board ? board.title : ctx.space?.name || 'Product brainstorming';
    }
    const right = topBar.children[1] as HTMLElement | undefined;
    const avatarBox = right?.querySelector<HTMLElement>('div:last-child');
    if (avatarBox && ctx.members.length) {
      clearAndAppend(
        avatarBox,
        ...ctx.members.slice(0, 4).map((m, i) => avatarCircle(m.initials, memberColor(m.uid, ctx.members, i), 32, i > 0))
      );
    }
    topBar.style.cursor = 'pointer';
    topBar.title = 'Return to full Live Brainstorm';
    topBar.onclick = () => {
      location.href = board ? `/brainstorm.html?board=${encodeURIComponent(board.id)}` : '/brainstorm.html';
    };
  }

  // Populate sticky note slots in confetti snapshot
  const noteCards = [...stage.querySelectorAll<HTMLElement>(':scope > div[style*="border-radius:14px"]')];
  if (ideas.length) {
    noteCards.forEach((card, i) => {
      const idea = ideas[i];
      if (!idea) {
        card.hidden = true;
        return;
      }
      card.hidden = false;
      const vCount = votes.filter((v) => v.ideaId === idea.id).length;
      const badge = card.querySelector('span');
      clearAndAppend(card, el('span', {}, idea.title));
      if (badge) {
        badge.textContent = `+${vCount}`;
        card.append(badge);
      }
      card.style.cursor = 'pointer';
      card.onclick = () => {
        location.href = `/brainstorm.html?board=${encodeURIComponent(board?.id || '')}`;
      };
    });
  } else {
    noteCards.forEach((card, i) => {
      if (i > 0) card.hidden = true;
      else {
        const badge = card.querySelector('span');
        clearAndAppend(card, el('span', {}, 'Start brainstorming in your workspace'), badge);
        card.style.cursor = 'pointer';
        card.onclick = () => { location.href = '/brainstorm.html'; };
      }
    });
  }

  // Update AI facilitator prompt box
  const aiBox = stage.lastElementChild as HTMLElement | undefined;
  if (aiBox) {
    const p1 = aiBox.querySelector<HTMLParagraphElement>('p:first-of-type');
    if (p1) {
      p1.textContent = ideas.length
        ? `${ideas.length} ideas captured in ${ctx.space?.name || 'this workspace'}. Click to jump into the live board.`
        : 'Ready when you are. Click to open the interactive Live Brainstorm board.';
    }
    aiBox.style.cursor = 'pointer';
    aiBox.onclick = () => { location.href = '/brainstorm.html'; };
  }
}
