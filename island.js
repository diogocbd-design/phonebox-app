// "Ilha" do Virtual Deck: fica sempre visível, centralizada no topo da tela ou embaixo (logo acima da barra de
// tarefas), no monitor que você escolher. Recolhida, é um entalhe pequeno com a hora; clicando, abre um painel com
// páginas (Painel, Água, Foco, Lembretes, Música, Clima). Quando chega um aviso (água, lembrete, olhos, fim do foco),
// ela abre sozinha na página certa e espera a resposta. Some com jogo/vídeo em tela cheia e, recolhida, deixa o clique
// passar por tudo que não é o entalhe.
//
// Os dados do PC, música, clima e tarefas são buscados AQUI (processo principal): o painel local recusa (403)
// pedidos vindos de uma página de arquivo, então a ilha nunca pede direto, só recebe.
const { BrowserWindow, screen, ipcMain, net } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

const API = 'http://127.0.0.1:8765';
const PILL = { w: 236, h: 44 }, OPEN = { w: 780, h: 340 };
let win = null, mode = 'pill', page = 'painel', queue = [], current = null, hideTimer = null;
let busy = false, hiddenByUser = false, stopped = false;
let getExtra = () => ({}), getPlace = () => ({ lugar: 'topo', monitor: null });

// ---------- onde ela fica ----------
function display() {
  const want = getPlace().monitor;
  return (want != null && screen.getAllDisplays().find(d => String(d.id) === String(want))) || screen.getPrimaryDisplay();
}
function boundsFor(m, realH) {
  const d = display(), s = m === 'open' ? OPEN : PILL, h = realH || s.h;
  const x = Math.round(d.bounds.x + (d.bounds.width - s.w) / 2);
  // topo: grudada na borda de cima da tela. embaixo: grudada logo acima da barra de tarefas (área útil).
  const y = getPlace().lugar === 'baixo' ? d.workArea.y + d.workArea.height - h : d.bounds.y;
  return { x, y, width: s.w, height: s.h };
}
function place(m) {
  if (!win || win.isDestroyed()) return;
  win.setBounds(boundsFor(m));
  // o Windows às vezes impõe uma altura mínima maior que a pedida: embaixo, reposiciona pela altura real
  const real = win.getBounds();
  if (getPlace().lugar === 'baixo' && real.height !== (m === 'open' ? OPEN.h : PILL.h)) {
    const b = boundsFor(m, real.height);
    win.setPosition(b.x, b.y);
  }
}
function displays() {
  const prim = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id, principal: d.id === prim,
    nome: `Monitor ${i + 1}${d.id === prim ? ' (principal)' : ''} · ${d.size.width}×${d.size.height}`
  }));
}

