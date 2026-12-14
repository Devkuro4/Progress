import {
  addRecordComment,
  createBoard,
  deleteWorkspaceRecord,
  saveWorkspaceRecord,
  toggleBoardDone,
  toggleIdeaVote,
} from '../lib/localService';
import type { AppContext } from '../lib/shell';
import type * as T from '../types/progress';
import {
  avatarCircle,
  clearAndAppend,
  createTape,
  el,
  emptyState,
  formatRemaining,
  memberColor,
  notify,
  openDialog,
  promptDialog,
} from '../lib/ui';

type BoardTool = 'select' | 'sticky' | 'text' | 'draw' | 'connect';

const LOGICAL_W = 1200;
const LOGICAL_H = 760;
const STICKY_PALETTE = ['#FFE680', '#FFB3CB', '#A6EDE6', '#FFD23F', '#CBC1FF', '#FF9F45'];

let activeBoardId = '';
let activeTool: BoardTool = 'select';
let boardZoom = 1;
let selectedNodeId = '';
let connectSourceId = '';
let searchFilter = '';
let panOffset = { x: 0, y: 0 };

// WebSocket live room state
let ws: WebSocket | null = null;
let wsRoomKey = '';
let peers: T.PeerCursor[] = [];
let roundState: T.RoundState | null = null;
let lastCursorSent = 0;
let onRoomUpdate: (() => void) | null = null;

function ensureRoomConnection(spaceId: string, boardId: string) {
  const key = `${spaceId}:${boardId}`;
  if (ws && wsRoomKey === key && ws.readyState <= 1) return;
  try {
    ws?.close();
  } catch {}
  wsRoomKey = key;
  peers = [];
  roundState = null;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const sock = new WebSocket(`${proto}//${location.host}/ws`);
  ws = sock;
  sock.addEventListener('open', () => {
    sock.send(JSON.stringify({ type: 'auth', spaceId, boardId }));
  });
  sock.addEventListener('message', (event) => {
    try {
      const msg = JSON.parse(String(event.data));
      if (msg.type === 'presence:state') {
        peers = msg.peers || [];
        onRoomUpdate?.();
      } else if (msg.type === 'cursor:moved') {
        const idx = peers.findIndex((p) => p.uid === msg.uid);
        const entry: T.PeerCursor = {
          uid: msg.uid,
          name: msg.name,
          initials: msg.initials || String(msg.name || 'U').slice(0, 2).toUpperCase(),
          color: msg.color || '#6B4DF0',
          x: msg.x,
          y: msg.y,
        };
        if (idx >= 0) peers[idx] = entry;
        else peers.push(entry);
        updateCursorsLayer();
      } else if (msg.type === 'round:state') {
        roundState = msg.round || null;
        onRoomUpdate?.();
      }
    } catch {}
  });
}

function updateCursorsLayer(myUid?: string) {
  const layer = document.querySelector<HTMLElement>('.p-board-cursors');
  if (!layer) return;
  const shown = peers.filter((p) => p.uid !== myUid && p.x !== null && p.y !== null);
  clearAndAppend(
    layer,
    ...shown.map((p) => {
      const tag = el(
        'div',
        {
          class: 'board-cursor',
          style: `position:absolute;left:${p.x}px;top:${p.y}px;display:flex;align-items:flex-start;gap:2px;pointer-events:none;`,
        },
        (() => {
          const ns = 'http://www.w3.org/2000/svg';
          const svg = document.createElementNS(ns, 'svg');
          svg.setAttribute('width', '22');
          svg.setAttribute('height', '22');
          svg.setAttribute('viewBox', '0 0 20 20');
          const path = document.createElementNS(ns, 'path');
          path.setAttribute('d', 'M3 2l13 7-6 2-2 6z');
          path.setAttribute('fill', p.color || '#FF6B9D');
          path.setAttribute('stroke', '#1B1B2F');
          path.setAttribute('stroke-width', '1.5');
          svg.append(path);
          return svg;
        })(),
        el(
          'span',
          {
            style: `margin-top:14px;padding:4px 11px;border-radius:99px;background:${p.color || '#FF6B9D'};border:2px solid #1B1B2F;font-weight:700;font-size:13px;color:#1B1B2F;white-space:nowrap;`,
          },
          p.name
        )
      );
      return tag;
    })
  );
}

let roundClockInterval: ReturnType<typeof setInterval> | undefined;

