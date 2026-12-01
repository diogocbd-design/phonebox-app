const $ = (id) => document.getElementById(id);
let config;
let cur = { folder: null, page: 0, key: null };
let clipboard = null;

const SWATCHES = ['#1e2230', '#0f172a', '#2a2350', '#3b1d5c', '#1e3a5f', '#0e4f4a', '#14532d', '#4d3a0c', '#5c2a12', '#5f1d2c', '#3a3a3a', '#000000', '#ffffff'];
const MEDIA = [['playpause', '⏯️ Play / Pause'], ['next', '⏭️ Próxima faixa'], ['prev', '⏮️ Faixa anterior'], ['stop', '⏹️ Parar'], ['volup', '🔊 Volume +'], ['voldown', '🔉 Volume -'], ['mute', '🔇 Mudo']];

// ---------- Salvamento ----------
let saveT;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => window.deck.saveConfig(config), 200);
}

const folder = () => config.folders[cur.folder];
const page = () => folder().pages[cur.page];
const selBtn = () => (cur.key ? page().buttons[cur.key] : null);
const uid = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function newButton() {
  return { title: '', emoji: '', icon: null, bg: '#1e2230', color: '#ffffff', action: { type: 'none' } };
}

// ---------- Cabeçalho: pastas e páginas ----------
function renderNav() {
  const sel = $('folderSel');
  sel.innerHTML = '';
  const ids = [config.rootFolder, ...Object.keys(config.folders).filter(id => id !== config.rootFolder)];
  for (const id of ids) {
    const o = document.createElement('option');
    o.value = id; o.textContent = (id === config.rootFolder ? '🏠 ' : '📁 ') + config.folders[id].name;
    sel.appendChild(o);
  }
  sel.value = cur.folder;
  const pg = $('pages'); pg.innerHTML = '';
  folder().pages.forEach((_, i) => {
    const b = document.createElement('button');
    b.textContent = 'Página ' + (i + 1);
    b.className = i === cur.page ? 'on' : '';
    b.onclick = () => { cur.page = i; cur.key = null; renderAll(); };
    pg.appendChild(b);
  });
  $('f_name').value = folder().name;
  $('delFolder').disabled = cur.folder === config.rootFolder;
  $('delPage').disabled = folder().pages.length <= 1;
  $('crumbs').innerHTML = `<b>${escapeHtml(folder().name)}</b> · página ${cur.page + 1} de ${folder().pages.length}`;
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------- Grade ----------
function renderGrid() {
  const s = config.settings;
  document.documentElement.style.setProperty('--deck-bg', s.bg);
  const grid = $('grid');
  grid.style.gridTemplateColumns = `repeat(${s.cols}, ${s.keySize}px)`;
  grid.style.gridTemplateRows = `repeat(${s.rows}, ${s.keySize}px)`;
  grid.style.gap = s.gap + 'px';
  grid.style.fontSize = Math.round(s.keySize / 5.2) + 'px';
  grid.innerHTML = '';
  for (const k of keyIndex(s)) {
    const el = document.createElement('div');
    renderKey(el, page().buttons[k], s);
    if (k === cur.key) el.classList.add('sel');
    el.draggable = !!page().buttons[k];
    el.dataset.key = k;
    el.onclick = () => { cur.key = k; renderGrid(); renderInspector(); };
    el.ondblclick = () => { const b = page().buttons[k]; if (b && b.action.type === 'folder' && config.folders[b.action.folderId]) openFolder(b.action.folderId); };
    el.ondragstart = (e) => { e.dataTransfer.setData('text/deck-key', k); };
    el.ondragover = (e) => { e.preventDefault(); el.classList.add('over'); };
    el.ondragleave = () => el.classList.remove('over');
    el.ondrop = (e) => { e.preventDefault(); el.classList.remove('over'); onDrop(e, k); };
    grid.appendChild(el);
  }
}

async function onDrop(e, target) {
  const from = e.dataTransfer.getData('text/deck-key');
  const btns = page().buttons;
  if (from) {
    if (from === target) return;
    const a = btns[from], b = btns[target];
    if (b) btns[from] = b; else delete btns[from];
    if (a) btns[target] = a;
    cur.key = target;
    save(); renderGrid(); renderInspector();
    return;
  }
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (!file) return;
  const p = window.deck.pathForFile(file);
  if (!p) return;
  const btn = btns[target] || (btns[target] = newButton());
  const ext = (p.split('.').pop() || '').toLowerCase();
  const icon = await window.deck.iconFromFile(p);
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'svg'].includes(ext)) {
    if (icon) btn.icon = icon;
  } else {
    const name = p.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
    btn.action = { type: 'open', path: p, args: '' };
    if (icon) btn.icon = icon;
    if (!btn.title) btn.title = name;
  }
  cur.key = target;
  save(); renderGrid(); renderInspector();
}

