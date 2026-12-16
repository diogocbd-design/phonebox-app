const { app, BrowserWindow, ipcMain, screen, shell, dialog, Tray, Menu, nativeImage, globalShortcut, net } = require('electron');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { spawn } = require('child_process');
const Keymap = require('./keymap');
const sdimport = require('./sdimport');
const phonebox = require('./phonebox');
const tasks = require('./tasks');
const battery = require('./battery');
const weather = require('./weather');
const island = require('./island');
const rotina = require('./rotina');
const desktop = require('./desktop');

// O app se chama "PhoneBox". As configurações dele ficam em %APPDATA%\PhoneBox App, separadas das do
// programa PhoneBox em si (%APPDATA%\PhoneBox), que não podem ser misturadas.
app.setName('Virtual Deck');
app.setPath('userData', path.join(app.getPath('appData'), 'PhoneBox App'));
(function migrateFromDeckVirtual() {
  try {
    const dst = path.join(app.getPath('userData'), 'config.json');
    const src = path.join(app.getPath('appData'), 'Deck Virtual', 'config.json');
    if (!fs.existsSync(dst) && fs.existsSync(src)) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      const c = JSON.parse(fs.readFileSync(src, 'utf8'));
      c.settings = c.settings || {};
      delete c.settings.autostartConfigured; // o app novo liga o próprio "Iniciar com o Windows"
      c.settings.view = 'deck';              // o painel agora é a janela principal; o deck flutuante vira extra
      c.settings.deckVisible = false;
      fs.writeFileSync(dst, JSON.stringify(c));
    }
  } catch (e) { console.error('migração', e); }
})();
// Versões instaladas a partir do Claude Code guardaram o link das Tarefas do Google numa cópia isolada das
// configurações (pasta do pacote do Claude). Se o link não está aqui, recupera de lá.
(function recoverTasksLink() {
  try {
    const dst = path.join(app.getPath('userData'), 'config.json');
    const cur = fs.existsSync(dst) ? JSON.parse(fs.readFileSync(dst, 'utf8')) : null;
    if (cur && cur.settings && cur.settings.tasks && cur.settings.tasks.url) return;
    const pk = path.join(process.env.LOCALAPPDATA || '', 'Packages');
    for (const d of fs.readdirSync(pk).filter(n => /^Claude_/.test(n))) {
      const src = path.join(pk, d, 'LocalCache', 'Roaming', 'PhoneBox App', 'config.json');
      if (!fs.existsSync(src)) continue;
      const old = JSON.parse(fs.readFileSync(src, 'utf8'));
      const t = (old.settings || {}).tasks;
      if (!t || !t.url || !t.key) continue;
      const c = cur || old;
      c.settings = c.settings || {};
      c.settings.tasks = t;
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, JSON.stringify(c));
      return;
    }
  } catch (e) { console.error('recuperar tarefas', e); }
})();

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); process.exit(0); }

const CONFIG_FILE = () => path.join(app.getPath('userData'), 'config.json');
const BAR_H = 30, PAD = 10;

let config, deckWin, editorWin, tray, keySender, keyQueue = [];