export function renderBrainstorm(ctx: AppContext) {
  const aside = document.querySelector<HTMLElement>('body[data-screen="brainstorm"] aside');
  const mainCol = aside?.previousElementSibling as HTMLElement | undefined;
  if (!mainCol || !aside) return;
  mainCol.dataset.pCanvasMain = '1';
  mainCol.parentElement!.dataset.pCanvasLayout = '1';

  const boards = ctx.snapshot.boards || [];
  const urlBoard = new URLSearchParams(location.search).get('board');
  if (urlBoard && boards.some((b) => b.id === urlBoard)) activeBoardId = urlBoard;
  else if (!activeBoardId || !boards.some((b) => b.id === activeBoardId)) {
    activeBoardId = boards.find((b) => !b.done)?.id || boards[0]?.id || '';
  }

  const activeBoard = boards.find((b) => b.id === activeBoardId) || null;
  const records = ctx.snapshot.records || [];
  const ideas = activeBoard
    ? records.filter((r) => r.kind === 'idea' && r.boardId === activeBoard.id)
    : records.filter((r) => r.kind === 'idea');
  const strokes = activeBoard
    ? records.filter((r) => r.kind === 'stroke' && r.boardId === activeBoard.id)
    : [];
  const recaps = activeBoard
    ? records.filter((r) => r.kind === 'board_summary' && r.boardId === activeBoard.id)
    : [];
  const ideaVotes = (ctx.snapshot.ideaVotes || []).filter((v) => ideas.some((i) => i.id === v.ideaId));
  const comments = (ctx.snapshot.comments || []).filter((c) => ideas.some((i) => i.id === c.recordId));

  const boardWritable = ctx.writable && (!activeBoard || !activeBoard.done);

  ensureRoomConnection(ctx.spaceId, activeBoard?.id || 'default');

  // 1. Hero header
  const hero = mainCol.children[0] as HTMLElement | undefined;
  if (hero) {
    const h1 = hero.querySelector('h1');
    const titleSpan = hero.querySelector<HTMLElement>('h1 + span');
    if (h1) {
      const icon = h1.querySelector('svg');
      clearAndAppend(h1, icon, el('span', {}, activeBoard ? activeBoard.title : 'Live brainstorm'));
    }
    if (titleSpan) {
      const others = peers.filter((p) => p.uid !== ctx.user.uid).map((p) => p.name);
      titleSpan.dataset.presence = '1';
      titleSpan.textContent = activeBoard?.done
        ? 'Board closed · ready for Ship & Junctions'
        : others.length
          ? `Live · With you: ${others.join(', ')}`
          : `Live · ${ctx.members.length} in workspace`;
    }

    const row = hero.querySelector<HTMLElement>(':scope > div:nth-child(2)');
    if (row) {
      const searchInput = row.querySelector<HTMLInputElement>('input');
      const voteBtn =
        row.querySelector<HTMLButtonElement>('button[data-p-round-btn]') ||
        (() => {
          const b = [...row.querySelectorAll<HTMLButtonElement>('button')].filter(
            (x) => !x.dataset.pNewBoard && !x.dataset.pAddBtn
          )[0];
          if (b) b.dataset.pRoundBtn = '1';
          return b;
        })();
      const addBtn =
        row.querySelector<HTMLButtonElement>('button[data-p-add-btn]') ||
        (() => {
          const b = [...row.querySelectorAll<HTMLButtonElement>('button')].filter(
            (x) => !x.dataset.pNewBoard && !x.dataset.pRoundBtn
          )[0];
          if (b) b.dataset.pAddBtn = '1';
          return b;
        })();

      // Board selector pill next to search
      let boardSelect = row.querySelector<HTMLSelectElement>('select[name="board"]');
      if (!boardSelect) {
        boardSelect = el('select', {
          name: 'board',
          'aria-label': 'Brainstorm session',
          class: 'p-select',
          style: 'width:auto;min-width:170px;min-height:48px;border-radius:12px;',
        });
        row.prepend(boardSelect);
      }
      clearAndAppend(
        boardSelect,
        ...(boards.length
          ? boards.map((b) => {
              const o = el('option', { value: b.id }, b.done ? `${b.title} (closed)` : b.title);
              if (b.id === activeBoard?.id) o.selected = true;
              return o;
            })
          : [el('option', { value: '' }, 'No boards yet')])
      );
      boardSelect.onchange = () => {
        activeBoardId = boardSelect!.value;
        selectedNodeId = '';
        renderBrainstorm(ctx);
      };

      // New board quick button
      let newBoardBtn = row.querySelector<HTMLButtonElement>('[data-p-new-board]');
      if (!newBoardBtn && ctx.writable) {
        newBoardBtn = el(
          'button',
          {
            type: 'button',
            'data-p-new-board': '1',
            style: 'min-height:48px;padding:0 18px;border-radius:99px;border:2px solid #1B1B2F;background:#FFF8EC;font:600 14px Schibsted Grotesk,sans-serif;color:#1B1B2F;',
          },
          '+ New session'
        );
        boardSelect.after(newBoardBtn);
      }
      if (newBoardBtn) {
        newBoardBtn.hidden = !ctx.writable;
        newBoardBtn.onclick = () => {
          promptDialog({
            title: 'Start a brainstorm session',
            submitLabel: 'Start brainstorm',
            fields: [
              { name: 'title', label: 'Session title', placeholder: 'e.g. Sprint 13 ideas' },
              { name: 'theme', label: 'Theme / prompt', placeholder: 'e.g. Theme: faster onboarding' },
            ],
            onSubmit: async (vals, close) => {
              if (!vals.title.trim()) throw new Error('Enter a session title.');
              const id = await createBoard(ctx.spaceId, ctx.profile, vals.title.trim(), vals.theme.trim());
              activeBoardId = id;
              close();
              notify('Started live brainstorm', 'success');
              await ctx.reload();
            },
          });
        };
      }

      if (searchInput) {
        searchInput.value = searchFilter;
        searchInput.oninput = () => {
          searchFilter = searchInput.value.trim().toLowerCase();
          renderBrainstorm(ctx);
        };
      }
      if (voteBtn) {
        voteBtn.disabled = !activeBoard || !ctx.writable;
        voteBtn.textContent = roundState?.active ? 'Stop round' : 'Start timed round';
        voteBtn.onclick = () => {
          if (!ws || ws.readyState !== 1) {
            notify('Connecting live room… try again in a moment.', 'info');
            return;
          }
          if (roundState?.active) {
            ws.send(JSON.stringify({ type: 'round:stop' }));
          } else {
            ws.send(JSON.stringify({ type: 'round:start', title: 'Rapid ideation', durationSeconds: 252 }));
          }
        };
      }
      if (addBtn) {
        addBtn.disabled = !boardWritable;
        addBtn.onclick = () => openNewIdeaModal(ctx, activeBoard, ideas);
      }
    }
  }

  // 2. KPI Pills row
  const kpiWrap = mainCol.children[1] as HTMLElement | undefined;
  if (kpiWrap) {
    const pills = [...kpiWrap.querySelectorAll<HTMLElement>(':scope > div:first-child > span')];
    const counts = [
      String(ideas.length),
      String(boards.length || (ideas.length ? 1 : 0)),
      String(ideaVotes.length),
      String(comments.length),
    ];
    pills.forEach((pill, i) => {
      const span = pill.querySelector<HTMLElement>(':scope > span:last-child');
      if (span && counts[i] !== undefined) span.textContent = counts[i];
    });
  }

  // 3. Dominant Dotted Board
  const boardContainer = mainCol.children[2] as HTMLElement | undefined;
  if (boardContainer) {
    boardContainer.dataset.pBoard = '1';
    const bgDecor = [...boardContainer.children].slice(0, 2);

    // Ensure viewport + world
    let viewport = boardContainer.querySelector<HTMLElement>('.p-board-viewport');
    let world = boardContainer.querySelector<HTMLElement>('.p-board-world');
    if (!viewport || !world) {
      boardContainer.replaceChildren(...bgDecor);
      viewport = el('div', { class: 'p-board-viewport', role: 'region', 'aria-label': 'Mind map' });
      world = el('div', { class: 'p-board-world', 'data-tool': activeTool });
      viewport.append(world);
      boardContainer.append(viewport);
    }
    world.dataset.tool = activeTool;

    // Fit world cleanly into board viewport
    const applyScale = () => {
      const rect = viewport!.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const baseScale = Math.min(rect.width / LOGICAL_W, rect.height / LOGICAL_H);
      const eff = baseScale * boardZoom;
      const dx = Math.max(0, (rect.width - LOGICAL_W * eff) / 2) + panOffset.x;
      const dy = Math.max(0, (rect.height - LOGICAL_H * eff) / 2) + panOffset.y;
      world!.style.transform = `translate(${dx}px, ${dy}px) scale(${eff})`;
    };
    requestAnimationFrame(applyScale);
    if (!(viewport as any)._ro) {
      const ro = new ResizeObserver(applyScale);
      ro.observe(viewport);
      (viewport as any)._ro = ro;
    }

    // Build / refresh world layers
    const svgLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgLayer.setAttribute('class', 'p-board-svg');
    svgLayer.setAttribute('viewBox', `0 0 ${LOGICAL_W} ${LOGICAL_H}`);

    const inkCanvas = el('canvas', { class: 'p-board-ink', width: String(LOGICAL_W), height: String(LOGICAL_H) });
    const nodesLayer = el('div', { style: 'position:absolute;inset:0;z-index:5;' });
    const cursorsLayer = el('div', { class: 'p-board-cursors' });

    // Draw saved strokes
    const ctx2d = inkCanvas.getContext('2d')!;
    ctx2d.lineWidth = 3.5;
    ctx2d.strokeStyle = '#6B4DF0';
    ctx2d.lineCap = 'round';
    ctx2d.lineJoin = 'round';
    const drawPts = (pts: T.Point2D[]) => {
      if (pts.length < 2) return;
      ctx2d.beginPath();
      ctx2d.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx2d.lineTo(pts[i].x, pts[i].y);
      ctx2d.stroke();
    };
    for (const s of strokes) drawPts(s.points || []);

    // Draw connectors
    const ideaMap = new Map(ideas.map((n) => [n.id, { ...n }]));
    const renderSvgEdges = () => {
      svgLayer.replaceChildren();
      for (const n of ideaMap.values()) {
        if (!n.referenceId || !ideaMap.has(n.referenceId)) continue;
        const from = ideaMap.get(n.referenceId)!;
        const x1 = from.x + 100;
        const y1 = from.y + 70;
        const x2 = n.x + 100;
        const y2 = n.y + 70;
        const mx = (x1 + x2) / 2;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', '#1B1B2F');
        path.setAttribute('stroke-width', '2.5');
        path.setAttribute('stroke-dasharray', '6 6');
        path.setAttribute('stroke-linecap', 'round');
        svgLayer.append(path);
      }
    };
    renderSvgEdges();

    // Coordinate mapper accurate at any zoom/scale
    const toWorldPt = (clientX: number, clientY: number): T.Point2D => {
      const r = world!.getBoundingClientRect();
      return {
        x: Math.round(Math.max(0, Math.min(LOGICAL_W, ((clientX - r.left) * LOGICAL_W) / (r.width || 1)))),
        y: Math.round(Math.max(0, Math.min(LOGICAL_H, ((clientY - r.top) * LOGICAL_H) / (r.height || 1)))),
      };
    };

    // Empty state if brand new workspace with 0 ideas
    if (!ideas.length) {
      nodesLayer.append(
        el(
          'div',
          { style: 'position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);width:min(420px,85%);' },
          emptyState(
            activeBoard ? `${activeBoard.title} is ready` : 'Start your first Live Brainstorm',
            'Drop sticky notes, sketch freehand ideas, connect themes, and invite teammates to vote with dots.',
            boardWritable ? '+ Add first sticky idea' : undefined,
            () => openNewIdeaModal(ctx, activeBoard, ideas)
          )
        )
      );
    }

    // Render sticky/text nodes
    let dragging: { el: HTMLElement; item: T.WorkspaceRecord; startPt: T.Point2D; moved: boolean } | null = null;
    ideas.forEach((item, idx) => {
      const matches = !searchFilter || item.title.toLowerCase().includes(searchFilter) || item.text.toLowerCase().includes(searchFilter);
      const isText = item.nodeType === 'text';
      const voteCount = ideaVotes.filter((v) => v.ideaId === item.id).length;
      const rot = idx % 3 === 0 ? -1.5 : idx % 3 === 1 ? 1.3 : -0.6;
      const bg = isText ? '#FFFFFF' : item.color || STICKY_PALETTE[idx % STICKY_PALETTE.length];
      const darkBg = bg.toUpperCase() === '#6B4DF0';

      let imageUrl = '';
      if (item.nodeType === 'image') {
        try { const url = new URL(item.text); if (['http:', 'https:'].includes(url.protocol)) imageUrl = url.href; } catch {}
      }
      const card = el(
        'div',
        {
          'data-note': '',
          'data-node-id': item.id,
          'data-selected': String(selectedNodeId === item.id || connectSourceId === item.id),
          class: 'p-board-note-live',
          style: `left:${item.x}px;top:${item.y}px;width:200px;min-height:150px;padding:24px 20px 20px;background:${bg};color:${
            darkBg ? '#fff' : '#1B1B2F'
          };--r:${rot}deg;transform:rotate(var(--r));border-radius:4px 4px 20px 4px;${
            isText ? 'border:2px solid #1B1B2F;' : ''
          }box-shadow:0 12px 16px -8px rgba(27,27,47,.35);opacity:${matches ? '1' : '0.32'};`,
        },
        !isText ? createTape() : null,
        el('div', { style: `font:700 ${isText ? '20px/1.25 Space Grotesk,sans-serif' : '28px/1.05 Caveat,cursive'};overflow-wrap:anywhere;` }, item.title),
        imageUrl ? el('img', { src: imageUrl, alt: item.title, loading: 'lazy', style: 'width:100%;max-height:100px;object-fit:cover;border-radius:6px;margin-top:6px;' }) : null,
        item.text && isText
          ? el('div', { style: 'font-size:13px;line-height:1.4;margin-top:6px;opacity:.85;' }, item.text.slice(0, 80))
          : null,
        voteCount > 0
          ? el(
              'span',
              {
                style: `position:absolute;left:12px;bottom:8px;font-size:12px;font-weight:700;padding:2px 8px;border-radius:99px;background:${
                  darkBg ? '#fff' : '#1B1B2F'
                };color:${darkBg ? '#6B4DF0' : bg};`,
              },
              `+${voteCount}`
            )
          : null,
        el(
          'span',
          { style: 'position:absolute;right:14px;bottom:10px;font-size:13px;font-weight:700;' },
          item.authorName === 'Anonymous' ? '?' : item.authorName.slice(0, 1).toUpperCase()
        )
      );

      card.addEventListener('pointerdown', (e) => {
        if (!boardWritable || activeTool === 'draw' || e.button !== 0) return;
        e.stopPropagation();
        const pt = toWorldPt(e.clientX, e.clientY);
        card.setPointerCapture(e.pointerId);
        dragging = { el: card, item, startPt: pt, moved: false };
      });

      card.addEventListener('pointermove', (e) => {
        const pt = toWorldPt(e.clientX, e.clientY);
        sendCursor(pt);
        if (!dragging || dragging.item.id !== item.id) return;
        const dx = pt.x - dragging.startPt.x;
        const dy = pt.y - dragging.startPt.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) dragging.moved = true;
        const nx = Math.max(0, Math.min(LOGICAL_W - 210, Math.round(item.x + dx)));
        const ny = Math.max(0, Math.min(LOGICAL_H - 150, Math.round(item.y + dy)));
        card.style.left = `${nx}px`;
        card.style.top = `${ny}px`;
        const refNode = ideaMap.get(item.id);
        if (refNode) {
          refNode.x = nx;
          refNode.y = ny;
          renderSvgEdges();
        }
      });

      card.addEventListener('pointerup', async () => {
        if (!dragging || dragging.item.id !== item.id) return;
        const didMove = dragging.moved;
        const finalNode = ideaMap.get(item.id);
        dragging = null;
        if (didMove && finalNode) {
          await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
            id: item.id,
            kind: 'idea',
            title: item.title,
            x: finalNode.x,
            y: finalNode.y,
          });
        } else if (activeTool === 'connect') {
          if (!connectSourceId) {
            connectSourceId = item.id;
            notify(`Select a second idea to connect from "${item.title}"`, 'info', 2500);
            renderBrainstorm(ctx);
          } else if (connectSourceId !== item.id) {
            const srcId = connectSourceId;
            connectSourceId = '';
            try {
              await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
                id: item.id,
                kind: 'idea',
                title: item.title,
                referenceId: srcId,
              });
              notify('Ideas connected', 'success');
              await ctx.reload();
            } catch (err) {
              notify(err instanceof Error ? err.message : 'Cannot link ideas.', 'error');
            }
          } else {
            connectSourceId = '';
            renderBrainstorm(ctx);
          }
        } else {
          selectedNodeId = item.id;
          openInspectIdeaModal(ctx, item, ideas, comments, ideaVotes);
        }
      });

      nodesLayer.append(card);
    });

    // Drawing & click-to-place handlers
    let drawingPts: T.Point2D[] | null = null;
    const sendCursor = (pt: T.Point2D | null) => {
      if (!ws || ws.readyState !== 1) return;
      const now = Date.now();
      if (pt && now - lastCursorSent < 45) return;
      lastCursorSent = now;
      ws.send(JSON.stringify({ type: 'cursor:moved', x: pt?.x ?? null, y: pt?.y ?? null }));
    };

    world.onpointerdown = (e) => {
      if (!boardWritable || e.button !== 0) return;
      const pt = toWorldPt(e.clientX, e.clientY);
      if (activeTool === 'draw') {
        inkCanvas.setPointerCapture?.(e.pointerId);
        drawingPts = [pt];
      } else if ((activeTool === 'sticky' || activeTool === 'text') && (e.target === world || e.target === nodesLayer || e.target === svgLayer)) {
        openNewIdeaModal(ctx, activeBoard, ideas, pt.x, pt.y, activeTool === 'text' ? 'text' : 'sticky');
      }
    };
    world.onpointermove = (e) => {
      const pt = toWorldPt(e.clientX, e.clientY);
      sendCursor(pt);
      if (drawingPts && drawingPts.length < 240) {
        drawPts([drawingPts[drawingPts.length - 1], pt]);
        drawingPts.push(pt);
      }
    };
    world.onpointerleave = () => sendCursor(null);
    world.onpointerup = async () => {
      if (drawingPts) {
        const pts = drawingPts;
        drawingPts = null;
        if (pts.length >= 2 && activeBoard) {
          await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
            kind: 'stroke',
            title: 'Sketch',
            boardId: activeBoard.id,
            points: pts,
          });
          await ctx.reload();
        }
      }
    };

    clearAndAppend(world, svgLayer, inkCanvas, nodesLayer, cursorsLayer);
    updateCursorsLayer(ctx.user.uid);

    // Overlay HUD inside boardContainer (matching original Brainstorm layout):
    // 1. Left Tool Palette
    const leftPalette = el(
      'div',
      {
        'data-p-left-tools': '1',
        style: 'position:absolute;left:16px;top:16px;padding:6px;display:flex;flex-direction:column;gap:4px;background:#fff;border:2px solid #1B1B2F;border-radius:16px;z-index:20;',
      },
      ...(
        [
          ['select', 'Select', 'M5 3l12 6-5 2-2 5z'],
          ['sticky', 'Sticky', 'M4 4h12v8l-4 4H4z'],
          ['text', 'Text', 'M4 5h12M10 5v11'],
          ['draw', 'Draw', 'M3 16c3-8 6 2 9-5s3 0 5-4'],
          ['connect', 'Connect', 'M5 5h4v4H5zM11 11h4v4h-4zM9 7h3v4'],
        ] as [BoardTool, string, string][]
      ).map(([tool, label, d]) => {
        const b = el(
          'button',
          {
            type: 'button',
            class: activeTool === tool ? 'p-tool-active' : '',
            style: `width:56px;min-height:54px;border:0;border-radius:12px;background:${
              activeTool === tool ? '#FFD23F' : 'transparent'
            };display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font:600 12px Schibsted Grotesk,sans-serif;color:#1B1B2F;`,
          },
          (() => {
            const ns = 'http://www.w3.org/2000/svg';
            const s = document.createElementNS(ns, 'svg');
            s.setAttribute('width', '18');
            s.setAttribute('height', '18');
            s.setAttribute('viewBox', '0 0 20 20');
            s.setAttribute('fill', 'none');
            s.setAttribute('stroke', '#1B1B2F');
            s.setAttribute('stroke-width', '2');
            s.setAttribute('stroke-linejoin', 'round');
            s.setAttribute('stroke-linecap', 'round');
            const p = document.createElementNS(ns, 'path');
            p.setAttribute('d', d);
            s.append(p);
            return s;
          })(),
          label
        );
        b.onclick = () => {
          activeTool = tool;
          connectSourceId = '';
          renderBrainstorm(ctx);
        };
        return b;
      })
    );

    // 2. Top Theme Pill
    const themePill = el(
      'button',
      {
        type: 'button',
        style: 'position:absolute;left:50%;top:16px;transform:translateX(-50%);min-height:40px;padding:0 18px;border-radius:99px;border:2px solid #1B1B2F;background:#FFF1D6;font:600 14px Schibsted Grotesk,sans-serif;color:#1B1B2F;z-index:20;max-width:55%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
      },
      activeBoard?.text || 'Theme: open brainstorm'
    );
    themePill.onclick = () => {
      if (!activeBoard || !ctx.writable) return;
      promptDialog({
        title: 'Session theme & status',
        submitLabel: 'Update theme',
        fields: [
          { name: 'theme', label: 'Session theme', value: activeBoard.text || 'Theme: a daily rhythm' },
        ],
        onSubmit: async (vals, close) => {
          await createBoard(ctx.spaceId, ctx.profile, activeBoard.title, vals.theme.trim());
          close();
          notify('Created themed board snapshot', 'info');
          await ctx.reload();
        },
        extraButton: {
          label: activeBoard.done ? 'Reopen brainstorm' : 'End brainstorm',
          className: activeBoard.done ? 'p-btn-teal' : 'p-btn-danger',
          onClick: async (close) => {
            await toggleBoardDone(ctx.spaceId, activeBoard.id, !activeBoard.done);
            close();
            notify(activeBoard.done ? 'Brainstorm reopened' : 'Brainstorm closed', 'success');
            await ctx.reload();
          },
        },
      });
    };

    // 3. Zoom bar
    const zoomOutBtn = el('button', { type: 'button', 'aria-label': 'Zoom out' }, '–');
    const zoomPct = el('span', { style: 'min-width:44px;text-align:center;font-weight:700;font-size:13px;' }, `${Math.round(boardZoom * 100)}%`);
    const zoomInBtn = el('button', { type: 'button', 'aria-label': 'Zoom in' }, '+');
    const zoomFitBtn = el('button', { type: 'button' }, 'Fit');
    zoomOutBtn.onclick = () => { boardZoom = Math.max(0.7, +(boardZoom - 0.15).toFixed(2)); renderBrainstorm(ctx); };
    zoomInBtn.onclick = () => { boardZoom = Math.min(1.6, +(boardZoom + 0.15).toFixed(2)); renderBrainstorm(ctx); };
    zoomFitBtn.onclick = () => { boardZoom = 1; panOffset = { x: 0, y: 0 }; renderBrainstorm(ctx); };
    const zoomBar = el('div', { class: 'p-board-zoom-bar' }, zoomOutBtn, zoomPct, zoomInBtn, zoomFitBtn);

    // 4. Vote · dots left pink card (bottom-left)
    const userVotedIds = new Set(ideaVotes.filter((v) => v.voterId === ctx.user.uid).map((v) => v.ideaId));
    const dotsLeft = Math.max(0, 3 - userVotedIds.size);
    const topIdeasForVote = [...ideas]
      .sort((a, b) => ideaVotes.filter((v) => v.ideaId === b.id).length - ideaVotes.filter((v) => v.ideaId === a.id).length)
      .slice(0, 3);
    const voteWidget = el(
      'div',
      {
        style: 'position:absolute;left:96px;bottom:84px;width:268px;max-width:calc(100% - 120px);padding:16px 18px;background:#FFD6E2;border:2px solid #1B1B2F;border-radius:16px;display:flex;flex-direction:column;gap:8px;z-index:18;',
      },
      el('div', { style: 'font:700 17px Bricolage Grotesque,sans-serif;' }, `Vote · ${dotsLeft} dot${dotsLeft === 1 ? '' : 's'} left`),
      ...(topIdeasForVote.length
        ? topIdeasForVote.map((idea) => {
            const count = ideaVotes.filter((v) => v.ideaId === idea.id).length;
            const voted = userVotedIds.has(idea.id);
            const rowBtn = el(
              'button',
              {
                type: 'button',
                style: `display:flex;justify-content:space-between;align-items:center;min-height:38px;padding:0 14px;background:${
                  voted ? '#FFD23F' : '#fff'
                };border:1.5px solid #1B1B2F;border-radius:10px;font-size:14px;color:#1B1B2F;text-align:left;gap:8px;`,
              },
              el('span', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;' }, idea.title),
              el('b', {}, String(count))
            );
            rowBtn.disabled = !boardWritable;
            rowBtn.onclick = async () => {
              if (!voted && dotsLeft <= 0) {
                notify('All 3 vote dots used — click a highlighted idea to move your dot.', 'info');
                return;
              }
              await toggleIdeaVote(ctx.spaceId, idea.id, ctx.profile, voted);
              await ctx.reload();
            };
            return rowBtn;
          })
        : [el('div', { style: 'font-size:13px;color:#4A4A63;' }, 'Add ideas to start dot voting.')])
    );

    // 5. Voice / round recap card (bottom-right)
    const latestRecap = recaps[0];
    const recapCard = el(
      'div',
      {
        style: 'position:absolute;right:20px;bottom:84px;width:300px;padding:12px 14px;display:flex;align-items:center;gap:12px;background:#fff;border:2px solid #1B1B2F;border-radius:16px;z-index:18;',
      },
      (() => {
        const playBtn = el(
          'button',
          {
            type: 'button',
            'aria-label': 'Add or read recap',
            style: 'width:46px;height:46px;flex:none;border:2px solid #1B1B2F;border-radius:12px;background:#6B4DF0;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;',
          },
          '▶'
        );
        playBtn.onclick = () => {
          promptDialog({
            title: latestRecap ? latestRecap.title : 'Record round recap',
            submitLabel: 'Save recap',
            fields: [
              { name: 'title', label: 'Recap label', value: latestRecap?.title || 'Round recap' },
              { name: 'text', label: 'Summary notes', type: 'textarea', value: latestRecap?.text || '' },
            ],
            onSubmit: async (vals, close) => {
              if (!activeBoard) throw new Error('Start a board first.');
              await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
                id: latestRecap?.id,
                kind: 'board_summary',
                title: vals.title.trim() || 'Round recap',
                text: vals.text.trim(),
                boardId: activeBoard.id,
              });
              close();
              notify('Saved round recap', 'success');
              await ctx.reload();
            },
          });
        };
        return playBtn;
      })(),
      el(
        'div',
        { style: 'min-width:0;' },
        el('div', { style: 'font-weight:700;font-size:14px;' }, latestRecap?.title || 'Round recap'),
        el('div', { style: 'font-size:12.5px;color:#4A4A63;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;' }, latestRecap?.text?.slice(0, 44) || 'Click ▶ to capture a quick round summary')
      )
    );

    // 6. Floating Bottom Toolbar
    const clockSpan = el('span', { 'data-round-clock': '1', style: 'padding:0 10px;font-weight:700;font-size:14px;' }, roundState?.active ? `${roundState.title} · ${formatRemaining(roundState.endsAt - Date.now())}` : 'Round ready · 05:00');
    clearInterval(roundClockInterval);
    if (roundState?.active) {
      roundClockInterval = setInterval(() => {
        const elClock = document.querySelector<HTMLElement>('[data-round-clock]');
        if (!elClock || !roundState?.active) return;
        const left = roundState.endsAt - Date.now();
        elClock.textContent = left > 0 ? `${roundState.title} · ${formatRemaining(left)}` : `${roundState.title} · 00:00`;
      }, 500);
    }

    const barSelect = el('button', { type: 'button', style: `min-height:40px;padding:0 14px;border:0;border-radius:10px;background:${activeTool === 'select' ? '#FFD23F' : 'transparent'};font:600 14px Schibsted Grotesk,sans-serif;color:#1B1B2F;` }, 'Select');
    const barSticky = el('button', { type: 'button', style: `min-height:40px;padding:0 14px;border:0;border-radius:10px;background:${activeTool === 'sticky' ? '#FFD23F' : 'transparent'};font:600 14px Schibsted Grotesk,sans-serif;color:#1B1B2F;` }, 'Sticky');
    const barDraw = el('button', { type: 'button', style: `min-height:40px;padding:0 14px;border:0;border-radius:10px;background:${activeTool === 'draw' ? '#FFD23F' : 'transparent'};font:600 14px Schibsted Grotesk,sans-serif;color:#1B1B2F;` }, 'Draw');
    const barEnd = el(
      'button',
      { type: 'button', style: 'min-height:40px;padding:0 16px;border:0;border-radius:10px;background:#C81E4A;color:#fff;font:600 14px Schibsted Grotesk,sans-serif;' },
      activeBoard?.done ? 'Reopen' : roundState?.active ? 'End round' : 'End brainstorm'
    );
    barSelect.onclick = () => { activeTool = 'select'; renderBrainstorm(ctx); };
    barSticky.onclick = () => { activeTool = 'sticky'; renderBrainstorm(ctx); };
    barDraw.onclick = () => { activeTool = 'draw'; renderBrainstorm(ctx); };
    barEnd.disabled = !activeBoard || !ctx.writable;
    barEnd.onclick = async () => {
      if (!activeBoard) return;
      if (roundState?.active && ws?.readyState === 1) {
        ws.send(JSON.stringify({ type: 'round:stop' }));
        notify('Round ended', 'info');
      } else {
        await toggleBoardDone(ctx.spaceId, activeBoard.id, !activeBoard.done);
        notify(activeBoard.done ? 'Brainstorm reopened' : 'Brainstorm closed', 'success');
        await ctx.reload();
      }
    };

    const bottomBar = el(
      'div',
      {
        class: 'p-bottom-bar',
        style: 'position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:flex;align-items:center;gap:6px;padding:6px;background:#fff;border:2px solid #1B1B2F;border-radius:16px;z-index:20;',
      },
      barSelect,
      barSticky,
      barDraw,
      el('span', { style: 'width:2px;height:24px;background:#E5D9C3;' }),
      clockSpan,
      barEnd
    );

    // Replace HUD overlays cleanly
    for (const old of boardContainer.querySelectorAll('[data-p-left-tools], .p-board-zoom-bar, .p-bottom-bar, [data-p-hud]')) {
      old.remove();
    }
    voteWidget.dataset.pHud = '1';
    recapCard.dataset.pHud = '1';
    themePill.dataset.pHud = '1';
    boardContainer.append(leftPalette, themePill, zoomBar, voteWidget, recapCard, bottomBar);
  }

  // 4. Right Sidebar: Ready for work
  const pickedIdeas = [...ideas]
    .sort((a, b) => ideaVotes.filter((v) => v.ideaId === b.id).length - ideaVotes.filter((v) => v.ideaId === a.id).length)
    .slice(0, 3);
  const existingProjects = records.filter((r) => r.kind === 'project');

  const closeAsideBtn = aside.querySelector<HTMLButtonElement>('button[aria-label="Close panel"]');
  if (closeAsideBtn) {
    closeAsideBtn.onclick = () => {
      location.href = '/confetti.html';
    };
    closeAsideBtn.title = 'Open celebratory snapshot view';
  }

  // Rebuild ready-for-work notes inside aside preserving header + party button + AI facilitator
  const headEl = aside.children[0];
  const introEl = aside.children[1];
  const partyLabel = aside.querySelector<HTMLLabelElement>('label.party');
  const aiBubble = aside.lastElementChild as HTMLElement | undefined;

  if (headEl && introEl && partyLabel && aiBubble) {
    const pickedCards = pickedIdeas.length
      ? pickedIdeas.map((idea, idx) => {
          const linkedProj = existingProjects.find((p) => p.referenceId === idea.id);
          const bg = ['#FFE680', '#A6EDE6', '#CBC1FF'][idx % 3];
          const rot = [-1.2, 1.4, -0.8][idx % 3];
          const note = el(
            'div',
            {
              'data-note': '',
              class: 'p-clickable',
              style: `--r:${rot}deg;transform:rotate(var(--r));position:relative;box-sizing:border-box;padding:28px 22px 20px;background:${bg};border-radius:4px 4px 20px 4px;box-shadow:0 14px 18px -10px rgba(27,27,47,.4),0 1px 0 rgba(27,27,47,.1);`,
            },
            createTape(),
            el('div', { style: 'font:700 30px/1 Caveat,cursive;' }, idea.title),
            el('div', { style: 'font-size:14px;line-height:1.5;margin:6px 0 12px;' }, idea.text || `Suggested by ${idea.authorName}`),
            el(
              'span',
              { style: 'font-size:13px;font-weight:600;padding:4px 12px;border-radius:99px;background:#fff;border:1.5px solid #1B1B2F;white-space:nowrap;' },
              linkedProj ? `In Ship: ${linkedProj.title}` : `${ideaVotes.filter((v) => v.ideaId === idea.id).length} votes · Yet to start`
            )
          );
          note.onclick = () => openInspectIdeaModal(ctx, idea, ideas, comments, ideaVotes);
          return note;
        })
      : [
          emptyState(
            'No ideas picked yet',
            'Vote on ideas on the board and convert the top picks straight into a Ship project.',
            boardWritable ? 'Add first idea' : undefined,
            () => openNewIdeaModal(ctx, activeBoard, ideas)
          ),
        ];

    const todoSpan = partyLabel.querySelector<HTMLElement>('.todo');
    if (todoSpan) todoSpan.textContent = pickedIdeas.length ? `Create project from ${pickedIdeas.length} idea${pickedIdeas.length === 1 ? '' : 's'}` : 'Open Ship delivery board';
    const partyInput = partyLabel.querySelector<HTMLInputElement>('input');
    if (partyInput) {
      partyInput.checked = false;
      partyInput.onchange = async () => {
        if (!pickedIdeas.length) {
          location.href = '/ship.html';
          return;
        }
        if (!ctx.writable) {
          partyInput.checked = false;
          notify('Viewers cannot create projects.', 'error');
          return;
        }
        try {
          const projId = await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
            kind: 'project',
            title: activeBoard ? `${activeBoard.title} plan` : 'Brainstorm launch',
            text: `Converted from ${pickedIdeas.length} selected ideas.`,
            referenceId: pickedIdeas[0].id,
            meta: { status: 'In progress', startWeek: 1, spanWeeks: 3, color: '#FFD23F' },
          });
          for (const idea of pickedIdeas) {
            await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
              kind: 'task',
              title: idea.title,
              text: idea.text || 'Created from Live Brainstorm.',
              referenceId: projId,
              assigneeId: idea.authorId !== 'Anonymous' ? idea.authorId : '',
              meta: { priority: 'Medium', status: 'To do' },
            });
          }
          notify('Project & tasks created in Ship!', 'success');
          setTimeout(() => {
            location.href = '/ship.html';
          }, 900);
        } catch (err) {
          partyInput.checked = false;
          notify(err instanceof Error ? err.message : 'Unable to convert ideas.', 'error');
        }
      };
    }

    // AI facilitator bubble
    const aiText1 = aiBubble.querySelector<HTMLParagraphElement>('p:first-of-type');
    const aiText2 = aiBubble.querySelector<HTMLParagraphElement>('p:nth-of-type(2)');
    if (aiText1) {
      aiText1.textContent =
        ideas.length >= 2
          ? `${ideas.length} ideas on the board (${ideaVotes.length} votes). Top idea: "${pickedIdeas[0]?.title}".`
          : 'Add two or more ideas to spot shared themes and prepare your decision.';
    }
    if (aiText2) {
      aiText2.textContent = 'Ready to test assumptions in Junctions?';
    }
    let aiClusterBtn = aiBubble.querySelector<HTMLButtonElement>('[data-p-ai-cluster]');
    if (!aiClusterBtn) {
      aiClusterBtn = el(
        'button',
        {
          type: 'button',
          'data-p-ai-cluster': '1',
          class: 'p-btn p-btn-primary p-btn-sm',
          style: 'margin-top:12px;width:100%;',
        },
        'Cluster & connect (AI)'
      );
      aiBubble.append(aiClusterBtn);
    }
    aiClusterBtn.onclick = async () => {
      try {
        const res = await fetch('/api/assist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ spaceId: ctx.spaceId }) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'AI is not configured.');
        notify(data.summary || 'Ideas clustered', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'AI is not configured in local mode.', 'info', 4500);
      }
    };

    clearAndAppend(aside, headEl, introEl, ...pickedCards, partyLabel, aiBubble);
  }

  onRoomUpdate = () => renderBrainstorm(ctx);
}

