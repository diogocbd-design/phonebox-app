// Desenho de um botão, usado no deck e no editor.
function renderKey(el, btn, settings) {
  el.innerHTML = '';
  el.className = 'key' + (btn ? '' : ' empty');
  el.style.borderRadius = (settings.radius ?? 14) + 'px';
  if (!btn) { el.style.background = ''; return; }
  el.style.background = btn.bg || '#1e2230';
  el.style.color = btn.color || '#fff';
  if (btn.icon) {
    const img = document.createElement('img');
    img.src = btn.icon; img.draggable = false;
    img.className = btn.title ? 'ico with-title' : 'ico';
    el.appendChild(img);
  } else if (btn.emoji) {
    const e = document.createElement('div');
    e.className = 'emoji' + (btn.title ? ' with-title' : '');
    e.textContent = btn.emoji;
    el.appendChild(e);
  }
  if (btn.title) {
    const t = document.createElement('div');
    t.className = 'title' + (btn.icon || btn.emoji ? ' bottom' : ' center');
    t.textContent = btn.title;
    if (btn.fontSize) t.style.fontSize = btn.fontSize + 'px';
    el.appendChild(t);
  }
  if (btn.action && btn.action.type === 'folder') el.classList.add('is-folder');
}

function keyIndex(settings) {
  const out = [];
  for (let r = 0; r < settings.rows; r++) for (let c = 0; c < settings.cols; c++) out.push(`${c},${r}`);
  return out;
}
