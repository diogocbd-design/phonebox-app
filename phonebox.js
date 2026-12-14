// Janela flutuante que mostra o painel do PhoneBox (http://127.0.0.1:8765/panel/).
// O PhoneBox é um programa separado (github.com/ersinkoc/phonebox, licença MIT); aqui só exibimos o painel dele.
const { BrowserWindow, WebContentsView, screen, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

const BAR = 30;
const PANEL_URL = 'http://127.0.0.1:8765/panel/';
const SETTINGS_URL = 'http://127.0.0.1:8765/';

let win = null, view = null;
let getConfig, saveConfig, onVisibility;

// Desde a 3.1.1 o agente roda direto da pasta de instalação do app (resources\phonebox\agent), sem cópia:
// copiar um exe de 180 MB a cada atualização falhava às vezes (arquivo travado/apagado no meio da cópia).
function agentExe() {
  const b = bundledDir();
  return b ? path.join(b, 'PhoneBoxAgent.exe') : path.join(process.env.LOCALAPPDATA || '', 'PhoneBox', 'app', 'PhoneBoxAgent.exe');
}
function isInstalled() { return fs.existsSync(agentExe()); }

function ping() {
  return new Promise((resolve) => {
    const req = http.get(PANEL_URL, { timeout: 1500 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

// O instalador do app leva o agente do PhoneBox (código aberto, licença MIT) compilado com a opção --no-tray:
// assim só existe um ícone na bandeja, o deste app. Na primeira execução de cada versão, essa cópia substitui
// o agente instalado em %LOCALAPPDATA%\PhoneBox\app (as configurações em %APPDATA%\PhoneBox são mantidas).
const MARKER = 'phonebox-app-build.txt';
function bundledDir() {
  const p = path.join(process.resourcesPath || '', 'phonebox', 'agent');
  return fs.existsSync(path.join(p, 'PhoneBoxAgent.exe')) ? p : null;
}
function readMarker(dir) { try { return fs.readFileSync(path.join(dir, MARKER), 'utf8').trim(); } catch { return ''; } }

function stopAgent() {
  return new Promise((resolve) => {
    const k = spawn('taskkill.exe', ['/IM', 'PhoneBoxAgent.exe', '/F'], { windowsHide: true, stdio: 'ignore' });
    k.on('exit', () => setTimeout(resolve, 800));
    k.on('error', () => resolve());
  });
}

async function installBundled() {
  const src = bundledDir();
  if (src) {
    // versão nova do agente junto com o app: fecha o que estiver rodando (de outra pasta ou versão) uma única vez
    const want = readMarker(src), s = getConfig().settings;
    if (want && s.agentBuild !== want) { await stopAgent(); s.agentBuild = want; saveConfig(); }
    return true;
  }
  if (!src) return isInstalled();
  const dest = path.dirname(agentExe());
  const want = readMarker(src);
  const size = (f) => { try { return fs.statSync(f).size; } catch { return -1; } };
  const exeOk = size(agentExe()) === size(path.join(src, 'PhoneBoxAgent.exe')); // cópia interrompida = refaz
  if (isInstalled() && exeOk && want && readMarker(dest) === want) return true;
  await stopAgent(); // o agente antigo (com ícone próprio) precisa fechar antes de ser trocado
  fs.mkdirSync(dest, { recursive: true });
  for (let i = 0; i < 5; i++) {
    try { fs.cpSync(src, dest, { recursive: true, force: true }); break; }
    catch (e) { if (i === 4) { console.error('não consegui atualizar o agente', e); return isInstalled(); } await new Promise(r => setTimeout(r, 1000)); }
  }
  return isInstalled();
}

// garante que o PhoneBox está rodando; instala (se veio junto) e abre o programa quando preciso
let ensuring = null, checkedBundle = false;
function ensureAgent() {
  if (!ensuring) ensuring = (async () => {
    if (!checkedBundle) { checkedBundle = true; await installBundled(); }
    if (await ping()) return true;
    if (!isInstalled()) await installBundled();
    if (!isInstalled()) return false;
    const exe = agentExe();
    spawn(exe, ['--no-tray'], { cwd: path.dirname(exe), detached: true, stdio: 'ignore' }).unref();
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 1000));
      if (await ping()) return true;
    }
    return false;
  })().finally(() => { ensuring = null; });
  return ensuring;
}

// mantém o PhoneBox sempre ligado enquanto o Deck Virtual estiver rodando
let watchdog = null;
function keepAlive() {
  clearInterval(watchdog);
  ensureAgent();
  watchdog = setInterval(() => ensureAgent(), 60000);
}

function bounds() {
  const s = getConfig().settings;
  const b = s.panelBounds;
  const displays = screen.getAllDisplays();
  if (b && displays.some(d => b.x >= d.workArea.x - 20 && b.y >= d.workArea.y - 20 && b.x + 60 <= d.workArea.x + d.workArea.width && b.y + 60 <= d.workArea.y + d.workArea.height)) return b;
  const primary = screen.getPrimaryDisplay();
  const target = displays.find(d => d.id !== primary.id) || primary;
  const wa = target.workArea;
  const w = Math.min(820, wa.width - 40), h = Math.min(480, wa.height - 40);
  return { x: Math.round(wa.x + (wa.width - w) / 2), y: Math.round(wa.y + (wa.height - h) / 2), width: w, height: h };
}

function layout() {
  if (!win || !view) return;
  const [w, h] = win.getContentSize();
  view.setBounds({ x: 1, y: BAR, width: Math.max(0, w - 2), height: Math.max(0, h - BAR - 1) });
}

function create() {
  const s = getConfig().settings;
  win = new BrowserWindow({
    ...bounds(), minWidth: 320, minHeight: 220,
    frame: false, transparent: false, backgroundColor: '#0d0f16', resizable: true, maximizable: false,
    fullscreenable: false, skipTaskbar: true, show: false,
    focusable: false, // tocar no painel não tira o foco do programa em que você está
    alwaysOnTop: !!s.alwaysOnTop, title: 'Virtual Deck — painel compacto',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true }
  });
  if (s.alwaysOnTop) win.setAlwaysOnTop(true, 'screen-saver');
  win.setOpacity(Math.min(1, Math.max(0.2, s.opacity || 1)));
  win.loadFile(path.join(__dirname, 'renderer', 'panel.html'));

  view = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true } });
  view.setBackgroundColor('#0d0f16');
  win.contentView.addChildView(view);
  // links externos abrem no navegador, não dentro do painel
  view.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  view.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('http://127.0.0.1:8765/')) { e.preventDefault(); shell.openExternal(url); } });
  view.webContents.on('did-fail-load', (_e, code, desc, url) => console.error('[phonebox] falha ao carregar', code, desc, url));
  layout();
  win.on('resize', layout);
  win.on('show', layout);

  let t;
  const remember = () => { clearTimeout(t); t = setTimeout(() => { if (!win) return; const c = getConfig(); c.settings.panelBounds = win.getBounds(); saveConfig(); }, 400); };
  win.on('moved', remember);
  win.on('resized', remember);
  win.on('closed', () => { win = null; view = null; });
}