function openNewIdeaModal(
  ctx: AppContext,
  board: T.BrainstormBoard | null,
  ideas: T.WorkspaceRecord[],
  x = 120 + (ideas.length % 3) * 280,
  y = 120 + Math.floor(ideas.length / 3) * 220,
  nodeType: T.BrainstormNodeType = 'sticky'
) {
  promptDialog({
    title: nodeType === 'text' ? 'Add text note' : 'Add sticky idea',
    submitLabel: 'Add idea',
    fields: [
      { name: 'title', label: 'Idea title', placeholder: 'Short, punchy thought…' },
      { name: 'text', label: 'Details (optional)', type: 'textarea', placeholder: 'Why does this matter?' },
      { name: 'nodeType', label: 'Card type', type: 'select', value: nodeType, options: [['sticky', 'Sticky note'], ['text', 'Text block'], ['image', 'Image card (URL in details)']] },
      {
        name: 'color',
        label: 'Sticky color',
        type: 'select',
        value: STICKY_PALETTE[ideas.length % STICKY_PALETTE.length],
        options: [
          ['#FFE680', 'Warm yellow'],
          ['#FFB3CB', 'Soft pink'],
          ['#A6EDE6', 'Fresh teal'],
          ['#CBC1FF', 'Violet'],
          ['#FF9F45', 'Orange'],
        ],
      },
      {
        name: 'referenceId',
        label: 'Connect to idea',
        type: 'select',
        options: [['', 'Standalone'], ...ideas.map((i): [string, string] => [i.id, i.title])],
      },
    ],
    onSubmit: async (vals, close) => {
      if (!vals.title.trim()) throw new Error('Enter an idea title.');
      let bId = board?.id || '';
      if (!bId) {
        bId = await createBoard(ctx.spaceId, ctx.profile, 'Product brainstorm', 'Theme: a daily rhythm');
        activeBoardId = bId;
      }
      await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
        kind: 'idea',
        title: vals.title.trim(),
        text: vals.text.trim(),
        boardId: bId,
        referenceId: vals.referenceId || '',
        nodeType: vals.nodeType as T.BrainstormNodeType,
        color: vals.color,
        x,
        y,
      });
      close();
      notify('Idea added to board', 'success');
      await ctx.reload();
    },
  });
}