function openFolder(id) { cur.folder = id; cur.page = 0; cur.key = null; renderAll(); }

// ---------- Painel de configurações do deck ----------
function bindSettings() {
  const s = () => config.settings;
  const num = (id, key, scale = 1) => {
    const el = $('s_' + key);
    el.value = Math.round(s()[key] * scale);
    const v = $('v_' + key); if (v) v.textContent = el.value + (key === 'opacity' ? '%' : 'px');
    el.oninput = () => {
      let n = parseFloat(el.value); if (isNaN(n)) return;
      if (el.min) n = Math.max(+el.min, n); if (el.max) n = Math.min(+el.max, n);
      s()[key] = n / scale;
      if (v) v.textContent = el.value + (key === 'opacity' ? '%' : 'px');
      save(); renderGrid();
    };
  };
  num('s_cols', 'cols'); num('s_rows', 'rows'); num('s_keySize', 'keySize'); num('s_gap', 'gap'); num('s_radius', 'radius'); num('s_opacity', 'opacity', 100);
  $('s_bg').value = s().bg; $('s_bg').oninput = () => { s().bg = $('s_bg').value; save(); renderGrid(); };
  $('s_alwaysOnTop').checked = !!s().alwaysOnTop; $('s_alwaysOnTop').onchange = () => { s().alwaysOnTop = $('s_alwaysOnTop').checked; save(); };
  $('s_toggleShortcut').value = s().toggleShortcut || '';
  bindTasks();
  $('s_toggleShortcut').onchange = () => { s().toggleShortcut = Keymap.format($('s_toggleShortcut').value); $('s_toggleShortcut').value = s().toggleShortcut; save(); };
}

// ---------- Tarefas do Google ----------
function showTaskStatus(r) {
  if (!r) return;
  const when = r.when ? new Date(r.when).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  $('t_status').textContent = (r.ok ? '✓ ' : '⚠ ') + r.msg + (when ? ` (${when})` : '');
  $('t_status').style.color = r.ok ? '#34d399' : '#fbbf24';
}
async function bindTasks() {
  const t = await window.deck.tasksGet();
  $('t_url').value = t.url || '';
  $('t_key').value = t.key || '';
  showTaskStatus(t.status);
  $('t_sync').onclick = async () => {
    $('t_status').textContent = 'Sincronizando…'; $('t_status').style.color = '';
    showTaskStatus(await window.deck.tasksSet({ url: $('t_url').value.trim(), key: $('t_key').value.trim() }));
  };
}

// ---------- Gravação de atalho ----------
let recording = null;
function bindRecorders(root) {
  root.querySelectorAll('button.rec').forEach(b => {
    b.onclick = () => {
      if (recording) stopRec();
      recording = { btn: b, input: $(b.dataset.target) };
      b.classList.add('on'); b.textContent = 'Pressione…';
      recording.input.focus();
    };
  });
}
function stopRec() {
  if (!recording) return;
  recording.btn.classList.remove('on'); recording.btn.textContent = 'Gravar';
  recording = null;
}
window.addEventListener('keydown', (e) => {
  if (!recording) return;
  e.preventDefault(); e.stopPropagation();
  const name = Keymap.nameFromCode(e.code);
  if (!name) return; // só modificador por enquanto
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl'); if (e.shiftKey) parts.push('Shift'); if (e.altKey) parts.push('Alt'); if (e.metaKey) parts.push('Win');
  parts.push(name);
  const input = recording.input;
  input.value = parts.join('+');
  stopRec();
  input.dispatchEvent(new Event('change'));
}, true);

