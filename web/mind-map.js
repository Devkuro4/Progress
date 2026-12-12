const size = 1200;
const clamp = (n, max = 1000) => Math.round(Math.max(0, Math.min(max, n)));
const colors = ['var(--tint-notes)','var(--tint-delivery)','var(--tint-focus)','var(--tint-ideas)','var(--tint-decision)'];
const make = (tag, className) => Object.assign(document.createElement(tag), {className});

export function mindMap({ nodes, strokes, writable, board, onEdit, onMove, onDraw, onPointer, mode, style }) {
  const scroller = make('div','canvas-scroll');
  scroller.tabIndex = 0;
  scroller.setAttribute('aria-label', 'Mind map');
  const canvas = style?.cloneNode(false) ?? make('div','');
  canvas.classList.add('canvas');
  canvas.dataset.board = board;
  canvas.dataset.mode = mode;
  scroller.append(canvas);
  const ink = make('canvas','board-ink');
  ink.width = ink.height = size;
  ink.setAttribute('aria-hidden','true');
  const context = ink.getContext('2d');
  context.lineWidth = 3;
  context.strokeStyle = '#52524E';
  context.lineCap = context.lineJoin = 'round';
  function draw(points) {
    if (points.length < 2) return;
    context.beginPath();
    context.moveTo(...points[0]);
    for (const point of points.slice(1)) context.lineTo(...point);
    context.stroke();
  }
  for (const stroke of strokes) draw(stroke.points || []);
  canvas.append(ink);
  const edges = make('div','board-edges');
  const cards = make('div','board-nodes');
  const cursors = make('div','board-cursors');
  cursors.setAttribute('aria-hidden','true');
  canvas.append(edges,cards,cursors);
  const byId = new Map(nodes.map(node => [node.id,{...node}]));
  const segments = nodes.flatMap(item => {
    if (!byId.has(item.reference)) return [];
    const line = make('div','edge');
    line.dataset.from = item.reference;
    line.dataset.to = item.id;
    edges.append(line);
    return [line];
  });
  function moveEdges() {
    for (const line of segments) {
      const from = byId.get(line.dataset.from);
      const to = byId.get(line.dataset.to);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      Object.assign(line.style,{left:from.x + 82 + 'px', top:from.y + 43 + 'px',
        width:Math.hypot(dx,dy) + 'px', transform:'rotate(' + Math.atan2(dy,dx) + 'rad)'});
    }
  }
  let drag;
  let points;
  const point = event => {
    const bounds = canvas.getBoundingClientRect();
    return [
      clamp((event.clientX - bounds.left) * size / bounds.width, size),
      clamp((event.clientY - bounds.top) * size / bounds.height, size)
    ];
  };
  const setPosition = (card, item) => Object.assign(card.style, {left:item.x + 'px',top:item.y + 'px'});
  for (const [index,item] of nodes.entries()) {
    const card = make('button','board-note');
    card.type = 'button';
    card.textContent = item.title;
    card.dataset.node = item.id;
    card.style.setProperty('--note-color',colors[index % colors.length]);
    setPosition(card,item);
    card.onclick = event => { if (event.detail === 0 && writable) onEdit(item); };
    card.onpointerdown = event => {
      if (!writable || mode !== 'select' || event.button !== 0) return;
      const [x,y] = point(event);
      card.setPointerCapture(event.pointerId);
      drag = {card,item,originX:x,originY:y};
      canvas.dataset.interacting = 'true';
    };
    cards.append(card);
  }
  moveEdges();
  canvas.onpointerdown = event => {
    if (!writable || mode !== 'draw' || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    points = [point(event)];
    canvas.dataset.interacting = 'true';
  };
  canvas.onpointermove = event => {
    const [x,y] = point(event);
    onPointer(x,y);
    if (drag) {
      const node = byId.get(drag.item.id);
      node.x = clamp(drag.item.x + x - drag.originX);
      node.y = clamp(drag.item.y + y - drag.originY);
      setPosition(drag.card,node);
      moveEdges();
    }
    if (points && points.length < 300) {
      draw([points.at(-1),[x,y]]);
      points.push([x,y]);
    }
  };
  canvas.onpointerleave = () => onPointer(null,null);
  canvas.onpointerup = () => {
    delete canvas.dataset.interacting;
    if (drag) {
      const {item} = drag;
      const {x,y} = byId.get(item.id);
      drag = undefined;
      if (Math.abs(item.x - x) + Math.abs(item.y - y) > 2) onMove(item,x,y);
      else onEdit(item);
    }
    if (points) {
      if (points.length > 1) onDraw(points);
      points = undefined;
    }
  };
  canvas.onpointercancel = () => {
    delete canvas.dataset.interacting;
    if (drag) {
      byId.set(drag.item.id, {...drag.item});
      setPosition(drag.card,drag.item);
      moveEdges();
    }
    drag = undefined;
    points = undefined;
    context.clearRect(0,0,size,size);
    for (const stroke of strokes) draw(stroke.points || []);
  };
  return scroller;
}

export function showPeers(canvas, peers) {
  const layer = canvas?.querySelector('.board-cursors');
  if (!layer) return;
  layer.replaceChildren(...peers.filter(peer => peer.x !== null && peer.y !== null).map(peer => {
    const cursor = make('span','board-cursor');
    cursor.textContent = peer.name;
    Object.assign(cursor.style,{left:peer.x + 'px',top:peer.y + 'px'});
    return cursor;
  }));
}
