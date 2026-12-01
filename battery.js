// Baterias dos dispositivos sem fio (mouse, teclado, fone...) dentro do PhoneBox.
// Quem lê as baterias é o BatteryHub (github.com/krisgfx9/Wireless-Device-Battery-Monitor, GPL-3.0),
// que vai junto no instalador. Rodamos "BatteryHub.exe --json" de tempos em tempos (ele lê e sai, sem ícone)
// e mandamos o resultado para o widget "Pushed value" do PhoneBox (estilo lista), na chave "baterias".
const { net } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const PUSH = 'http://127.0.0.1:8765/api/push/baterias';
const EVERY_MIN = 2;
let timer = null, busy = false;
let last = { ok: false, msg: 'ainda não lido', when: 0, devices: [] };

function exePath() {
  const cands = [
    path.join(process.resourcesPath || '', 'batteryhub', 'BatteryHub.exe'),           // junto do app
    path.join(__dirname, 'vendor', 'batteryhub', 'BatteryHub.exe'),                      // rodando do código
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'BatteryHub', 'BatteryHub.exe') // BatteryHub instalado
  ];
  return cands.find(p => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}

function readDevices() {
  return new Promise((resolve, reject) => {
    const exe = exePath();
    if (!exe) return reject(new Error('BatteryHub não encontrado'));
    execFile(exe, ['--json'], { windowsHide: true, timeout: 45000, maxBuffer: 1 << 20 }, (err, out) => {
      if (err && !out) return reject(err);
      const s = String(out), a = s.indexOf('['), b = s.lastIndexOf(']');
      try { resolve(JSON.parse(s.slice(a, b + 1))); } catch { reject(new Error('resposta do BatteryHub ilegível')); }
    });
  });
}

const levelOf = p => p < 0 ? undefined : p <= 15 ? 'error' : p <= 30 ? 'warn' : 'ok';

function toWidget(devs) {
  const pct = d => d.percent >= 0 ? d.percent : (d.lastPct >= 0 ? d.lastPct : -1);
  const on = devs.filter(d => d.connected !== false);
  const off = devs.filter(d => d.connected === false);
  const items = on.sort((a, b) => pct(a) - pct(b)).map(d => {
    const p = pct(d);
    let v = p >= 0 ? p + '%' : (d.level || '?');
    if (d.charging) v = '⚡ ' + v;
    else if (d.asleep) v += ' · dormindo';
    const it = { label: d.name, value: v };
    const l = d.charging ? 'ok' : levelOf(p);
    if (l && l !== 'ok') it.level = l;
    return it;
  });
  for (const d of off) items.push({ label: d.name, value: 'desligado' });
  const known = on.map(pct).filter(p => p >= 0);
  const low = known.length ? Math.min(...known) : -1;
  return {
    title: 'Baterias',
    value: low >= 0 ? String(low) : '—', unit: low >= 0 ? '%' : '',
    sub: on.length ? `${on.length} conectado(s)` : 'nenhum dispositivo ligado',
    level: levelOf(low) || 'ok',
    items
  };
}

// Mouses e fones somem da leitura quando dormem; guardamos o último valor por até 6 horas.
const KEEP_MS = 6 * 3600000;
const seenFile = () => path.join(require('electron').app.getPath('userData'), 'baterias-vistas.json');
const seen = new Map();
function loadSeen() { try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(seenFile(), 'utf8')))) seen.set(k, v); } catch {} }
function saveSeen() { try { fs.writeFileSync(seenFile(), JSON.stringify(Object.fromEntries(seen))); } catch {} }
function withSleeping(devs) {
  const now = Date.now();
  for (const d of devs) if (d.connected !== false && d.percent >= 0) seen.set(d.key, { d, at: now });
  saveSeen();
  const keys = new Set(devs.map(d => d.key));
  const out = devs.filter(d => !(d.connected === false && seen.has(d.key) && now - seen.get(d.key).at < KEEP_MS));
  for (const [k, { d, at }] of seen) {
    if (now - at > KEEP_MS) { seen.delete(k); continue; }
    if (!keys.has(k) || !out.some(x => x.key === k)) out.push({ ...d, percent: -1, lastPct: d.percent, asleep: true, charging: false, connected: true });
  }
  return out;
}

async function syncNow() {
  if (busy) return last;
  busy = true;
  try {
    const devs = withSleeping(await readDevices());
    const body = toWidget(devs);
    const r = await net.fetch(PUSH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error('PhoneBox respondeu ' + r.status);
    last = { ok: true, msg: body.items.map(i => `${i.label} ${i.value}`).join(' · ') || 'nenhum dispositivo', when: Date.now(), devices: devs };
  } catch (e) {
    last = { ok: false, msg: e.message, when: Date.now(), devices: last.devices };
  } finally { busy = false; }
  return last;
}

// O indicador na barra de tarefas ("🖱 73%") é o próprio BatteryHub aberto. Abrimos a cópia que vem
// junto com o PhoneBox, a não ser que algum BatteryHub já esteja rodando (ele guarda as opções no registro).
function ensureTaskbar() {
  const exe = exePath();
  if (!exe) return;
  execFile('tasklist', ['/FI', 'IMAGENAME eq BatteryHub.exe', '/NH'], { windowsHide: true }, (err, out) => {
    if (!err && /BatteryHub\.exe/i.test(String(out))) return;
    try {
      const { spawn } = require('child_process');
      spawn(exe, [], { detached: true, stdio: 'ignore', windowsHide: false, cwd: path.dirname(exe) }).unref();
    } catch (e) { console.error('não consegui abrir o BatteryHub', e); }
  });
}

function start() {
  clearInterval(timer);
  if (!exePath()) return;
  loadSeen();
  ensureTaskbar();
  setTimeout(syncNow, 10000); // dá tempo do PhoneBox subir
  timer = setInterval(syncNow, EVERY_MIN * 60000);
}

module.exports = { start, syncNow, status: () => last, exePath, toWidget };
