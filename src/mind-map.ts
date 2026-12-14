import type { PeerCursor, Point2D, WorkspaceRecord } from './types/progress';

const size = 1200;
const clamp = (n: number, max = 1000) => Math.round(Math.max(0, Math.min(max, n)));
const colors = ['#FFE680', '#FFB3CB', '#A6EDE6', '#CBC1FF', '#FFD0A1'];

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string
): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), { className });
}

function safeImageUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export interface MindMapOptions {
  nodes: WorkspaceRecord[];
  strokes: WorkspaceRecord[];
  writable: boolean;
  board: string;
  mode: 'select' | 'draw';
  zoom?: number;
  voteCounts?: Record<string, number>;
  commentCounts?: Record<string, number>;
  style?: HTMLElement;
  onEdit: (item: WorkspaceRecord) => void;
  onMove: (item: WorkspaceRecord, x: number, y: number) => Promise<void>;
  onDraw: (points: Point2D[]) => Promise<void>;
  onPointer: (x: number | null, y: number | null) => void;
}

export function mindMap({
  nodes,
  strokes,
  writable,
  board,
  onEdit,
  onMove,
  onDraw,
  onPointer,
  mode,
  zoom = 1,
  voteCounts = {},
  commentCounts = {},
  style,
}: MindMapOptions): HTMLDivElement {
  const scroller = make('div', 'canvas-scroll');
  scroller.tabIndex = 0;
  scroller.setAttribute('aria-label', 'Mind map');

  const canvas = (style?.cloneNode(false) as HTMLDivElement | undefined) ?? make('div', '');
  canvas.classList.add('canvas');
  canvas.dataset.board = board;
  canvas.dataset.mode = mode;
  canvas.style.setProperty('--board-zoom', String(Math.max(0.6, Math.min(2, zoom))));
  scroller.append(canvas);

  const ink = make('canvas', 'board-ink');
  ink.width = ink.height = size;
  ink.setAttribute('aria-hidden', 'true');
  const context = ink.getContext('2d')!;
  context.lineWidth = 3;
  context.strokeStyle = '#48358d';
  context.lineCap = context.lineJoin = 'round';

  function draw(points: Point2D[]) {
    if (points.length < 2) return;
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (const pt of points.slice(1)) {
      context.lineTo(pt.x, pt.y);
    }
    context.stroke();
  }

  for (const stroke of strokes) {
    draw(stroke.points || []);
  }
  canvas.append(ink);

  const edges = make('div', 'board-edges');
  const cards = make('div', 'board-nodes');
  const cursors = make('div', 'board-cursors');
  cursors.setAttribute('aria-hidden', 'true');
  canvas.append(edges, cards, cursors);

  const byId = new Map(nodes.map((node) => [node.id, { ...node }]));
  const segments = nodes.flatMap((item) => {
    if (!item.referenceId || !byId.has(item.referenceId)) return [];
    const line = make('div', 'edge');
    line.dataset.from = item.referenceId;
    line.dataset.to = item.id;
    edges.append(line);
    return [line];
  });

  function moveEdges() {
    for (const line of segments) {
      const from = byId.get(line.dataset.from || '');
      const to = byId.get(line.dataset.to || '');
      if (!from || !to) continue;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      Object.assign(line.style, {
        left: `${from.x + 82}px`,
        top: `${from.y + 43}px`,
        width: `${Math.hypot(dx, dy)}px`,
        transform: `rotate(${Math.atan2(dy, dx)}rad)`,
      });
    }
  }

  let drag: { card: HTMLButtonElement; item: WorkspaceRecord; originX: number; originY: number } | undefined;
  let points: Point2D[] | undefined;

  const point = (event: PointerEvent): Point2D => {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: clamp(((event.clientX - bounds.left) * size) / bounds.width, size),
      y: clamp(((event.clientY - bounds.top) * size) / bounds.height, size),
    };
  };

  const setPosition = (card: HTMLButtonElement, item: { x: number; y: number }) => {
    Object.assign(card.style, { left: `${item.x}px`, top: `${item.y}px` });
  };

  for (const [index, item] of nodes.entries()) {
    const card = make('button', 'board-note');
    card.type = 'button';
    card.dataset.node = item.id;
    const nodeType = item.nodeType || 'sticky';
    card.dataset.nodeType = nodeType;
    const bg = nodeType === 'text' ? '#FFFFFF' : item.color || colors[index % colors.length];
    card.style.setProperty('--note-color', bg);

    const titleSpan = make('span', 'board-note-title');
    titleSpan.textContent = item.title;
    card.append(titleSpan);

    if (nodeType === 'image') {
      const imgUrl = safeImageUrl(item.text);
      if (imgUrl) {
        const img = document.createElement('img');
        img.src = imgUrl;
        img.alt = item.title;
        img.loading = 'lazy';
        img.className = 'board-note-img';
        card.append(img);
      }
    } else if (nodeType === 'text' && item.text) {
      const snippet = make('span', 'board-note-meta');
      snippet.textContent = item.text.slice(0, 72);
      card.append(snippet);
    }

    const vCount = voteCounts[item.id] || 0;
    const cCount = commentCounts[item.id] || 0;
    if (vCount > 0 || cCount > 0) {
      const meta = make('span', 'board-note-meta');
      const bits: string[] = [];
      if (vCount > 0) bits.push(`▲ ${vCount}`);
      if (cCount > 0) bits.push(`💬 ${cCount}`);
      meta.textContent = bits.join(' · ');
      card.append(meta);
    }

    setPosition(card, item);
    card.onclick = (event) => {
      if (event.detail === 0 && writable) onEdit(item);
    };
    card.onpointerdown = (event) => {
      if (!writable || mode !== 'select' || event.button !== 0) return;
      const pt = point(event);
      card.setPointerCapture(event.pointerId);
      drag = { card, item, originX: pt.x, originY: pt.y };
      canvas.dataset.interacting = 'true';
    };
    cards.append(card);
  }
  moveEdges();

  canvas.onpointerdown = (event) => {
    if (!writable || mode !== 'draw' || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    points = [point(event)];
    canvas.dataset.interacting = 'true';
  };

  canvas.onpointermove = (event) => {
    const pt = point(event);
    onPointer(pt.x, pt.y);
    if (drag) {
      const node = byId.get(drag.item.id);
      if (node) {
        node.x = clamp(drag.item.x + pt.x - drag.originX);
        node.y = clamp(drag.item.y + pt.y - drag.originY);
        setPosition(drag.card, node);
        moveEdges();
      }
    }
    if (points && points.length < 300) {
      draw([points[points.length - 1], pt]);
      points.push(pt);
    }
  };

  canvas.onpointerleave = () => onPointer(null, null);

  canvas.onpointerup = () => {
    delete canvas.dataset.interacting;
    if (drag) {
      const { item } = drag;
      const current = byId.get(item.id);
      drag = undefined;
      if (current && Math.abs(item.x - current.x) + Math.abs(item.y - current.y) > 2) {
        void onMove(item, current.x, current.y);
      } else {
        onEdit(item);
      }
    }
    if (points) {
      if (points.length > 1) void onDraw(points);
      points = undefined;
    }
  };

  canvas.onpointercancel = () => {
    delete canvas.dataset.interacting;
    if (drag) {
      byId.set(drag.item.id, { ...drag.item });
      setPosition(drag.card, drag.item);
      moveEdges();
    }
    drag = undefined;
    points = undefined;
    context.clearRect(0, 0, size, size);
    for (const stroke of strokes) draw(stroke.points || []);
  };

  return scroller;
}

export function showPeers(canvas: HTMLElement | null, peers: PeerCursor[]) {
  const layer = canvas?.querySelector('.board-cursors');
  if (!layer) return;
  layer.replaceChildren(
    ...peers
      .filter((peer) => peer.x !== null && peer.y !== null)
      .map((peer) => {
        const cursor = make('span', 'board-cursor');
        cursor.textContent = peer.name;
        Object.assign(cursor.style, { left: `${peer.x}px`, top: `${peer.y}px` });
        return cursor;
      })
  );
}
