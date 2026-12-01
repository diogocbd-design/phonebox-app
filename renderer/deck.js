let config;
let nav = { folder: null, page: 0, stack: [] };

const $ = (id) => document.getElementById(id);

function folder() { return config.folders[nav.folder] || config.folders[config.rootFolder]; }

function render() {
  const s = config.settings;
  document.documentElement.style.setProperty('--deck-bg', s.bg || '#0d0f16');
  const grid = $('grid');
  grid.style.gridTemplateColumns = `repeat(${s.cols}, ${s.keySize}px)`;
  grid.style.gridTemplateRows = `repeat(${s.rows}, ${s.keySize}px)`;
  grid.style.gap = s.gap + 'px';
  grid.style.fontSize = Math.round(s.keySize / 5.2) + 'px';
  const f = folder();
  if (nav.page >= f.pages.length) nav.page = f.pages.length - 1;
  const page = f.pages[nav.page] || { buttons: {} };
  grid.innerHTML = '';
  for (const k of keyIndex(s)) {
    const el = document.createElement('div');
    const btn = page.buttons[k];
    renderKey(el, btn, s);
    if (btn && btn.note) el.title = btn.note;
    el.addEventListener('click', () => press(btn, el));
    grid.appendChild(el);
  }
  const multi = f.pages.length > 1;
  $('crumb').textContent = f.name + (multi ? `  ·  ${nav.page + 1}/${f.pages.length}` : '');
  $('back').hidden = nav.stack.length === 0;
  $('prev').hidden = !multi; $('next').hidden = !multi;
}

function flash(el, cls) { el.classList.add(cls); setTimeout(() => el.classList.remove(cls), 350); }

let toastT;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.style.display = 'block';
  clearTimeout(toastT); toastT = setTimeout(() => (t.style.display = 'none'), 3500);
}

function goFolder(id) {
  if (!config.folders[id]) return;
  nav.stack.push({ folder: nav.folder, page: nav.page });
  nav.folder = id; nav.page = 0; render();
}
function goBack() {
  const prev = nav.stack.pop();
  if (prev) { nav.folder = prev.folder; nav.page = prev.page; }
  else { nav.folder = config.rootFolder; nav.page = 0; }
  render();
}
function turn(d) {
  const n = folder().pages.length;
  nav.page = (nav.page + d + n) % n; render();
}

async function press(btn, el) {
  if (!btn || !btn.action || btn.action.type === 'none') return;
  const a = btn.action;
  switch (a.type) {
    case 'folder': return goFolder(a.folderId);
    case 'back': return goBack();
    case 'nextPage': return turn(1);
    case 'prevPage': return turn(-1);
  }
  const r = await window.deck.run(a);
  if (r && r.ok) flash(el, 'ok');
  else { flash(el, 'err'); toast(r && r.error ? r.error : 'Falhou'); }
}

$('back').onclick = goBack;
$('prev').onclick = () => turn(-1);
$('next').onclick = () => turn(1);
$('edit').onclick = () => window.deck.openEditor();
$('toPanel').onclick = () => window.deck.switchView('phonebox');
$('hide').onclick = () => window.deck.hide();

window.deck.onConfig((c) => {
  config = c;
  if (!config.folders[nav.folder]) { nav = { folder: config.rootFolder, page: 0, stack: [] }; }
  nav.stack = nav.stack.filter(x => config.folders[x.folder]);
  render();
});

window.deck.getConfig().then((c) => { config = c; nav.folder = c.rootFolder; render(); });
