// "Ilha" do Virtual Deck: um aviso discreto que desce do topo da tela (no centro do monitor principal),
// mostra uma coisa de cada vez (água, descanso dos olhos, lembretes) e some depois da resposta.
// Não rouba o foco de quem está digitando (janela não focável) e não aparece com jogo/vídeo em tela cheia.
const { BrowserWindow, screen } = require('electron');
const path = require('path');
const { execFile } = require('child_process');

const W = 440, H = 128;
let win = null, queue = [], current = null, hideTimer = null;

function create() {
  if (win && !win.isDestroyed()) return win;
  win = new BrowserWindow({
    width: W, height: H, frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  win.loadFile(path.join(__dirname, 'renderer', 'island.html'));
  win.on('closed', () => { win = null; });
  return win;
}

function place() {
  const wa = screen.getPrimaryDisplay().workArea;
  win.setBounds({ x: Math.round(wa.x + (wa.width - W) / 2), y: wa.y + 6, width: W, height: H });
}

// Windows diz se há algo em tela cheia (jogo, vídeo, apresentação): aí a ilha espera.
let qunsCache = { at: 0, busy: false };
function fullscreenBusy() {
  if (Date.now() - qunsCache.at < 20000) return Promise.resolve(qunsCache.busy);
  const ps = 'Add-Type -Namespace VD -Name Q -MemberDefinition \'[DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int s);\'; $s=0; [void][VD.Q]::SHQueryUserNotificationState([ref]$s); $s';
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 8000 }, (err, out) => {
      const s = parseInt(String(out).trim(), 10);
      // 2 = app em tela cheia, 3 = jogo (D3D) em tela cheia, 4 = modo apresentação
      const busy = !err && (s === 2 || s === 3 || s === 4);
      qunsCache = { at: Date.now(), busy };
      resolve(busy);
    });
  });
}

/** Põe um aviso na fila. item: { id, icon, title, text, actions:[{id,label,primary}], timeoutSec, onAction(id) } */
function notify(item) {
  queue = queue.filter(q => q.id !== item.id);
  if (current && current.id === item.id) return;
  queue.push(item);
  pump();
}

async function pump() {
  if (current || !queue.length) return;
  if (await fullscreenBusy()) { setTimeout(pump, 60000); return; }
  current = queue.shift();
  create();
  const send = () => {
    place();
    win.webContents.send('island:show', { id: current.id, icon: current.icon, title: current.title, text: current.text, actions: current.actions || [] });
    win.showInactive();
  };
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send); else send();
  clearTimeout(hideTimer);
  // sem resposta, recolhe sozinho (conta como "depois")
  hideTimer = setTimeout(() => answer(current && current.id, 'timeout'), (current.timeoutSec || 90) * 1000);
}

function answer(id, actionId) {
  if (!current || current.id !== id) return;
  const it = current;
  current = null;
  clearTimeout(hideTimer);
  if (win && !win.isDestroyed()) {
    win.webContents.send('island:hide');
    setTimeout(() => { if (win && !win.isDestroyed() && !current) win.hide(); pump(); }, 350);
  }
  try { it.onAction && it.onAction(actionId); } catch (e) { console.error('ilha', e); }
}

function isShowing(id) { return !!(current && current.id === id) || queue.some(q => q.id === id); }

module.exports = { notify, answer, isShowing, fullscreenBusy };