async function loadPanel() {
  if (!view) return;
  const ok = await ensureAgent();
  if (!view) return;
  if (ok) {
    view.webContents.loadURL(PANEL_URL);
    status('');
  } else {
    view.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      `<body style="background:#0d0f16;color:#cfd3e4;font:14px Segoe UI;display:grid;place-items:center;height:100vh;margin:0;text-align:center">
      <div>${isInstalled() ? 'O painel não respondeu.<br>Tente recarregar (↻).' : 'O PhoneBox não está instalado.'}</div></body>`));
  }
}

function status(text) { if (win) win.webContents.send('panel:status', text); }

async function show() {
  if (!win) { create(); await new Promise(r => win.webContents.once('did-finish-load', r)); loadPanel(); }
  win.showInactive();
  onVisibility && onVisibility();
}
function hide() { if (win) win.hide(); onVisibility && onVisibility(); }
function isVisible() { return !!(win && win.isVisible()); }
function reload() { loadPanel(); }
function applySettings() {
  if (!win) return;
  const s = getConfig().settings;
  win.setAlwaysOnTop(!!s.alwaysOnTop, 'screen-saver');
  win.setOpacity(Math.min(1, Math.max(0.2, s.opacity || 1)));
}

// ---------- "PhoneBox Painel": janela normal de aplicativo, com ícone próprio na barra de tarefas ----------
const APP_FLAG = '--phonebox-app';
let appWin = null;

