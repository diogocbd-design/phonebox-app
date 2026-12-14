// "Ilha" do Virtual Deck: fica sempre no topo da tela, no centro do monitor principal.
// Recolhida, é um entalhe pequeno com a hora; clicando, abre um painel com páginas (Painel, Água, Foco,
// Lembretes, Música, Clima). Quando chega um aviso (água, lembrete, olhos, fim do foco), ela abre sozinha
// na página certa e espera a resposta. Some com jogo/vídeo em tela cheia e não rouba o foco quando recolhida.
const { BrowserWindow, screen, ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

const PILL = { w: 236, h: 44 }, OPEN = { w: 780, h: 340 };
let win = null, mode = 'pill', page = 'painel', queue = [], current = null, hideTimer = null;
let busy = false, hiddenByUser = false, getExtra = () => ({});

function display() { return screen.getPrimaryDisplay(); }
function boundsFor(m) {
  const b = display().bounds, s = m === 'open' ? OPEN : PILL;
  return { x: Math.round(b.x + (b.width - s.w) / 2), y: b.y, width: s.w, height: s.h };
}

function create() {
  if (win && !win.isDestroyed()) return win;
  win = new BrowserWindow({
    ...boundsFor('pill'), frame: false, transparent: true, resizable: false, movable: false, minimizable: false,
    maximizable: false, alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  win.loadFile(path.join(__dirname, 'renderer', 'island.html'));
  win.webContents.on('did-finish-load', () => { send(); if (!busy && !hiddenByUser) win.showInactive(); });
  win.on('blur', () => { if (mode === 'open' && !current) setMode('pill'); }); // clicou fora: recolhe
  win.setIgnoreMouseEvents(true, { forward: true }); // recolhida: só o entalhe recebe clique, o resto passa para trás
  win.on('closed', () => { win = null; });
  screen.on('display-metrics-changed', () => win && !win.isDestroyed() && win.setBounds(boundsFor(mode)));
  return win;
}

function send() {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('island:state', {
    mode, page, busy,
    alert: current ? { id: current.id, page: current.page, icon: current.icon, title: current.title, text: current.text, actions: current.actions || [] } : null,
    ...getExtra()
  });
}

function setMode(m, pg) {
  if (!win || win.isDestroyed()) return;
  if (pg) page = pg;
  if (m === mode) { send(); return; }
  mode = m;
  if (m === 'open') {
    win.setIgnoreMouseEvents(false);
    win.setBounds(boundsFor('open'));
    win.setFocusable(true);
    send();
    win.showInactive();
  } else {
    send(); // o desenho recolhe primeiro, a janela encolhe depois da animação
    setTimeout(() => { if (mode === 'pill' && win && !win.isDestroyed()) { win.setFocusable(false); win.setBounds(boundsFor('pill')); win.setIgnoreMouseEvents(true, { forward: true }); } }, 260);
  }
}

// ---------- tela cheia: um PowerShell fica perguntando ao Windows a cada 3 s (barato) ----------
let watcher = null;
function watchFullscreen() {
  const ps = 'Add-Type -Namespace VD -Name Q -MemberDefinition \'[DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int s);\'; ' +
    'while ($true) { $s=0; [void][VD.Q]::SHQueryUserNotificationState([ref]$s); [Console]::Out.WriteLine($s); [Console]::Out.Flush(); Start-Sleep -Seconds 3 }';
  watcher = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });
  watcher.stdout.on('data', (d) => {
    const s = parseInt(String(d).trim().split(/\s+/).pop(), 10);
    const now = s === 2 || s === 3 || s === 4; // 2 = app em tela cheia, 3 = jogo D3D, 4 = apresentação
    if (now === busy) return;
    busy = now;
    if (!win || win.isDestroyed()) return;
    if (busy) win.hide();
    else { if (!hiddenByUser) win.showInactive(); pump(); }
    send();
  });
  watcher.on('exit', () => { watcher = null; setTimeout(watchFullscreen, 10000); });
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
  if (current || !queue.length || busy || !win) return;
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
function setHidden(h) { hiddenByUser = !!h; if (!win) return; if (h) win.hide(); else if (!busy) win.showInactive(); }

/** Liga a ilha. opts.extra() devolve o estado da rotina/foco que ela mostra. opts.handlers recebe os comandos dela. */
function start(opts) {
  getExtra = opts.extra || getExtra;
  hiddenByUser = !!opts.hidden;
  create();
  watchFullscreen();
  ipcMain.handle('island:open', (_e, pg) => setMode('open', pg));
  ipcMain.handle('island:close', () => { if (current) answer(current.id, 'timeout'); else setMode('pill'); });
  ipcMain.handle('island:page', (_e, pg) => { page = pg; send(); });
  // o mouse está em cima do entalhe? então ele recebe clique; fora dele, o clique atravessa
  ipcMain.handle('island:mouse', (_e, dentro) => { if (mode === 'pill' && win && !win.isDestroyed()) win.setIgnoreMouseEvents(!dentro, { forward: true }); });
  for (const [ch, fn] of Object.entries(opts.handlers || {})) ipcMain.handle(ch, async (_e, ...a) => { const r = await fn(...a); send(); return r; });
  setInterval(send, 15000); // hora e números em dia mesmo sem eventos
}

function stop() { try { watcher && watcher.kill(); } catch {} }

module.exports = { start, stop, notify, answer, isShowing, fullscreenBusy, refresh, setHidden };