// ---------- Inspetor do botão ----------
function renderInspector() {
  const btn = selBtn();
  $('noSel').hidden = !!cur.key;
  $('form').hidden = !cur.key;
  if (!cur.key) return;
  const b = btn || newButton();
  renderKey($('preview'), btn ? b : null, config.settings);
  $('b_title').value = b.title || '';
  $('b_fontSize').value = b.fontSize || '';
  $('b_emoji').value = b.emoji || '';
  $('b_bg').value = b.bg || '#1e2230';
  $('b_color').value = b.color || '#ffffff';
  $('a_type').value = (b.action && b.action.type) || 'none';
  $('noteBox').hidden = !b.note; $('noteBox').textContent = b.note || '';
  renderActionFields(b);
}

// cria o botão quando o usuário começa a editar uma posição vazia
function ensureBtn() {
  if (!page().buttons[cur.key]) page().buttons[cur.key] = newButton();
  return page().buttons[cur.key];
}
function changed() { save(); renderGrid(); renderKey($('preview'), selBtn(), config.settings); }

function bindInspector() {
  $('b_title').oninput = () => { ensureBtn().title = $('b_title').value; changed(); };
  $('b_fontSize').oninput = () => { const v = parseInt($('b_fontSize').value, 10); ensureBtn().fontSize = isNaN(v) ? undefined : v; changed(); };
  $('b_emoji').oninput = () => { ensureBtn().emoji = $('b_emoji').value.trim(); changed(); };
  $('b_bg').oninput = () => { ensureBtn().bg = $('b_bg').value; changed(); };
  $('b_color').oninput = () => { ensureBtn().color = $('b_color').value; changed(); };
  const sw = $('swatches');
  SWATCHES.forEach(c => {
    const s = document.createElement('span'); s.style.background = c; s.title = c;
    s.onclick = () => { ensureBtn().bg = c; $('b_bg').value = c; changed(); };
    sw.appendChild(s);
  });
  $('pickIcon').onclick = async () => { const d = await window.deck.pickIcon(); if (d) { ensureBtn().icon = d; changed(); } };
  $('clearIcon').onclick = () => { const b = selBtn(); if (b) { b.icon = null; changed(); } };
  $('a_type').onchange = () => {
    const b = ensureBtn(); const t = $('a_type').value;
    b.action = { type: t };
    if (t === 'folder') {
      const id = uid();
      config.folders[id] = { name: b.title || 'Nova pasta', pages: [{ buttons: { '0,0': { title: 'Voltar', emoji: '↩️', icon: null, bg: '#2a2350', color: '#ffffff', action: { type: 'back' } } } }] };
      b.action.folderId = id;
      if (!b.emoji && !b.icon) b.emoji = '📁';
      if (!b.title) b.title = 'Nova pasta';
      renderNav();
    }
    if (t === 'media') { b.action.cmd = 'playpause'; }
    if (t === 'command') { b.action.hidden = true; }
    delete b.note;
    changed(); renderInspector();
  };
  $('testBtn').onclick = async () => {
    const b = selBtn(); if (!b) return;
    const a = b.action;
    if (['folder', 'back', 'nextPage', 'prevPage', 'none'].includes(a.type)) return;
    // pequena espera para você poder clicar na janela de destino
    if (['hotkey', 'text', 'multi', 'media'].includes(a.type)) {
      $('testBtn').textContent = 'Em 3 s… clique onde quer testar';
      await new Promise(r => setTimeout(r, 3000));
      $('testBtn').textContent = 'Testar';
    }
    const r = await window.deck.run(a);
    if (!r.ok) alert(r.error);
  };
  $('clearBtn').onclick = () => { delete page().buttons[cur.key]; save(); renderGrid(); renderInspector(); };
}

function field(label, html) { return `<label>${label}${html}</label>`; }