function appIcon() {
  // empacotado: o ícone fica fora do app.asar para o Windows conseguir ler
  const packed = path.join(process.resourcesPath || '', 'phonebox.ico');
  return fs.existsSync(packed) ? packed : path.join(__dirname, 'assets', 'phonebox.ico');
}

function appBounds() {
  const b = getConfig().settings.appBounds;
  const displays = screen.getAllDisplays();
  if (b && displays.some(d => b.x >= d.workArea.x - 20 && b.y >= d.workArea.y - 20 && b.x + 60 <= d.workArea.x + d.workArea.width && b.y + 60 <= d.workArea.y + d.workArea.height)) return b;
  const wa = screen.getPrimaryDisplay().workArea;
  const w = Math.min(1100, wa.width - 80), h = Math.min(680, wa.height - 80);
  return { x: Math.round(wa.x + (wa.width - w) / 2), y: Math.round(wa.y + (wa.height - h) / 2), width: w, height: h };
}

async function openApp() {
  if (appWin && !appWin.isDestroyed()) {
    if (appWin.isMinimized()) appWin.restore();
    appWin.show(); appWin.focus();
    return;
  }
  const s = getConfig().settings;
  appWin = new BrowserWindow({
    ...appBounds(), minWidth: 360, minHeight: 240,
    title: 'Virtual Deck', icon: appIcon(), backgroundColor: '#0d0f16', autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, sandbox: true }
  });
  if (s.appMaximized) appWin.maximize();
  appWin.setMenu(null);
  appWin.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1:8765/#vd-personalizar')) openSettings(); // o botão ✏️ abaixo
    else shell.openExternal(url);
    return { action: 'deny' };
  });
  // botão ✏️ discreto no canto do painel, que abre a personalização
  appWin.webContents.on('did-finish-load', () => {
    if (!appWin.webContents.getURL().startsWith(PANEL_URL)) return;
    appWin.webContents.executeJavaScript(`(() => {
      if (document.getElementById('vd-edit')) return;
      const b = document.createElement('button');
      b.id = 'vd-edit'; b.title = 'Personalizar páginas e blocos (F2)'; b.textContent = '✏️';
      b.style.cssText = 'position:fixed;right:8px;top:6px;z-index:99999;width:34px;height:34px;border-radius:50%;border:1px solid rgba(255,255,255,.15);background:rgba(20,24,32,.75);font-size:15px;cursor:pointer;opacity:.45;transition:opacity .2s';
      b.onmouseenter = () => b.style.opacity = '1'; b.onmouseleave = () => b.style.opacity = '.45';
      b.onclick = (e) => { e.stopPropagation(); window.open('http://127.0.0.1:8765/#vd-personalizar'); };
      document.body.appendChild(b);
    })()`).catch(() => {});
  });
  appWin.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('http://127.0.0.1:8765/')) { e.preventDefault(); shell.openExternal(url); } });
  appWin.webContents.on('page-title-updated', (e) => e.preventDefault());
  appWin.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r'))) loadInto(appWin.webContents);
    if (input.type === 'keyDown' && input.key === 'F11') appWin.setFullScreen(!appWin.isFullScreen());
    if (input.type === 'keyDown' && (input.key === 'F2' || (input.control && input.key === ','))) openSettings();
  });
  // botão direito em qualquer lugar do painel: personalizar, recarregar, tela cheia
  appWin.webContents.on('context-menu', () => {
    Menu.buildFromTemplate([
      { label: '✏️  Personalizar páginas e blocos…', accelerator: 'F2', click: () => openSettings() },
      { label: '💧  Rotina: água, olhos, lembretes e Área de Trabalho…', click: () => onRotina() },
      ...ilhaMenu(),
      { type: 'separator' },
      { label: 'Recarregar', accelerator: 'F5', click: () => loadInto(appWin.webContents) },
      { label: 'Tela cheia', accelerator: 'F11', click: () => appWin.setFullScreen(!appWin.isFullScreen()) }
    ]).popup({ window: appWin });
  });
  let t;
  const remember = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (!appWin || appWin.isDestroyed()) return;
      const c = getConfig();
      c.settings.appMaximized = appWin.isMaximized();
      if (!appWin.isMaximized() && !appWin.isMinimized() && !appWin.isFullScreen()) c.settings.appBounds = appWin.getBounds();
      saveConfig();
    }, 400);
  };
  ['moved', 'resized', 'maximize', 'unmaximize'].forEach(ev => appWin.on(ev, remember));
  appWin.on('closed', () => { appWin = null; });
  appWin.on('page-title-updated', (e) => e.preventDefault()); // a página do painel se chama "PhoneBox"; a janela fica "Virtual Deck"
  appWin.once('ready-to-show', () => appWin.show());
  appWin.loadURL(loadingPage('Abrindo o Virtual Deck…'));
  loadInto(appWin.webContents);
}

