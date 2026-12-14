import type * as T from '../types/progress';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'style' && typeof v === 'string') node.setAttribute('style', v);
    else if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) {
    if (child !== null && child !== undefined && child !== false) {
      node.append(typeof child === 'string' ? document.createTextNode(child) : child);
    }
  }
  return node;
}

export function clearAndAppend(parent: Element | null | undefined, ...children: (Node | string | null | undefined | false)[]) {
  if (!parent) return;
  const nodes = children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false);
  parent.replaceChildren(...nodes);
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function notify(message: string, tone: 'info' | 'success' | 'error' = 'info', ms = 3600) {
  let toast = document.getElementById('p-toast');
  if (!toast) {
    toast = el('div', { id: 'p-toast', class: 'p-toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(toast);
  }
  toast.dataset.tone = tone;
  clearAndAppend(toast, el('span', { class: 'p-toast-dot', 'aria-hidden': 'true' }), el('span', {}, message));
  toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (toast) toast.hidden = true;
  }, ms);
}

export function formatRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(totalSec / 60)).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}`;
}

export function tsMillis(ts?: { toMillis?: () => number } | number): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  return typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

export function relativeTime(ts?: { toMillis?: () => number } | number): string {
  const ms = tsMillis(ts);
  if (!ms) return 'Just now';
  const diffMin = Math.round((Date.now() - ms) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function avatarCircle(
  initials: string,
  color = '#6B4DF0',
  size = 30,
  overlap = false,
  title?: string
): HTMLSpanElement {
  const darkText = ['#FFD23F', '#4ECDC4', '#FF6B9D', '#FF9F45', '#FFE680', '#A6EDE6', '#FFB3CB'].includes(
    color.toUpperCase()
  );
  return el(
    'span',
    {
      title: title || '',
      style: `width:${size}px;height:${size}px;flex:none;border-radius:50%;box-sizing:border-box;border:2px solid #1B1B2F;background:${color};color:${
        darkText ? '#1B1B2F' : '#fff'
      };margin-left:${overlap ? -8 : 0}px;display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:${Math.max(
        11,
        Math.round(size * 0.42)
      )}px;`,
    },
    initials.slice(0, 2).toUpperCase() || 'U'
  );
}

export function memberColor(uid: string, members: T.WorkspaceMember[], index = 0): string {
  const found = members.find((m) => m.uid === uid);
  if (found?.accentColor) return found.accentColor;
  const palette = ['#6B4DF0', '#FF9F45', '#FF6B9D', '#4ECDC4', '#FFD23F'];
  return palette[index % palette.length];
}

export function emptyState(title: string, body: string, actionLabel?: string, onAction?: () => void): HTMLDivElement {
  const box = el('div', { class: 'p-empty' }, el('b', {}, title), el('span', {}, body));
  if (actionLabel && onAction) {
    const btn = el('button', { type: 'button', class: 'p-btn p-btn-primary p-btn-sm' }, actionLabel);
    btn.addEventListener('click', onAction);
    box.append(btn);
  }
  return box;
}

export function createTape(): HTMLSpanElement {
  return el('span', {
    'aria-hidden': 'true',
    style:
      'position:absolute;top:-13px;left:50%;width:84px;height:26px;margin-left:-42px;transform:rotate(-3deg);background:rgba(255,255,255,.7);box-shadow:0 1px 2px rgba(27,27,47,.15);pointer-events:none;',
  });
}

export function openDialog(
  title: string,
  buildBody: (close: () => void, container: HTMLDivElement) => void
): () => void {
  document.getElementById('p-modal-backdrop')?.remove();
  const backdrop = el('div', { id: 'p-modal-backdrop', class: 'p-backdrop', role: 'dialog', 'aria-modal': 'true' });
  const dialog = el('div', { class: 'p-dialog' });
  const closeBtn = el('button', { type: 'button', class: 'p-dialog-close', 'aria-label': 'Close' }, '×');
  const head = el('div', { class: 'p-dialog-head' }, el('h2', {}, title), closeBtn);
  const body = el('div', { style: 'display:flex;flex-direction:column;gap:12px;' });
  dialog.append(head, body);
  backdrop.append(dialog);
  document.body.append(backdrop);

  const close = () => {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  document.addEventListener('keydown', onKey);
  buildBody(close, body);
  const firstFocus = dialog.querySelector<HTMLElement>('input, textarea, select, button:not(.p-dialog-close)');
  firstFocus?.focus();
  return close;
}

export function promptDialog(opts: {
  title: string;
  submitLabel?: string;
  fields: { name: string; label: string; type?: 'text' | 'textarea' | 'select' | 'number'; value?: string; placeholder?: string; options?: [string, string][] }[];
  onSubmit: (values: Record<string, string>, close: () => void) => Promise<void> | void;
  extraButton?: { label: string; className?: string; onClick: (close: () => void) => Promise<void> | void };
}) {
  openDialog(opts.title, (close, container) => {
    const formEl = el('form', { style: 'display:flex;flex-direction:column;gap:12px;' });
    const err = el('p', { class: 'p-signin-status', style: 'color:#C81E4A;' });
    for (const f of opts.fields) {
      const wrap = el('div', { class: 'p-field' });
      const id = `p-fld-${f.name}`;
      wrap.append(el('label', { for: id }, f.label));
      let input: HTMLElement;
      if (f.type === 'textarea') {
        const ta = el('textarea', { id, name: f.name, class: 'p-textarea', placeholder: f.placeholder || '' });
        ta.value = f.value || '';
        input = ta;
      } else if (f.type === 'select') {
        const sel = el('select', { id, name: f.name, class: 'p-select' });
        for (const [val, label] of f.options || []) {
          const o = el('option', { value: val }, label);
          if (val === f.value) o.selected = true;
          sel.append(o);
        }
        input = sel;
      } else {
        const inp = el('input', {
          id,
          name: f.name,
          type: f.type || 'text',
          class: 'p-input',
          placeholder: f.placeholder || '',
        });
        inp.value = f.value || '';
        input = inp;
      }
      wrap.append(input);
      formEl.append(wrap);
    }

    const actions = el('div', { class: 'p-dialog-actions' });
    if (opts.extraButton) {
      const ex = el('button', { type: 'button', class: `p-btn ${opts.extraButton.className || ''}` }, opts.extraButton.label);
      ex.addEventListener('click', async () => {
        ex.disabled = true;
        try {
          await opts.extraButton!.onClick(close);
        } catch (e) {
          err.textContent = e instanceof Error ? e.message : 'Unable to save.';
          ex.disabled = false;
        }
      });
      actions.append(ex);
    }
    const cancel = el('button', { type: 'button', class: 'p-btn' }, 'Cancel');
    cancel.addEventListener('click', close);
    const submit = el('button', { type: 'submit', class: 'p-btn p-btn-primary' }, opts.submitLabel || 'Save');
    actions.append(cancel, submit);
    formEl.append(err, actions);
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      submit.disabled = true;
      try {
        const values: Record<string, string> = {};
        new FormData(formEl).forEach((v, k) => {
          values[k] = typeof v === 'string' ? v : '';
        });
        await opts.onSubmit(values, close);
      } catch (error) {
        err.textContent = error instanceof Error ? error.message : 'Unable to complete action.';
        submit.disabled = false;
      }
    });
    container.append(formEl);
  });
}
