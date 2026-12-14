// Rotina do Virtual Deck (ideias do Bugio, feitas do nosso jeito): lembrete de água com contador de copos,
// descanso dos olhos (20-20-20) e alongamento, e lembretes com hora marcada. Os avisos aparecem na ilha.
// Tudo fica em config.settings.rotina; o painel recebe os pushes "agua" e "lembretes".
const { net } = require('electron');
const island = require('./island');

let getConfig, saveConfig, timer = null;
const PUSH = 'http://127.0.0.1:8765/api/push/';

const DEFAULT = {
  agua: { on: true, meta: 8, ml: 250, cadaMin: 60, copos: 0, dia: '', ultimo: 0 },
  olhos: { on: true, cadaMin: 20, alongarMin: 120, ultimoOlhos: 0, ultimoAlongar: 0 },
  silencio: { de: 22, ate: 8 },
  lembretes: [] // { id, texto, quando (ms), feito }
};

// Completa o que faltar sem trocar os objetos (quem já tem uma referência continua vendo as mudanças).
function R() {
  const s = getConfig().settings;
  const r = s.rotina || (s.rotina = {});
  for (const k of ['agua', 'olhos', 'silencio']) {
    if (!r[k] || typeof r[k] !== 'object') r[k] = {};
    for (const [kk, v] of Object.entries(DEFAULT[k])) if (r[k][kk] === undefined) r[k][kk] = v;
  }
  if (!Array.isArray(r.lembretes)) r.lembretes = [];
  return r;
}

const hoje = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD na hora local
function quieto(r) {
  const h = new Date().getHours(), { de, ate } = r.silencio;
  return de > ate ? (h >= de || h < ate) : (h >= de && h < ate);
}

async function push(key, body) {
  try { await net.fetch(PUSH + key, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch {}
}
function pushAll() {
  try { island.refresh(); } catch {}
  const r = R(), a = r.agua;
  const faltam = Math.max(0, a.meta - a.copos);
  push('agua', {
    title: 'Água', value: String(a.copos), unit: `de ${a.meta} copos`,
    sub: faltam ? `faltam ${((faltam * a.ml) / 1000).toLocaleString('pt-BR')} L` : 'meta do dia batida 🎉',
    level: faltam ? 'ok' : 'ok'
  });
  const prox = r.lembretes.filter(l => !l.feito).sort((x, y) => x.quando - y.quando);
  push('lembretes', {
    title: 'Lembretes', value: String(prox.length), unit: prox.length === 1 ? 'lembrete' : 'lembretes',
    sub: prox[0] ? `${prox[0].texto} · ${quandoTxt(prox[0].quando)}` : 'nada marcado', level: 'ok',
    items: prox.slice(0, 12).map(l => ({ label: l.texto, value: quandoTxt(l.quando), ...(l.quando < Date.now() ? { level: 'warn' } : {}) }))
  });
}
function quandoTxt(ms) {
  const d = new Date(ms), n = new Date();
  const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  if (d.toDateString() === n.toDateString()) return 'hoje ' + hm;
  const am = new Date(n); am.setDate(n.getDate() + 1);
  if (d.toDateString() === am.toDateString()) return 'amanhã ' + hm;
  return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + hm;
}

// ---------- água ----------
function bebi(n = 1) {
  const a = R().agua;
  if (a.dia !== hoje()) { a.dia = hoje(); a.copos = 0; }
  a.copos = Math.max(0, a.copos + n);
  a.ultimo = Date.now();
  saveConfig(); pushAll();
  return a;
}
function avisoAgua(r) {
  const a = r.agua, faltam = Math.max(0, a.meta - a.copos);
  island.notify({
    id: 'agua', icon: '💧', title: 'Hora de beber água',
    text: `${a.copos} de ${a.meta} copos hoje · faltam ${((faltam * a.ml) / 1000).toLocaleString('pt-BR')} L`,
    actions: [{ id: 'depois', label: 'Depois' }, { id: 'bebi', label: 'Bebi', primary: true }],
    timeoutSec: 120,
    onAction: (id) => { if (id === 'bebi') bebi(1); else { a.ultimo = Date.now() - (a.cadaMin - 15) * 60000; saveConfig(); } } // "depois" = de novo em 15 min
  });
}

// ---------- olhos e alongamento ----------
function avisoOlhos(r, alongar) {
  const o = r.olhos;
  island.notify(alongar ? {
    id: 'alongar', icon: '🧘', title: 'Hora de alongar', text: 'Levante, estique as costas e o pescoço por 1 minuto.',
    actions: [{ id: 'ok', label: 'Feito', primary: true }], timeoutSec: 90,
    onAction: () => { o.ultimoAlongar = Date.now(); saveConfig(); }
  } : {
    id: 'olhos', icon: '👀', title: 'Descanse os olhos', text: 'Olhe para algo a uns 6 metros por 20 segundos.',
    actions: [{ id: 'ok', label: 'Feito', primary: true }], timeoutSec: 40,
    onAction: () => { o.ultimoOlhos = Date.now(); saveConfig(); }
  });
}

// ---------- lembretes ----------
function avisoLembrete(l) {
  island.notify({
    id: 'lembrete-' + l.id, icon: '⏰', title: l.texto,
    text: 'Agora · você marcou para ' + quandoTxt(l.quando).replace(/^hoje /, ''),
    actions: [{ id: 'adiar', label: 'Adiar 10 min' }, { id: 'feito', label: 'Feito', primary: true }],
    timeoutSec: 300,
    onAction: (id) => {
      if (id === 'feito') l.feito = true;
      else l.quando = Date.now() + 10 * 60000; // adiar ou sem resposta: volta em 10 min
      l.avisado = false;
      saveConfig(); pushAll();
    }
  });
}
function addLembrete(texto, quando) {
  texto = String(texto || '').trim();
  if (!texto || !Number.isFinite(Number(quando))) return null; // sem texto ou hora inválida: não cria
  const r = R();
  const l = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), texto: String(texto).slice(0, 200), quando: Number(quando), feito: false };
  r.lembretes.push(l);
  r.lembretes = r.lembretes.filter(x => !x.feito || Date.now() - x.quando < 7 * 86400000); // limpa feitos antigos
  saveConfig(); pushAll();
  return l;
}
function delLembrete(id) { const r = R(); r.lembretes = r.lembretes.filter(l => l.id !== id); saveConfig(); pushAll(); }