// ---------- Configuração ----------
function defaultConfig() {
  const b = (title, emoji, action, bg = '#1e2230') => ({ title, emoji, icon: null, bg, color: '#ffffff', action });
  return {
    version: 1,
    settings: {
      cols: 5, rows: 3, keySize: 78, gap: 8, radius: 14, opacity: 1,
      alwaysOnTop: true, toggleShortcut: 'Ctrl+Alt+D', position: null, bg: '#0d0f16'
    },
    rootFolder: 'root',
    folders: {
      root: {
        name: 'Início',
        pages: [{
          buttons: {
            '0,0': b('Bloco de notas', '📝', { type: 'open', path: 'notepad.exe', args: '' }),
            '1,0': b('Calculadora', '🧮', { type: 'open', path: 'calc.exe', args: '' }),
            '2,0': b('Google', '🌐', { type: 'url', url: 'https://www.google.com' }),
            '3,0': b('Explorador', '🗂️', { type: 'open', path: 'explorer.exe', args: '' }),
            '4,0': b('Mídia', '📁', { type: 'folder', folderId: 'media' }, '#2a2350'),
            '0,1': b('Copiar', '📋', { type: 'hotkey', keys: 'Ctrl+C' }),
            '1,1': b('Colar', '📥', { type: 'hotkey', keys: 'Ctrl+V' }),
            '2,1': b('Desfazer', '↶', { type: 'hotkey', keys: 'Ctrl+Z' }),
            '3,1': b('Recorte', '✂️', { type: 'hotkey', keys: 'Win+Shift+S' }),
            '4,1': b('Área de trabalho', '🖥️', { type: 'hotkey', keys: 'Win+D' }),
            '0,2': b('Assinatura', '✍️', { type: 'text', text: 'Abraço!', enter: false }),
            '1,2': b('Gerenciador', '📊', { type: 'hotkey', keys: 'Ctrl+Shift+Esc' })
          }
        }]
      },
      media: {
        name: 'Mídia',
        pages: [{
          buttons: {
            '0,0': b('Voltar', '↩️', { type: 'back' }, '#2a2350'),
            '1,0': b('Anterior', '⏮️', { type: 'media', cmd: 'prev' }),
            '2,0': b('Play/Pause', '⏯️', { type: 'media', cmd: 'playpause' }),
            '3,0': b('Próxima', '⏭️', { type: 'media', cmd: 'next' }),
            '1,1': b('Volume -', '🔉', { type: 'media', cmd: 'voldown' }),
            '2,1': b('Mudo', '🔇', { type: 'media', cmd: 'mute' }),
            '3,1': b('Volume +', '🔊', { type: 'media', cmd: 'volup' })
          }
        }]
      }
    }
  };
}

function loadConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8'));
    const d = defaultConfig();
    c.settings = Object.assign({}, d.settings, c.settings || {});
    if (!c.folders || !c.folders[c.rootFolder]) return d;
    return c;
  } catch { return defaultConfig(); }
}

function saveConfig() {
  fs.mkdirSync(path.dirname(CONFIG_FILE()), { recursive: true });
  const tmp = CONFIG_FILE() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(config, null, 1));
  fs.renameSync(tmp, CONFIG_FILE());
}

// ---------- Envio de teclas (processo PowerShell persistente) ----------
function startKeySender() {
  const src = path.join(__dirname, 'keysender.ps1');
  const dst = path.join(app.getPath('userData'), 'keysender.ps1');
  try { fs.writeFileSync(dst, fs.readFileSync(src)); } catch (e) { console.error(e); }
  keySender = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', dst, '-OwnPid', String(process.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  keySender.ready = false;
  let buf = '';
  keySender.stdout.on('data', d => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line === 'READY') { keySender.ready = true; keyQueue.forEach(l => keySender.stdin.write(l + '\n')); keyQueue = []; }
      else if (line.startsWith('ERR')) console.error('keysender:', line);
    }
  });
  keySender.stderr.on('data', d => console.error('keysender stderr:', d.toString()));
  keySender.on('exit', () => { if (!app.isQuitting) setTimeout(startKeySender, 1000); });
}

function sendLine(line) {
  if (keySender && keySender.ready) keySender.stdin.write(line + '\n');
  else keyQueue.push(line);
}

const MEDIA_VK = { playpause: 0xB3, next: 0xB0, prev: 0xB1, stop: 0xB2, volup: 0xAF, voldown: 0xAE, mute: 0xAD };

function sendCombo(combo) {
  const vks = Keymap.parse(combo);
  if (!vks) throw new Error('Atalho inválido: ' + combo);
  sendLine('K ' + vks.join(','));
}
function sendText(text) {
  sendLine('T ' + Buffer.from(String(text), 'utf8').toString('base64'));
}