function renderActionFields(b) {
  const a = b.action || { type: 'none' };
  const box = $('a_fields');
  let h = '';
  switch (a.type) {
    case 'hotkey':
      h = field('Combinação de teclas', `<div class="inline"><input id="f_keys" placeholder="Ctrl+Shift+S"><button class="rec" data-target="f_keys">Gravar</button></div>`) +
        `<p class="hint">Clique em Gravar e pressione o atalho, ou digite (ex.: <code>Ctrl+Alt+T</code>, <code>Win+Shift+S</code>, <code>F5</code>). Atalhos com Win precisam ser digitados.</p>`;
      break;
    case 'text':
      h = field('Texto', `<textarea id="f_text" placeholder="Texto que será digitado"></textarea>`) +
        `<label class="check"><input id="f_enter" type="checkbox"> Apertar Enter no final</label>`;
      break;
    case 'open':
      h = field('Programa, arquivo ou pasta', `<input id="f_path" placeholder="C:\\Programas\\app.exe">`) +
        `<div class="inline"><button id="f_browse" class="ghost">Escolher arquivo…</button><button id="f_browseDir" class="ghost">Escolher pasta…</button></div>` +
        field('Argumentos (opcional)', `<input id="f_args">`);
      break;
    case 'url':
      h = field('Endereço', `<input id="f_url" placeholder="https://…">`);
      break;
    case 'media':
      h = field('Controle', `<select id="f_media">${MEDIA.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`);
      break;
    case 'command':
      h = field('Comando (cmd)', `<input id="f_cmd" placeholder="ex.: shutdown /s /t 60">`) +
        `<label class="check"><input id="f_hidden" type="checkbox"> Rodar escondido</label>`;
      break;
    case 'multi':
      h = field('Passos (um por linha)', `<textarea id="f_script" rows="8" placeholder="tecla Ctrl+C&#10;esperar 200&#10;abrir notepad.exe&#10;esperar 800&#10;tecla Ctrl+V"></textarea>`) +
        `<p class="hint">Comandos: <code>tecla Ctrl+C</code> · <code>texto Olá</code> · <code>esperar 300</code> · <code>abrir C:\\app.exe</code> · <code>site https://…</code> · <code>midia playpause</code> · <code>comando …</code></p>`;
      break;
    case 'folder': {
      const opts = Object.keys(config.folders).filter(id => id !== cur.folder).map(id => `<option value="${id}">${escapeHtml(config.folders[id].name)}</option>`).join('');
      h = field('Pasta', `<select id="f_folder">${opts}</select>`) + `<div class="inline"><button id="f_goFolder" class="ghost">Editar botões desta pasta →</button></div>`;
      break;
    }
    case 'back': h = `<p class="hint">Volta para a pasta anterior.</p>`; break;
    case 'nextPage': case 'prevPage': h = `<p class="hint">Troca de página dentro da pasta atual.</p>`; break;
    default: h = '';
  }
  box.innerHTML = h;
  bindRecorders(box);
  const on = (id, ev, fn) => { const el = $(id); if (el) el[ev] = fn; };
  const set = (id, v) => { const el = $(id); if (el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? ''; } };
  set('f_keys', a.keys); set('f_text', a.text); set('f_enter', a.enter); set('f_path', a.path); set('f_args', a.args);
  set('f_url', a.url); set('f_media', a.cmd || 'playpause'); set('f_cmd', a.cmd); set('f_hidden', a.hidden !== false); set('f_script', a.script); set('f_folder', a.folderId);

  on('f_keys', 'onchange', () => { const v = Keymap.format($('f_keys').value); a.keys = v; $('f_keys').value = v; if (!Keymap.parse(v)) $('f_keys').style.borderColor = '#f87171'; else $('f_keys').style.borderColor = ''; changed(); });
  on('f_text', 'oninput', () => { a.text = $('f_text').value; changed(); });
  on('f_enter', 'onchange', () => { a.enter = $('f_enter').checked; changed(); });
  on('f_path', 'oninput', () => { a.path = $('f_path').value.trim().replace(/^"|"$/g, ''); changed(); });
  on('f_args', 'oninput', () => { a.args = $('f_args').value; changed(); });
  on('f_url', 'oninput', () => { a.url = $('f_url').value.trim(); changed(); });
  on('f_media', 'onchange', () => { a.cmd = $('f_media').value; changed(); });
  on('f_cmd', 'oninput', () => { a.cmd = $('f_cmd').value; changed(); });
  on('f_hidden', 'onchange', () => { a.hidden = $('f_hidden').checked; changed(); });
  on('f_script', 'oninput', () => { a.script = $('f_script').value; changed(); });
  on('f_folder', 'onchange', () => { a.folderId = $('f_folder').value; changed(); });
  on('f_goFolder', 'onclick', () => { if (config.folders[a.folderId]) openFolder(a.folderId); });
  const browse = async (kind) => {
    const r = await window.deck.pickFile(kind); if (!r) return;
    a.path = r.path; a.args = r.args || a.args || '';
    const btn = ensureBtn();
    if (!btn.title) btn.title = r.name;
    if (!btn.icon) { const ic = await window.deck.iconFromFile(r.path); if (ic) btn.icon = ic; }
    changed(); renderInspector();
  };
  on('f_browse', 'onclick', () => browse('file'));
  on('f_browseDir', 'onclick', () => browse('folder'));
}

