// ui-common.js — 画面共通の小さな DOM ヘルパー
export function h(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) {
    if (c == null || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
}
export function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 一時通知
export function toast(message, type = 'info') {
  let wrap = document.getElementById('toast-wrap');
  if (!wrap) { wrap = h('div', { id: 'toast-wrap' }); document.body.append(wrap); }
  const t = h('div', { class: `toast toast-${type}`, text: message });
  wrap.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 3200);
}

// モーダル。close() を持つオブジェクトを返す
export function modal(title, contentNode, actions = []) {
  const overlay = h('div', { class: 'modal-overlay' });
  const close = () => overlay.remove();
  const footer = h('div', { class: 'modal-footer' },
    actions.map((a) => h('button', { class: `btn ${a.variant || ''}`, onClick: () => a.onClick(close) }, a.label)));
  const box = h('div', { class: 'modal-box' }, [
    h('div', { class: 'modal-head' }, [h('h3', { text: title }), h('button', { class: 'modal-x', onClick: close, text: '×' })]),
    h('div', { class: 'modal-body' }, [contentNode]),
    actions.length ? footer : null,
  ]);
  overlay.append(box);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  document.body.append(overlay);
  return { close, overlay };
}

export function confirmBox(message) {
  return new Promise((resolve) => {
    const m = modal('確認', h('p', { text: message }), [
      { label: 'キャンセル', variant: 'ghost', onClick: (close) => { close(); resolve(false); } },
      { label: 'OK', variant: 'primary', onClick: (close) => { close(); resolve(true); } },
    ]);
    m.overlay.addEventListener('click', (e) => { if (e.target === m.overlay) resolve(false); });
  });
}