function openInspectIdeaModal(
  ctx: AppContext,
  item: T.WorkspaceRecord,
  allIdeas: T.WorkspaceRecord[],
  comments: T.RecordComment[],
  votes: T.IdeaVote[]
) {
  const itemComments = comments.filter((c) => c.recordId === item.id);
  const itemVotes = votes.filter((v) => v.ideaId === item.id);
  const hasVoted = itemVotes.some((v) => v.voterId === ctx.user.uid);

  openDialog(item.title, (close, body) => {
    const titleInp = el('input', { class: 'p-input', value: item.title });
    titleInp.value = item.title;
    const textInp = el('textarea', { class: 'p-textarea' });
    textInp.value = item.text;
    const linkSel = el('select', { class: 'p-select' }, el('option', { value: '' }, 'No connection'));
    for (const other of allIdeas.filter((o) => o.id !== item.id)) {
      const o = el('option', { value: other.id }, other.title);
      if (other.id === item.referenceId) o.selected = true;
      linkSel.append(o);
    }

    const voteBtn = el(
      'button',
      { type: 'button', class: `p-btn ${hasVoted ? 'p-btn-teal' : 'p-btn-primary'} p-btn-sm` },
      `${hasVoted ? '✓ Voted' : '+ Vote'} (${itemVotes.length})`
    );
    voteBtn.disabled = !ctx.writable;
    voteBtn.onclick = async () => {
      await toggleIdeaVote(ctx.spaceId, item.id, ctx.profile, hasVoted);
      close();
      await ctx.reload();
    };

    const promoteBtn = el('button', { type: 'button', class: 'p-btn p-btn-violet p-btn-sm' }, 'Send to Junctions');
    promoteBtn.disabled = !ctx.writable;
    promoteBtn.onclick = async () => {
      await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
        kind: 'decision',
        title: item.title,
        text: item.text || `From Live Brainstorm by ${item.authorName}.`,
        referenceId: item.id,
      });
      close();
      notify('Promoted idea to Junctions', 'success');
      location.href = '/junctions.html';
    };

    const commentList = el('div', { style: 'display:flex;flex-direction:column;gap:6px;max-height:150px;overflow:auto;' });
    for (const c of itemComments) {
      commentList.append(
        el('div', { style: 'padding:8px 10px;border:1.5px solid #1B1B2F;border-radius:10px;background:#fff;font-size:13px;' },
          el('b', {}, `${c.authorName}: `),
          c.text
        )
      );
    }
    const commentInp = el('input', { class: 'p-input', placeholder: 'Add a comment…' });
    const commentBtn = el('button', { type: 'button', class: 'p-btn p-btn-sm' }, 'Comment');
    commentBtn.disabled = !ctx.writable;
    commentBtn.onclick = async () => {
      if (!commentInp.value.trim()) return;
      await addRecordComment(ctx.spaceId, item.id, ctx.profile, commentInp.value.trim());
      close();
      await ctx.reload();
    };

    const saveBtn = el('button', { type: 'button', class: 'p-btn p-btn-primary' }, 'Save changes');
    saveBtn.disabled = !ctx.writable;
    saveBtn.onclick = async () => {
      if (!titleInp.value.trim()) return;
      await saveWorkspaceRecord(ctx.spaceId, ctx.profile, {
        id: item.id,
        kind: 'idea',
        title: titleInp.value.trim(),
        text: textInp.value.trim(),
        referenceId: linkSel.value,
      });
      close();
      notify('Idea updated', 'success');
      await ctx.reload();
    };

    const delBtn = el('button', { type: 'button', class: 'p-btn p-btn-danger' }, 'Delete');
    delBtn.disabled = !ctx.writable;
    delBtn.onclick = async () => {
      await deleteWorkspaceRecord(ctx.spaceId, item.id);
      close();
      notify('Idea deleted', 'info');
      await ctx.reload();
    };

    body.append(
      el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;' },
        el('span', { style: 'font-size:13px;color:#4A4A63;' }, `By ${item.authorName}`),
        el('div', { style: 'display:flex;gap:8px;' }, voteBtn, promoteBtn)
      ),
      el('div', { class: 'p-field' }, el('label', {}, 'Idea'), titleInp),
      el('div', { class: 'p-field' }, el('label', {}, 'Notes'), textInp),
      el('div', { class: 'p-field' }, el('label', {}, 'Connected to'), linkSel),
      el('div', { style: 'border-top:2px dashed #E5D9C3;padding-top:10px;display:flex;flex-direction:column;gap:8px;' },
        el('b', { style: 'font-size:13px;' }, `Comments (${itemComments.length})`),
        commentList,
        el('div', { style: 'display:flex;gap:8px;' }, commentInp, commentBtn)
      ),
      el('div', { class: 'p-dialog-actions' }, delBtn, saveBtn)
    );
  });
}