// ---------- Ações do cabeçalho ----------
function bindHeader() {
  $('folderSel').onchange = () => openFolder($('folderSel').value);
  $('addPage').onclick = () => { folder().pages.push({ buttons: {} }); cur.page = folder().pages.length - 1; cur.key = null; save(); renderAll(); };
  $('delPage').onclick = () => {
    if (folder().pages.length <= 1) return;
    if (!confirm(`Apagar a página ${cur.page + 1} desta pasta e os botões dela?`)) return;
    folder().pages.splice(cur.page, 1); cur.page = Math.max(0, cur.page - 1); cur.key = null; save(); renderAll();
  };
  $('delFolder').onclick = () => {
    if (cur.folder === config.rootFolder) return;
    if (!confirm(`Apagar a pasta "${folder().name}" e todos os botões dela?`)) return;
    const id = cur.folder;
    delete config.folders[id];
    for (const f of Object.values(config.folders)) for (const p of f.pages) for (const [k, b] of Object.entries(p.buttons)) {
      if (b.action && b.action.type === 'folder' && b.action.folderId === id) delete p.buttons[k];
    }
    openFolder(config.rootFolder); save();
  };
  $('f_name').oninput = () => { folder().name = $('f_name').value || 'Pasta'; save(); renderNav(); };
  $('importSD').onclick = showImport;
  $('backupOut').onclick = () => window.deck.exportConfig();
  $('backupIn').onclick = async () => {
    try {
      const c = await window.deck.importBackup(); if (!c) return;
      if (!confirm('Substituir todos os botões atuais pelo backup?')) return;
      config = c; cur = { folder: c.rootFolder, page: 0, key: null }; save(); renderAll(); bindSettings();
    } catch (e) { alert('Não consegui ler o backup: ' + e.message); }
  };
}

// ---------- Importar do Stream Deck ----------
function modal(html) { $('modalBody').innerHTML = html; $('modal').hidden = false; }
function closeModal() { $('modal').hidden = true; }
$('modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };

async function showImport() {
  const { dir, profiles } = await window.deck.importList();
  if (!profiles.length) {
    modal(`<h2>Nenhum perfil encontrado</h2><p>Procurei em <code>${escapeHtml(dir)}</code>.</p><div class="inline end"><button id="mClose">Fechar</button></div>`);
    $('mClose').onclick = closeModal; return;
  }
  modal(`<h2>Importar do Stream Deck</h2>
    <p>Escolha um perfil. Atalhos, abrir apps e sites, textos, mídia, pastas e páginas vêm junto com os ícones. Ações de plugins (OBS, Spotify…) entram como botões vermelhos para você refazer.</p>
    ${profiles.map(p => `<div class="prof"><div class="grow"><b>${escapeHtml(p.name)}</b><small>${p.buttons} botões${p.size ? ` · grade ${p.size[0]}×${p.size[1]}` : ''}</small></div>
      <button class="ghost" data-add="${escapeHtml(p.id)}">Adicionar como pasta</button>
      <button data-rep="${escapeHtml(p.id)}">Substituir tudo</button></div>`).join('')}
    <div class="inline end"><button id="mClose" class="ghost">Cancelar</button></div>`);
  $('mClose').onclick = closeModal;
  document.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => doImport(b.dataset.rep, true));
  document.querySelectorAll('[data-add]').forEach(b => b.onclick = () => doImport(b.dataset.add, false));
}