// ---------- relógio da rotina (a cada 30 s) ----------
function tick() {
  const r = R(), now = Date.now();
  if (r.agua.dia !== hoje()) { r.agua.dia = hoje(); r.agua.copos = 0; saveConfig(); pushAll(); }
  // lembretes tocam a qualquer hora (você marcou)
  for (const l of r.lembretes) if (!l.feito && l.quando <= now && !island.isShowing('lembrete-' + l.id)) avisoLembrete(l);
  const a = r.agua;
  if (quieto(r)) { // no silêncio os intervalos recomeçam: o primeiro aviso vem um intervalo depois que ele acaba
    a.ultimo = now; r.olhos.ultimoOlhos = now; r.olhos.ultimoAlongar = now;
    return;
  }
  if (a.on && a.copos < a.meta && now - (a.ultimo || 0) >= a.cadaMin * 60000 && !island.isShowing('agua')) {
    if (!a.ultimo) { a.ultimo = now; saveConfig(); } // primeiro aviso só depois de um intervalo
    else avisoAgua(r);
  }
  const o = r.olhos;
  if (o.on) {
    if (!o.ultimoOlhos) { o.ultimoOlhos = now; o.ultimoAlongar = now; saveConfig(); }
    else if (o.alongarMin && now - o.ultimoAlongar >= o.alongarMin * 60000 && !island.isShowing('alongar')) { o.ultimoAlongar = now; o.ultimoOlhos = now; saveConfig(); avisoOlhos(r, true); }
    else if (o.cadaMin && now - o.ultimoOlhos >= o.cadaMin * 60000 && !island.isShowing('olhos')) { o.ultimoOlhos = now; saveConfig(); avisoOlhos(r, false); }
  }
}

// ---------- foco (timer da ilha) ----------
const foco = { duracaoMin: 25, fimEm: 0, restanteMs: 25 * 60000, rodando: false };
function focoCmd(cmd, min) {
  const now = Date.now();
  if (cmd === 'duracao' && !foco.rodando) { foco.duracaoMin = Math.max(1, Math.min(180, Number(min) || 25)); foco.restanteMs = foco.duracaoMin * 60000; }
  if (cmd === 'comecar' && !foco.rodando) { foco.fimEm = now + foco.restanteMs; foco.rodando = true; }
  if (cmd === 'pausar' && foco.rodando) { foco.restanteMs = Math.max(0, foco.fimEm - now); foco.rodando = false; }
  if (cmd === 'zerar') { foco.rodando = false; foco.restanteMs = foco.duracaoMin * 60000; }
  island.refresh();
  return resumo();
}
function checaFoco() {
  if (!foco.rodando || Date.now() < foco.fimEm) return;
  foco.rodando = false; foco.restanteMs = foco.duracaoMin * 60000;
  island.notify({ id: 'foco-fim', icon: '🎯', title: 'Foco concluído!', text: `${foco.duracaoMin} minutos de foco. Hora de uma pausa.`,
    actions: [{ id: 'ok', label: 'Beleza', primary: true }], timeoutSec: 60 });
}

/** O que a ilha mostra (água, lembretes, foco, silêncio). */
function resumo() {
  const r = R(), a = r.agua, now = Date.now();
  return {
    agua: { copos: a.copos, meta: a.meta, ml: a.ml, on: a.on },
    lembretes: r.lembretes.filter(l => !l.feito).sort((x, y) => x.quando - y.quando).slice(0, 6).map(l => ({ id: l.id, texto: l.texto, quando: l.quando })),
    foco: { duracaoMin: foco.duracaoMin, rodando: foco.rodando, restanteMs: foco.rodando ? Math.max(0, foco.fimEm - now) : foco.restanteMs },
    quieto: quieto(r)
  };
}

function start(opts) {
  getConfig = opts.getConfig; saveConfig = opts.saveConfig;
  R(); saveConfig();
  clearInterval(timer);
  timer = setInterval(tick, 30000);
  setInterval(checaFoco, 1000);
  setTimeout(() => { pushAll(); tick(); }, 12000);
}

function get() { return R(); }
function set(patch) {
  const r = R();
  for (const k of ['agua', 'olhos', 'silencio']) if (patch[k]) Object.assign(r[k], patch[k]);
  saveConfig(); pushAll();
  return r;
}
function testar() {
  island.notify({ id: 'teste', icon: '✨', title: 'Oi! Eu sou a ilha do Virtual Deck', text: 'É aqui que aparecem água, olhos, foco e lembretes.',
    actions: [{ id: 'ok', label: 'Legal', primary: true }], timeoutSec: 20 });
}

module.exports = { start, get, set, bebi, addLembrete, delLembrete, testar, pushAll, tick, resumo, focoCmd };