// ---------- Personalizar: a tela de configurações do painel numa janela própria do app ----------
let setWin = null;
async function openSettings() {
  if (setWin && !setWin.isDestroyed()) { if (setWin.isMinimized()) setWin.restore(); setWin.show(); setWin.focus(); return; }
  const wa = screen.getPrimaryDisplay().workArea;
  const w = Math.min(1200, wa.width - 60), h = Math.min(860, wa.height - 60);
  setWin = new BrowserWindow({
    x: Math.round(wa.x + (wa.width - w) / 2), y: Math.round(wa.y + (wa.height - h) / 2), width: w, height: h,
    minWidth: 520, minHeight: 400, title: 'Virtual Deck — Personalizar', icon: appIcon(), backgroundColor: '#0d0f16',
    autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true }
  });
  setWin.setMenu(null);
  setWin.on('page-title-updated', (e) => e.preventDefault());
  setWin.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  setWin.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('http://127.0.0.1:8765/')) { e.preventDefault(); shell.openExternal(url); } });
  setWin.on('closed', () => { setWin = null; if (appWin && !appWin.isDestroyed()) loadInto(appWin.webContents); }); // mostra as mudanças
  setWin.loadURL(loadingPage('Abrindo a personalização…'));
  if (await ensureAgent()) { if (setWin && !setWin.isDestroyed()) setWin.loadURL(SETTINGS_URL); }
}

function reloadApp() {
  if (appWin && !appWin.isDestroyed()) loadInto(appWin.webContents);
  if (view) loadPanel();
}

function toggleApp() {
  if (appWin && !appWin.isDestroyed() && appWin.isVisible() && !appWin.isMinimized()) appWin.minimize();
  else openApp();
}

function loadingPage(msg) {
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(
    `<title>Virtual Deck</title><body style="background:#0d0f16;color:#cfd3e4;font:15px Segoe UI;display:grid;place-items:center;height:100vh;margin:0;text-align:center"><div>${msg}</div></body>`);
}

async function loadInto(wc) {
  const ok = await ensureAgent();
  if (wc.isDestroyed()) return;
  if (ok) wc.loadURL(PANEL_URL);
  else wc.loadURL(loadingPage(isInstalled() ? 'O painel não respondeu.<br>Aperte F5 para tentar de novo.' : 'O PhoneBox não está instalado.'));
}

let onRotina = () => {}, ilhaMenu = () => [];
function init(opts) { getConfig = opts.getConfig; saveConfig = opts.saveConfig; onVisibility = opts.onVisibility; onRotina = opts.onRotina || onRotina; ilhaMenu = opts.ilhaMenu || ilhaMenu; }

module.exports = { init, show, hide, isVisible, reload, applySettings, isInstalled, openApp, toggleApp, reloadApp, keepAlive, ensureAgent, stopAgent, appIcon, openSettings, APP_FLAG, SETTINGS_URL, window: () => win };