async function doImport(id, replace) {
  let r;
  try { r = await window.deck.importLoad(id); } catch (e) { alert('Falhou: ' + e.message); return; }
  if (replace) {
    if (!confirm('Isso troca todos os botões atuais pelos do Stream Deck. Continuar?')) return;
    config.folders = r.folders; config.rootFolder = r.rootFolder;
    config.settings.cols = r.cols; config.settings.rows = r.rows;
  } else {
    Object.assign(config.folders, r.folders);
    const root = config.folders[config.rootFolder];
    let placed = false;
    for (const p of root.pages) {
      const free = keyIndex(config.settings).find(k => !p.buttons[k]);
      if (free) { p.buttons[free] = { title: r.name, emoji: '🎛️', icon: null, bg: '#2a2350', color: '#ffffff', action: { type: 'folder', folderId: r.rootFolder } }; placed = true; break; }
    }
    if (!placed) root.pages.push({ buttons: { '0,0': { title: r.name, emoji: '🎛️', icon: null, bg: '#2a2350', color: '#ffffff', action: { type: 'folder', folderId: r.rootFolder } } } });
    // pasta importada precisa de um jeito de voltar
    const first = r.folders[r.rootFolder].pages[0].buttons;
    const free = keyIndex({ cols: r.cols, rows: r.rows }).find(k => !first[k]);
    if (free && !Object.values(first).some(b => b.action.type === 'back')) first[free] = { title: 'Voltar', emoji: '↩️', icon: null, bg: '#2a2350', color: '#ffffff', action: { type: 'back' } };
  }
  cur = { folder: replace ? r.rootFolder : config.rootFolder, page: 0, key: null };
  save(); renderAll(); bindSettings();
  const n = r.unsupported.length;
  modal(`<h2>Importado</h2><p>Perfil <b>${escapeHtml(r.name)}</b> importado.</p>
    ${n ? `<p>Estas ações não têm equivalente e ficaram marcadas em vermelho: ${r.unsupported.map(escapeHtml).join(', ')}.</p>` : ''}
    <p>Confira os botões de mídia: o Stream Deck não diz claramente qual é cada um.</p>
    <div class="inline end"><button id="mClose">OK</button></div>`);
  $('mClose').onclick = closeModal;
}

// ---------- Teclado no editor ----------
document.addEventListener('keydown', (e) => {
  if (recording) return;
  const tag = (document.activeElement && document.activeElement.tagName) || '';
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
  if (!cur.key) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { delete page().buttons[cur.key]; save(); renderGrid(); renderInspector(); }
  else if (e.ctrlKey && e.key.toLowerCase() === 'c') { const b = selBtn(); if (b) clipboard = JSON.parse(JSON.stringify(b)); }
  else if (e.ctrlKey && e.key.toLowerCase() === 'v') { if (clipboard) { page().buttons[cur.key] = JSON.parse(JSON.stringify(clipboard)); save(); renderGrid(); renderInspector(); } }
  else if (e.key.startsWith('Arrow')) {
    const [c, r] = cur.key.split(',').map(Number); const s = config.settings;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const nc = Math.min(s.cols - 1, Math.max(0, c + d[0])), nr = Math.min(s.rows - 1, Math.max(0, r + d[1]));
    cur.key = `${nc},${nr}`; renderGrid(); renderInspector(); e.preventDefault();
  }
});

function renderAll() { renderNav(); renderGrid(); renderInspector(); }

window.deck.getConfig().then((c) => {
  config = c;
  cur.folder = c.rootFolder;
  bindHeader(); bindSettings(); bindInspector(); bindRecorders(document);
  renderAll();
});