// ---------- Execução de ações ----------
function splitArgs(s) {
  const out = []; let cur = ''; let q = false;
  for (const ch of String(s || '')) {
    if (ch === '"') { q = !q; continue; }
    if (ch === ' ' && !q) { if (cur) out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function openTarget(p, args) {
  if (!p) throw new Error('Nenhum programa definido');
  if (/^shell:/i.test(p)) { spawn('explorer.exe', [p], { detached: true, stdio: 'ignore' }).unref(); return; }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) { shell.openExternal(p); return; }
  const ext = path.extname(p).toLowerCase();
  const isExe = ext === '.exe' || ext === '.bat' || ext === '.cmd' || !ext;
  if (isExe) {
    const child = spawn(p, splitArgs(args), { detached: true, stdio: 'ignore', cwd: path.isAbsolute(p) ? path.dirname(p) : undefined, shell: ext === '.bat' || ext === '.cmd' });
    child.on('error', () => shell.openPath(p));
    child.unref();
  } else {
    shell.openPath(p).then(err => { if (err) console.error(err); });
  }
}

function runCommand(cmd, hidden) {
  const child = spawn('cmd.exe', ['/c', cmd], { detached: true, stdio: 'ignore', windowsHide: hidden !== false });
  child.unref();
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function runScript(script) {
  for (const raw of String(script || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const sp = line.indexOf(' ');
    const cmd = (sp < 0 ? line : line.slice(0, sp)).toLowerCase();
    const arg = sp < 0 ? '' : line.slice(sp + 1).trim();
    switch (cmd) {
      case 'tecla': case 'atalho': case 'key': sendCombo(arg); await sleep(40); break;
      case 'texto': case 'text': sendText(arg.replace(/\\n/g, '\n')); await sleep(40); break;
      case 'esperar': case 'wait': await sleep(parseInt(arg, 10) || 100); break;
      case 'abrir': case 'open': openTarget(arg, ''); break;
      case 'site': case 'url': shell.openExternal(arg); break;
      case 'midia': case 'mídia': case 'media': sendLine('K ' + (MEDIA_VK[arg] || MEDIA_VK.playpause)); break;
      case 'comando': case 'cmd': runCommand(arg, true); break;
      default: throw new Error('Linha não reconhecida: ' + line);
    }
  }
}

async function runAction(a) {
  if (!a) return;
  switch (a.type) {
    case 'hotkey': sendCombo(a.keys); break;
    case 'text': sendText((a.text || '') + (a.enter ? '\n' : '')); break;
    case 'open': openTarget(a.path, a.args); break;
    case 'url': {
      let u = (a.url || '').trim();
      if (u && !/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
      await shell.openExternal(u); break;
    }
    case 'media': sendLine('K ' + (MEDIA_VK[a.cmd] || MEDIA_VK.playpause)); break;
    case 'command': runCommand(a.cmd, a.hidden); break;
    case 'multi': await runScript(a.script); break;
    default: break;
  }
}

// ---------- Janelas ----------
function deckSize() {
  const s = config.settings;
  return {
    width: Math.round(s.cols * s.keySize + (s.cols - 1) * s.gap + PAD * 2 + 2),
    height: Math.round(s.rows * s.keySize + (s.rows - 1) * s.gap + PAD + BAR_H + 2)
  };
}

function initialPosition(size) {
  const pos = config.settings.position;
  const displays = screen.getAllDisplays();
  if (pos) {
    const ok = displays.some(d => pos.x >= d.workArea.x - 20 && pos.y >= d.workArea.y - 20 &&
      pos.x + 40 <= d.workArea.x + d.workArea.width && pos.y + 40 <= d.workArea.y + d.workArea.height);
    if (ok) return pos;
  }
  const primary = screen.getPrimaryDisplay();
  const target = displays.find(d => d.id !== primary.id) || primary;
  const wa = target.workArea;
  return { x: Math.round(wa.x + (wa.width - size.width) / 2), y: Math.round(wa.y + (wa.height - size.height) / 2) };
}

function createDeck() {
  const size = deckSize();
  const pos = initialPosition(size);
  deckWin = new BrowserWindow({
    ...size, ...pos,
    frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, skipTaskbar: true, hasShadow: false, show: false,
    focusable: false, // clicar no deck não rouba o foco da janela em que você está trabalhando
    alwaysOnTop: !!config.settings.alwaysOnTop,
    title: 'Virtual Deck — botões',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  if (config.settings.alwaysOnTop) deckWin.setAlwaysOnTop(true, 'screen-saver');
  deckWin.setOpacity(config.settings.opacity || 1);
  deckWin.loadFile(path.join(__dirname, 'renderer', 'deck.html'));
  let t;
  deckWin.on('moved', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const [x, y] = deckWin.getPosition();
      config.settings.position = { x, y };
      saveConfig();
    }, 300);
  });
}

function applyDeckSettings() {
  if (!deckWin || deckWin.isDestroyed()) return;
  const size = deckSize();
  const [x, y] = deckWin.getPosition();
  deckWin.setBounds({ x, y, ...size });
  deckWin.setAlwaysOnTop(!!config.settings.alwaysOnTop, 'screen-saver');
  deckWin.setOpacity(Math.min(1, Math.max(0.2, config.settings.opacity || 1)));
  phonebox.applySettings();
}

// Troca entre os meus botões ("deck") e o painel do PhoneBox ("phonebox")
async function switchView(v) {
  config.settings.view = v === 'phonebox' ? 'phonebox' : 'deck';
  saveConfig();
  if (config.settings.view === 'phonebox') { deckWin.hide(); await phonebox.show(); }
  else { phonebox.hide(); deckWin.showInactive(); }
  config.settings.deckVisible = true;
  saveConfig();
  updateTrayMenu();
}

function openEditor() {
  if (editorWin && !editorWin.isDestroyed()) { editorWin.show(); editorWin.focus(); return; }
  editorWin = new BrowserWindow({
    width: 1180, height: 760, minWidth: 900, minHeight: 600,
    title: 'Virtual Deck — botões e tarefas', backgroundColor: '#0d0f16', autoHideMenuBar: true,
    icon: makeIcon(64),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  editorWin.loadFile(path.join(__dirname, 'renderer', 'editor.html'));
  editorWin.on('closed', () => { editorWin = null; });
}

// ---------- Ilha: lugar (topo/baixo) e monitor ----------
function ilhaLugar() { const i = config.settings.ilha || {}; return { lugar: i.lugar === 'baixo' ? 'baixo' : 'topo', monitor: i.monitor ?? null }; }
function setIlha(p) {
  config.settings.ilha = { ...ilhaLugar(), ...p };
  saveConfig();
  island.reposition();
  updateTrayMenu();
}
// "Mostrar a ilha" sempre fecha e abre a ilha de novo: resolve quando ela some ou trava
function mostrarIlha() {
  config.settings.ilhaOculta = false; saveConfig();
  island.setHidden(false); island.reset(); updateTrayMenu();
}
function esconderIlha() { config.settings.ilhaOculta = true; saveConfig(); island.setHidden(true); updateTrayMenu(); }
// as mesmas opções aparecem na bandeja, no botão direito da ilha e no botão direito do painel
function ilhaMenuItens(comMostrar) {
  const L = ilhaLugar();
  return [
    ...(comMostrar ? [
      { label: config.settings.ilhaOculta === true ? '🏝  Mostrar a ilha' : '🔄  Mostrar a ilha (reinicia)', click: mostrarIlha },
      ...(config.settings.ilhaOculta === true ? [] : [{ label: 'Esconder a ilha', click: esconderIlha }]),
      { type: 'separator' }] : []),
    { label: '⬆  No topo da tela', type: 'radio', checked: L.lugar !== 'baixo', click: () => setIlha({ lugar: 'topo' }) },
    { label: '⬇  Embaixo, acima da barra de tarefas', type: 'radio', checked: L.lugar === 'baixo', click: () => setIlha({ lugar: 'baixo' }) },
    { type: 'separator' },
    ...island.displays().map(d => ({
      label: '🖥  ' + d.nome, type: 'radio',
      checked: L.monitor != null && island.displays().some(x => String(x.id) === String(L.monitor)) ? String(L.monitor) === String(d.id) : d.principal,
      click: () => setIlha({ monitor: d.principal ? null : d.id })
    }))
  ];
}

// ---------- Rotina (água, olhos, lembretes) e Área de Trabalho ----------
let rotinaWin = null;
function openRotina() {
  if (rotinaWin && !rotinaWin.isDestroyed()) { if (rotinaWin.isMinimized()) rotinaWin.restore(); rotinaWin.show(); rotinaWin.focus(); return; }
  rotinaWin = new BrowserWindow({
    width: 820, height: 860, minWidth: 620, minHeight: 500,
    title: 'Virtual Deck — Rotina', backgroundColor: '#0d0f16', autoHideMenuBar: true, icon: phonebox.appIcon(),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  rotinaWin.setMenu(null);
  rotinaWin.loadFile(path.join(__dirname, 'renderer', 'rotina.html'));
  rotinaWin.on('closed', () => { rotinaWin = null; });
}

// deck flutuante de botões (extra): liga/desliga e lembra a escolha
function toggleDeck() {
  if (!deckWin) return;
  if (config.settings.view === 'phonebox') {
    if (phonebox.isVisible()) phonebox.hide(); else phonebox.show();
  } else if (deckWin.isVisible()) deckWin.hide(); else deckWin.showInactive();
  config.settings.deckVisible = deckWin.isVisible() || phonebox.isVisible();
  saveConfig();
  updateTrayMenu();
}

function broadcast(channel, payload) {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, payload);
}

function registerShortcut() {
  globalShortcut.unregisterAll();
  const sc = config.settings.toggleShortcut;
  if (!sc) return;
  try {
    const acc = Keymap.format(sc).replace('Ctrl', 'CommandOrControl').replace('Win', 'Super').replace('Esc', 'Escape');
    globalShortcut.register(acc, () => phonebox.toggleApp());
  } catch (e) { console.error('atalho global inválido', e); }
}

// ---------- Ícone (gerado em código, sem arquivos externos) ----------
function makeIcon(size) {
  const px = Buffer.alloc(size * size * 4);
  const cells = 3, gap = Math.max(1, Math.round(size / 16)), m = Math.round(size / 10);
  const cell = (size - m * 2 - gap * (cells - 1)) / cells;
  const colors = [[124, 92, 255], [56, 189, 248], [52, 211, 153], [251, 191, 36], [244, 114, 182], [124, 92, 255], [56, 189, 248], [52, 211, 153], [251, 146, 60]];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const cx = Math.floor((x - m) / (cell + gap)), cy = Math.floor((y - m) / (cell + gap));
    const inX = x >= m && (x - m) % (cell + gap) < cell && cx < cells;
    const inY = y >= m && (y - m) % (cell + gap) < cell && cy < cells;
    if (inX && inY) { const c = colors[cy * cells + cx]; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255; }
  }
  // PNG mínimo
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  const crcTable = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return nativeImage.createFromBuffer(png);
}

function updateTrayMenu() {
  if (!tray) return;
  const deckOn = !!(deckWin && deckWin.isVisible()) || phonebox.isVisible();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir o Virtual Deck', click: () => phonebox.openApp() },
    { label: 'Personalizar páginas e blocos…', click: () => phonebox.openSettings() },
    { label: 'Celular', submenu: [
      { label: 'Abrir o painel no celular (USB)', click: () => net.fetch('http://127.0.0.1:8765/api/phone/open', { method: 'POST' }).catch(() => {}) },
      { label: 'Parear celular pelo Wi-Fi…', click: () => phonebox.openSettings() }
    ] },
    { label: 'Manutenção', submenu: [
      { label: 'Reiniciar o painel', click: async () => { await phonebox.stopAgent(); phonebox.ensureAgent().then(() => phonebox.reloadApp()); } },
      { label: 'Ver registro (log)', click: () => shell.openPath(path.join(process.env.LOCALAPPDATA || '', 'PhoneBox', 'agent.log')) },
      { label: 'Abrir pasta de configurações', click: () => shell.openPath(path.join(app.getPath('appData'), 'PhoneBox')) }
    ] },
    { type: 'separator' },
    { label: 'Tarefas do Google', submenu: [
      { label: 'Atualizar agora', click: () => tasks.syncNow().then(r => { if (tray) tray.setToolTip('Virtual Deck — tarefas: ' + r.msg); }) },
      { label: 'Configurar link…', click: openEditor }
    ] },
    { label: 'Clima', submenu: [
      { label: 'Atualizar agora', click: () => weather.syncNow().then(r => { if (tray) tray.setToolTip(('Virtual Deck — ' + r.msg).slice(0, 127)); }) },
      { label: 'Trocar a cidade…', click: () => phonebox.openSettings() }
    ] },
    { label: 'Baterias', submenu: [
      { label: 'Atualizar agora', click: () => battery.syncNow().then(r => { if (tray) tray.setToolTip(('Virtual Deck — ' + r.msg).slice(0, 127)); }) }
    ] },
    { label: 'Ilha', submenu: ilhaMenuItens(true) },
    { label: 'Rotina', submenu: [
      { label: 'Bebi um copo de água 💧', click: () => rotina.bebi(1) },
      { label: 'Água, olhos e lembretes…', click: openRotina },
      { label: 'Arrumar a Área de Trabalho…', click: openRotina }
    ] },
    { label: 'Extras', submenu: [
      { label: 'Deck de botões flutuante', type: 'checkbox', checked: deckOn, click: toggleDeck },
      { label: 'Mostrar no deck', submenu: [
        { label: 'Meus botões', type: 'radio', checked: config.settings.view !== 'phonebox', click: () => switchView('deck') },
        { label: 'Painel compacto', type: 'radio', checked: config.settings.view === 'phonebox', click: () => switchView('phonebox') }
      ] },
      { label: 'Configurar botões…', click: openEditor }
    ] },
    { type: 'separator' },
    { label: 'Iniciar com o Windows', type: 'checkbox', checked: autostartOn(), click: (i) => { setAutostart(i.checked); config.settings.autostartWanted = i.checked; saveConfig(); updateTrayMenu(); } },
    { label: 'Ao ligar o PC', enabled: autostartOn(), submenu: [
      { label: 'Abrir o Virtual Deck', type: 'radio', checked: startupAction() !== 'background', click: () => setStartupAction('panel') },
      { label: 'Só ficar em segundo plano', type: 'radio', checked: startupAction() === 'background', click: () => setStartupAction('background') }
    ] },
    { type: 'separator' },
    { label: 'Sair (fecha o Virtual Deck inteiro)', click: async () => { app.isQuitting = true; await phonebox.stopAgent(); app.quit(); } }
  ]));
}

// ---------- IPC ----------
ipcMain.handle('config:get', () => config);
ipcMain.handle('config:save', (_e, c) => {
  const oldShortcut = config.settings.toggleShortcut;
  // posição, tamanho do painel e modo de exibição são controlados pelas janelas, não pelo editor
  for (const k of ['position', 'panelBounds', 'view', 'appBounds', 'appMaximized', 'tasks', 'startupAction', 'autostartConfigured', 'autostartWanted', 'agentBuild', 'deckVisible', 'rotina', 'ilhaOculta', 'ilha']) c.settings[k] = config.settings[k];
  config = c;
  saveConfig();
  applyDeckSettings();
  if (oldShortcut !== config.settings.toggleShortcut) registerShortcut();
  broadcast('config:changed', config);
  return true;
});
ipcMain.handle('action:run', async (_e, a) => {
  try { await runAction(a); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('editor:open', () => openEditor());
ipcMain.handle('island:action', (_e, id, action) => island.answer(id, action));
ipcMain.handle('island:test', () => rotina.testar());
ipcMain.handle('rotina:get', () => rotina.get());
ipcMain.handle('rotina:set', (_e, p) => rotina.set(p || {}));
ipcMain.handle('rotina:bebi', (_e, n) => { rotina.bebi(Number(n) || 1); return rotina.get(); });
ipcMain.handle('rotina:lembreteAdd', (_e, texto, quando) => { rotina.addLembrete(texto, quando); return rotina.get(); });
ipcMain.handle('rotina:lembreteDel', (_e, id) => { rotina.delLembrete(id); return rotina.get(); });
ipcMain.handle('desktop:scan', () => desktop.scan());
ipcMain.handle('desktop:apply', () => desktop.apply());
ipcMain.handle('desktop:undo', () => desktop.undo());
ipcMain.handle('deck:hide', () => { deckWin.hide(); config.settings.deckVisible = false; saveConfig(); updateTrayMenu(); });
ipcMain.handle('deck:show', () => { deckWin.showInactive(); updateTrayMenu(); });
ipcMain.handle('view:switch', (_e, v) => switchView(v));
ipcMain.handle('tasks:get', () => ({ ...(config.settings.tasks || {}), status: tasks.status() }));
ipcMain.handle('tasks:set', async (_e, t) => {
  config.settings.tasks = { ...(config.settings.tasks || {}), url: t.url, key: t.key };
  saveConfig();
  tasks.restart();
  return tasks.syncNow();
});
ipcMain.handle('panel:reload', () => phonebox.reload());
ipcMain.handle('panel:settings', () => phonebox.openSettings());
ipcMain.handle('panel:hide', () => { phonebox.hide(); config.settings.deckVisible = false; saveConfig(); updateTrayMenu(); });

ipcMain.handle('dialog:pickIcon', async () => {
  const r = await dialog.showOpenDialog(editorWin, { title: 'Escolher ícone', properties: ['openFile'], filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'svg', 'exe'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return iconFromFile(r.filePaths[0]);
});
ipcMain.handle('icon:fromFile', (_e, p) => iconFromFile(p));
ipcMain.handle('dialog:pickFile', async (_e, kind) => {
  const r = await dialog.showOpenDialog(editorWin, {
    title: kind === 'folder' ? 'Escolher pasta' : 'Escolher programa ou arquivo',
    properties: [kind === 'folder' ? 'openDirectory' : 'openFile'],
    filters: kind === 'folder' ? undefined : [{ name: 'Programas', extensions: ['exe', 'lnk', 'bat', 'cmd', 'url'] }, { name: 'Todos os arquivos', extensions: ['*'] }]
  });
  if (r.canceled || !r.filePaths[0]) return null;
  let p = r.filePaths[0], args = '';
  if (p.toLowerCase().endsWith('.lnk')) {
    try { const l = shell.readShortcutLink(p); if (l.target) { p = l.target; args = l.args || ''; } } catch {}
  }
  return { path: p, args, name: path.basename(p).replace(/\.[^.]+$/, '') };
});

async function iconFromFile(p) {
  try {
    const ext = path.extname(p).toLowerCase();
    if (ext === '.svg') return 'data:image/svg+xml;base64,' + fs.readFileSync(p).toString('base64');
    if (['.exe', '.lnk', '.dll', '.bat', '.cmd'].includes(ext) || !ext) {
      let target = p;
      if (ext === '.lnk') { try { target = shell.readShortcutLink(p).target || p; } catch {} }
      const img = await app.getFileIcon(target, { size: 'large' });
      return img.isEmpty() ? null : img.resize({ width: 96, quality: 'best' }).toDataURL();
    }
    if (ext === '.gif') return 'data:image/gif;base64,' + fs.readFileSync(p).toString('base64');
    let img = nativeImage.createFromPath(p);
    if (img.isEmpty()) return null;
    const { width } = img.getSize();
    if (width > 192) img = img.resize({ width: 192, quality: 'best' });
    return img.toDataURL();
  } catch { return null; }
}

ipcMain.handle('import:list', () => ({ dir: sdimport.PROFILES_DIR, profiles: sdimport.listProfiles() }));
ipcMain.handle('import:load', async (_e, id) => {
  const r = sdimport.convertProfile(id);
  for (const f of Object.values(r.folders)) for (const pg of f.pages) for (const b of Object.values(pg.buttons)) {
    if (!b.icon && b.appIcon && fs.existsSync(b.appIcon)) b.icon = await iconFromFile(b.appIcon);
    delete b.appIcon;
  }
  return r;
});
ipcMain.handle('config:export', async () => {
  const r = await dialog.showSaveDialog(editorWin, { title: 'Exportar configuração', defaultPath: 'deck-virtual-backup.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, JSON.stringify(config, null, 1));
  return true;
});
ipcMain.handle('config:importFile', async () => {
  const r = await dialog.showOpenDialog(editorWin, { title: 'Importar backup', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const c = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
  if (!c.folders || !c.rootFolder || !c.folders[c.rootFolder]) throw new Error('Arquivo inválido');
  return c;
});

// ---------- Início ----------

// ---------- Iniciar com o Windows ----------
const STARTUP_FLAG = '--startup';
const loginArgs = () => (process.defaultApp ? [path.resolve(process.argv[1] || '.')] : []).concat(STARTUP_FLAG);
function autostartOn() { return app.getLoginItemSettings({ args: loginArgs() }).openAtLogin; }
function setAutostart(on) {
  app.setLoginItemSettings({ openAtLogin: !!on, args: loginArgs() });
  // remove o registro antigo, sem argumentos, das versões anteriores
  if (app.getLoginItemSettings().openAtLogin) app.setLoginItemSettings({ openAtLogin: false });
}
function startupAction() { return config.settings.startupAction || 'panel'; }
function setStartupAction(a) { config.settings.startupAction = a; saveConfig(); updateTrayMenu(); }
// na primeira vez que a versão instalada abre, já liga o "Iniciar com o Windows"
function firstRunAutostart() {
  if (!app.isPackaged) return;
  // a pasta do app mudou (PhoneBox -> Virtual Deck): se o "Iniciar com o Windows" estava ligado, aponta para o exe novo
  // (o exe mudou de nome; o registro antigo, que apontava para PhoneBox.exe, é trocado pelo novo)
  try {
    if (config.settings.autostartConfigured && config.settings.autostartWanted !== false && !autostartOn()) setAutostart(true);
  } catch {}
  if (config.settings.autostartConfigured) return;
  setAutostart(true);
  config.settings.autostartConfigured = true;
  saveConfig();
}

// apaga os atalhos "PhoneBox Painel" das versões anteriores (agora o atalho é o próprio "PhoneBox")
function removeOldShortcuts() {
  for (const p of [
    path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'PhoneBox Painel.lnk'),
    path.join(app.getPath('desktop'), 'PhoneBox Painel.lnk'),
    // o app passou a se chamar Virtual Deck
    path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'PhoneBox.lnk'),
    path.join(app.getPath('desktop'), 'PhoneBox.lnk')
  ]) { try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch {} }
}

app.on('before-quit', () => island.stop()); // fecha o vigia de tela cheia da ilha

// abrir o app de novo (menu Iniciar, atalho) só traz a janela do PhoneBox para a frente
app.on('second-instance', () => phonebox.openApp());
app.whenReady().then(() => {
  app.setAppUserModelId('local.phonebox.app');
  config = loadConfig();
  saveConfig();
  startKeySender();
  phonebox.init({ getConfig: () => config, saveConfig, onVisibility: () => updateTrayMenu(), onRotina: () => openRotina(),
    ilhaMenu: () => [{ label: '🏝  Ilha: lugar e monitor', submenu: ilhaMenuItens(true) }] });
  createDeck();
  firstRunAutostart();
  phonebox.keepAlive();
  removeOldShortcuts();
  const atStartup = process.argv.includes(STARTUP_FLAG);
  // o PhoneBox abre sempre, menos quando o PC liga e a opção é "só em segundo plano"
  if (!(atStartup && startupAction() === 'background')) phonebox.openApp();
  // deck flutuante de botões: extra, só volta se você tinha deixado ligado
  if (config.settings.deckVisible) {
    if (config.settings.view === 'phonebox') phonebox.show();
    else deckWin.once('ready-to-show', () => deckWin.showInactive());
  }
  tasks.start({ getConfig: () => config });
  battery.start();
  weather.start();
  rotina.start({ getConfig: () => config, saveConfig });
  island.start({
    hidden: config.settings.ilhaOculta === true,
    place: () => ilhaLugar(),
    extra: () => rotina.resumo(),
    handlers: {
      'island:bebi': () => rotina.bebi(1),
      'island:foco': (cmd, min) => rotina.focoCmd(cmd, min),
      'island:lembrete': (op, a, b) => op === 'add' ? rotina.addLembrete(a, b) : rotina.delLembrete(a),
      'island:rotina': () => openRotina(),
      // botão direito na ilha (ou no ⚙ dela): lugar, monitor, rotina, esconder
      'island:menu': () => Menu.buildFromTemplate([
        ...ilhaMenuItens(false),
        { type: 'separator' },
        { label: 'Configurar água, olhos e lembretes…', click: openRotina },
        { label: '🔄  Reiniciar a ilha', click: mostrarIlha },
        { label: 'Esconder a ilha', click: esconderIlha }
      ]).popup({ window: island.window() || undefined })
    }
  });
  tray = new Tray(nativeImage.createFromPath(phonebox.appIcon()).resize({ width: 16, height: 16 }));
  tray.setToolTip('Virtual Deck');
  tray.on('click', () => phonebox.openApp());
  updateTrayMenu();
  // monitor ligado/desligado: a lista de monitores da ilha no menu acompanha
  screen.on('display-added', updateTrayMenu);
  screen.on('display-removed', updateTrayMenu);
  registerShortcut();
  screen.on('display-removed', () => {
    const size = deckSize();
    config.settings.position = null;
    deckWin.setPosition(...Object.values(initialPosition(size)));
  });
});
app.on('window-all-closed', (e) => { /* continua na bandeja */ });
app.on('before-quit', () => { app.isQuitting = true; });
app.on('will-quit', () => { globalShortcut.unregisterAll(); try { keySender && keySender.kill(); } catch {} });