function create() {
  if (win && !win.isDestroyed()) return win;
  win = new BrowserWindow({
    ...boundsFor('pill'), frame: false, transparent: true, resizable: false, movable: false, minimizable: false,
    maximizable: false, alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile(path.join(__dirname, 'renderer', 'island.html'));
  win.webContents.on('did-finish-load', () => { place(mode); send(); lerDados(true); if (!busy && !hiddenByUser) win.showInactive(); });
  win.on('blur', () => { if (mode === 'open' && !current) setMode('pill'); }); // clicou fora: recolhe
  win.setIgnoreMouseEvents(true, { forward: true }); // recolhida: só o entalhe recebe clique, o resto passa para trás
  // se a janela morrer sozinha (travou, fechou), nasce de novo
  const w = win; // só mexe em "win" se ainda for esta janela (no reinício a velha fecha depois da nova nascer)
  w.webContents.on('render-process-gone', () => { if (!stopped && win === w) setTimeout(reset, 500); });
  w.on('closed', () => { if (win !== w) return; win = null; if (!stopped) setTimeout(() => { if (!win) reset(); }, 1000); });
  return win;
}

function send() {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('island:state', {
    mode, page, busy, lugar: getPlace().lugar,
    alert: current ? { id: current.id, page: current.page, icon: current.icon, title: current.title, text: current.text, actions: current.actions || [] } : null,
    ...getExtra()
  });
}

function setMode(m, pg, focar) {
  if (!win || win.isDestroyed()) return;
  if (pg) page = pg;
  if (m === mode) { if (m === 'open' && focar) win.focus(); send(); return; }
  mode = m;
  if (m === 'open') {
    win.setIgnoreMouseEvents(false);
    place('open');
    win.setFocusable(true);
    send();
    lerDados(true);
    // aberta por você (clique): fica ativa, dá para digitar e clicar fora recolhe.
    // aberta por um aviso: aparece sem tirar o foco de quem está digitando.
    if (focar) { win.show(); win.focus(); } else win.showInactive();
  } else {
    send(); // o desenho recolhe primeiro, a janela encolhe depois da animação
    setTimeout(() => {
      if (mode !== 'pill' || !win || win.isDestroyed()) return;
      win.setFocusable(false);
      place('pill');
      win.setIgnoreMouseEvents(true, { forward: true });
      if (hiddenByUser) win.hide(); // desligada no menu: só aparece para avisos e some de novo
    }, 260);
  }
}

// ---------- dados do painel (CPU, música, clima, tarefas) ----------
let dados = { pc: null, media: null, clima: null, tarefas: null, art: null }, artKey = '', ultimoPush = 0;
async function j(u) { try { const r = await net.fetch(API + u, { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; } }
async function lerArte() {
  const m = dados.media, k = m && m.title ? `${m.artId || ''}|${m.title}|${m.artist || ''}` : '';
  if (k === artKey) return;
  artKey = k;
  dados.art = null;
  if (!k) return;
  try {
    const r = await net.fetch(API + '/api/art?t=' + Date.now(), { cache: 'no-store' });
    if (r.ok) dados.art = `data:${r.headers.get('content-type') || 'image/jpeg'};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
  } catch {}
}
async function lerDados(tudo) {
  if (!win || win.isDestroyed()) return;
  const s = await j('/api/state'); if (s && s.pc) dados.pc = s.pc;
  if (tudo || page === 'musica' || page === 'painel') { const m = await j('/api/media'); dados.media = m ? m.media || null : null; await lerArte(); }
  if (tudo || Date.now() - ultimoPush > 60000) {
    ultimoPush = Date.now();
    const c = await j('/api/push/clima'); if (c && c.data && c.data.atual) dados.clima = c.data;
    const t = await j('/api/push/tarefas'); if (t && t.data) dados.tarefas = t.data;
  }
  if (win && !win.isDestroyed()) win.webContents.send('island:data', dados);
}
async function midia(acao) {
  try { await net.fetch(API + '/api/media/' + encodeURIComponent(acao), { method: 'POST' }); } catch {}
  setTimeout(() => lerDados(true), 400);
}

// ---------- tela cheia: um PowerShell fica perguntando ao Windows a cada 3 s (barato) ----------
let watcher = null;
function watchFullscreen() {
  if (stopped) return;
  const ps = 'Add-Type -Namespace VD -Name Q -MemberDefinition \'[DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int s);\'; ' +
    'while ($true) { $s=0; [void][VD.Q]::SHQueryUserNotificationState([ref]$s); [Console]::Out.WriteLine($s); [Console]::Out.Flush(); Start-Sleep -Seconds 3 }';
  watcher = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });
  watcher.stdout.on('data', (d) => {
    const s = parseInt(String(d).trim().split(/\s+/).pop(), 10);
    if (isNaN(s)) return;
    const now = s === 2 || s === 3 || s === 4; // 2 = app em tela cheia, 3 = jogo D3D, 4 = apresentação
    if (now === busy) return;
    busy = now;
    if (!win || win.isDestroyed()) return;
    if (busy) win.hide();
    else { if (!hiddenByUser || current) win.showInactive(); pump(); }
    send();
  });
  watcher.on('error', () => {});
  watcher.on('exit', () => { watcher = null; if (!stopped) setTimeout(watchFullscreen, 10000); });
}

// ---------- avisos ----------
const PAGE_OF = (id) => id === 'agua' ? 'agua' : id.startsWith('lembrete') ? 'lembretes' : id.startsWith('foco') ? 'foco' : 'painel';

/** Põe um aviso na fila. item: { id, icon, title, text, actions:[{id,label,primary}], timeoutSec, onAction(id) } */
function notify(item) {
  item.page = item.page || PAGE_OF(item.id);
  queue = queue.filter(q => q.id !== item.id);
  if (current && current.id === item.id) return;
  queue.push(item);
  pump();
}

function pump() {
  if (current || !queue.length || busy || !win || win.isDestroyed()) return;
  current = queue.shift();
  const id = current.id;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => answer(id, 'timeout'), (current.timeoutSec || 90) * 1000);
  setMode('open', current.page);
  send();
}

function answer(id, actionId) {
  if (!current || current.id !== id) return;
  const it = current;
  current = null;
  clearTimeout(hideTimer);
  try { it.onAction && it.onAction(actionId); } catch (e) { console.error('ilha', e); }
  if (queue.length) pump(); else setMode('pill');
  send();
}

function isShowing(id) { return !!(current && current.id === id) || queue.some(q => q.id === id); }
function fullscreenBusy() { return Promise.resolve(busy); }

function refresh() { send(); }
function setHidden(h) {
  hiddenByUser = !!h;
  if (!win || win.isDestroyed()) return;
  if (h && !current && mode === 'pill') win.hide();
  else if (!h && !busy) win.showInactive();
}
/** Fecha e abre a ilha do zero (para quando ela some ou trava). Um aviso que estava aberto volta para a fila. */
function reset() {
  if (stopped) return;
  clearTimeout(hideTimer);
  if (current) { queue.unshift(current); current = null; }
  const velha = win; win = null;
  try { if (velha && !velha.isDestroyed()) velha.destroy(); } catch {}
  mode = 'pill';
  create();
  setTimeout(pump, 1500); // depois que a página nova carregar
}
/** Muda o lugar (topo/baixo) ou o monitor na hora. */
function reposition() { place(mode); send(); }

/** Liga a ilha. opts.extra(): estado da rotina/foco. opts.place(): { lugar, monitor }. opts.handlers: comandos dela. */
function start(opts) {
  getExtra = opts.extra || getExtra;
  getPlace = opts.place || getPlace;
  hiddenByUser = !!opts.hidden;
  create();
  const reposiciona = () => place(mode);
  screen.on('display-metrics-changed', reposiciona);
  screen.on('display-added', reposiciona);
  screen.on('display-removed', reposiciona);
  watchFullscreen();
  ipcMain.handle('island:open', (_e, pg) => setMode('open', pg, true));
  ipcMain.handle('island:close', () => { if (current) answer(current.id, 'timeout'); else setMode('pill'); });
  ipcMain.handle('island:page', (_e, pg) => { page = pg; send(); lerDados(false); });
  ipcMain.handle('island:media', (_e, acao) => midia(acao));
  // o mouse está em cima do entalhe? então ele recebe clique; fora dele, o clique atravessa
  ipcMain.handle('island:mouse', (_e, dentro) => { if (mode === 'pill' && win && !win.isDestroyed()) win.setIgnoreMouseEvents(!dentro, { forward: true }); });
  for (const [ch, fn] of Object.entries(opts.handlers || {})) ipcMain.handle(ch, async (_e, ...a) => { const r = await fn(...a); send(); return r; });
  setInterval(send, 15000); // hora e números em dia mesmo sem eventos
  setInterval(() => { if (mode === 'open') lerDados(false); }, 2000);
  setInterval(() => { if (mode === 'pill') lerDados(false); }, 60000);
}

function stop() { stopped = true; try { watcher && watcher.kill(); } catch {} }

module.exports = { start, stop, notify, answer, isShowing, fullscreenBusy, refresh, setHidden, reset, reposition, displays, window: () => (win && !win.isDestroyed() ? win : null) };
