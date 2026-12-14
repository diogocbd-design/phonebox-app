// Desenha a ilha: entalhe recolhido (hora) e painel aberto com páginas. Os dados do PC, música, clima e
// tarefas vêm do painel local (127.0.0.1:8765); água, foco e lembretes vêm do app (window.deck).
const $ = (id) => document.getElementById(id);
const API = 'http://127.0.0.1:8765';
const PAGINAS = [
  ['painel', '▦', 'Painel'], ['agua', '💧', 'Água'], ['foco', '◎', 'Foco'],
  ['lembretes', '⏰', 'Lembretes'], ['musica', '♫', 'Música'], ['clima', '⛅', 'Clima']
];
let st = { mode: 'pill', page: 'painel', alert: null, agua: {}, lembretes: [], foco: {}, quieto: false };
let pc = null, media = null, clima = null, tarefas = null;

const hhmm = (d = new Date()) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const mmss = (ms) => { const s = Math.ceil(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const quando = (ms) => {
  const d = new Date(ms), n = new Date(), am = new Date(n); am.setDate(n.getDate() + 1);
  return (d.toDateString() === n.toDateString() ? '' : d.toDateString() === am.toDateString() ? 'amanhã ' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ') + hhmm(d);
};

// ---------- abas e páginas ----------
$('abas').replaceChildren(...PAGINAS.map(([id, ic, nome]) => {
  const b = document.createElement('button');
  b.dataset.p = id; b.title = nome;
  b.innerHTML = `${ic}<span>${nome}</span>`;
  b.onclick = () => irPara(id);
  return b;
}));
$('pontos').replaceChildren(...PAGINAS.map(() => document.createElement('i')));
function irPara(p) { st.page = p; window.deck.islandPage(p); desenha(); }

$('pill').onclick = () => window.deck.islandOpen(st.page);
$('pill').addEventListener('mouseenter', () => window.deck.islandMouse(true));
$('pill').addEventListener('mouseleave', () => window.deck.islandMouse(false));
$('bFechar').onclick = () => window.deck.islandClose();
$('bRotina').onclick = () => window.deck.islandRotina();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.deck.islandClose(); });
// roda do mouse troca de página
let rodaTrava = 0;
$('painel').addEventListener('wheel', (e) => {
  if (st.alert || Date.now() < rodaTrava || e.target.closest('ul')) return;
  const i = PAGINAS.findIndex(p => p[0] === st.page), n = (i + (e.deltaY > 0 ? 1 : -1) + PAGINAS.length) % PAGINAS.length;
  rodaTrava = Date.now() + 350; irPara(PAGINAS[n][0]);
}, { passive: true });

// água
$('aBebi').onclick = () => window.deck.islandBebi();
// foco
$('fDur').replaceChildren(...[15, 25, 50, 90].map((m) => {
  const b = document.createElement('button'); b.textContent = m + ' min'; b.dataset.m = m;
  b.onclick = () => window.deck.islandFoco('duracao', m); return b;
}));
$('fGo').onclick = () => window.deck.islandFoco(st.foco.rodando ? 'pausar' : 'comecar');
$('fZera').onclick = () => window.deck.islandFoco('zerar');
// lembretes
$('lQ').onchange = () => { $('lH').hidden = $('lQ').value !== 'h'; if (!$('lH').hidden) $('lH').focus(); };
$('lForm').onsubmit = (e) => {
  e.preventDefault();
  const tx = $('lTx').value.trim(); if (!tx) return;
  let q;
  if ($('lQ').value === 'h') {
    const [h, m] = ($('lH').value || '').split(':').map(Number); if (isNaN(h)) return;
    const d = new Date(); d.setHours(h, m || 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); q = d.getTime();
  } else q = Date.now() + Number($('lQ').value) * 60000;
  window.deck.islandLembrete('add', tx, q);
  $('lTx').value = '';
};
// música
const midia = (a) => fetch(API + '/api/media/' + a, { method: 'POST' }).then(() => setTimeout(lerMidia, 400)).catch(() => {});
$('mPrev').onclick = () => midia('prev'); $('mPlay').onclick = () => midia('playpause'); $('mNext').onclick = () => midia('next');

// ---------- desenho ----------
function desenha() {
  const il = $('ilha');
  il.className = 'ilha ' + st.mode + (st.alert ? ' alerta' : '') + (st.quieto ? ' quieto' : '');
  $('hora').textContent = hhmm();
  const a = st.agua || {}, f = st.foco || {};
  $('mini').textContent = f.rodando ? '◎ ' + mmss(f.restanteMs) : (a.on ? `💧 ${a.copos}/${a.meta}` : '');

  const pg = st.alert ? st.alert.page : st.page;
  const def = PAGINAS.find(p => p[0] === pg) || PAGINAS[0];
  $('titulo').textContent = st.alert ? 'Aviso' : def[2];
  document.querySelectorAll('.pagina').forEach(s => s.classList.toggle('on', s.dataset.p === pg && !st.alert));
  document.querySelectorAll('#abas button').forEach(b => b.classList.toggle('on', b.dataset.p === pg));
  [...$('pontos').children].forEach((i, k) => i.classList.toggle('on', PAGINAS[k][0] === pg));

  // aviso
  const av = $('aviso');
  av.hidden = !st.alert;
  if (st.alert) {
    $('avIco').textContent = st.alert.icon || '✨'; $('avT').textContent = st.alert.title || ''; $('avX').textContent = st.alert.text || '';
    $('avB').replaceChildren(...(st.alert.actions || []).map((x) => {
      const b = document.createElement('button'); b.textContent = x.label; if (x.primary) b.className = 'pri';
      b.onclick = () => window.deck.islandAction(st.alert.id, x.id); return b;
    }));
  }

  // painel
  const pctFmt = (v) => v == null ? '–' : Math.round(v) + '%';
  if (pc) {
    $('pcCpu').textContent = pctFmt(pc.cpu); $('pcCpuB').style.width = (pc.cpu || 0) + '%';
    const ram = pc.ramTotalGb ? (pc.ramUsedGb / pc.ramTotalGb) * 100 : null;
    $('pcRam').textContent = ram == null ? '–' : `${pc.ramUsedGb.toFixed(1)} / ${Math.round(pc.ramTotalGb)} GB`; $('pcRamB').style.width = (ram || 0) + '%';
    const g = pc.gpu; $('pcGpu').textContent = g ? `${Math.round(g.util)}% · ${Math.round(g.temp)}°C` : '–'; $('pcGpuB').style.width = (g ? g.util : 0) + '%';
  }
  $('pFoco').textContent = mmss(f.restanteMs || 0); $('pFocoS').textContent = f.rodando ? 'Focando…' : 'Parado';
  $('pAgua').textContent = a.on ? `${a.copos} de ${a.meta}` : 'desligado';
  $('pTar').textContent = tarefas ? `${tarefas.value} ${tarefas.unit || ''}` : '–';
  $('pLem').textContent = st.lembretes[0] ? `${st.lembretes[0].texto} · ${quando(st.lembretes[0].quando)}` : 'nada marcado';
  $('pClima').textContent = clima ? `${clima.atual.temp}° ${clima.atual.desc}` : '–';

  // água
  $('aN').textContent = a.copos ?? 0;
  const faltam = Math.max(0, (a.meta || 8) - (a.copos || 0));
  $('aS').textContent = `de ${a.meta || 8} copos · ${faltam ? 'faltam ' + ((faltam * (a.ml || 250)) / 1000).toLocaleString('pt-BR') + ' L' : 'meta batida 🎉'}`;
  $('aCopos').replaceChildren(...Array.from({ length: a.meta || 8 }, (_, k) => Object.assign(document.createElement('i'), { className: 'copo' + (k < a.copos ? ' cheio' : '') })));

  // foco
  const total = (f.duracaoMin || 25) * 60000, rest = f.restanteMs ?? total;
  $('fTxt').textContent = mmss(rest);
  $('fAnel').style.strokeDashoffset = String(326.7 * (1 - rest / total));
  $('fGo').textContent = f.rodando ? 'Pausar' : (rest < total ? 'Continuar' : 'Começar');
  document.querySelectorAll('#fDur button').forEach(b => { b.classList.toggle('on', Number(b.dataset.m) === f.duracaoMin); b.disabled = !!f.rodando; });

  // lembretes
  $('lList').replaceChildren(...(st.lembretes.length ? st.lembretes.map((l) => {
    const li = document.createElement('li');
    li.append(Object.assign(document.createElement('span'), { textContent: '⏰' }), Object.assign(document.createElement('span'), { textContent: l.texto, className: 'corta' }),
      Object.assign(document.createElement('span'), { textContent: quando(l.quando), className: 'q' }));
    const x = document.createElement('button'); x.textContent = '✕'; x.title = 'Apagar'; x.onclick = () => window.deck.islandLembrete('del', l.id);
    li.append(x); return li;
  }) : [Object.assign(document.createElement('li'), { textContent: 'Nenhum lembrete. Escreva abaixo e escolha quando.', className: 'vazio' })]));

  // música
  if (media && media.title) {
    $('mT').textContent = media.title; $('mA').textContent = [media.artist, media.app].filter(Boolean).join(' · ');
    $('mPlay').textContent = media.playing ? '⏸' : '▶';
  } else { $('mT').textContent = 'Nada tocando'; $('mA').textContent = 'Dê play em algum player do PC'; }

  // clima
  if (clima) {
    $('cIco').textContent = clima.atual.icone; $('cT').textContent = clima.atual.temp + '°';
    $('cD').textContent = `${clima.cidade} · ${clima.atual.desc} · máx ${clima.atual.max}° mín ${clima.atual.min}°`;
    $('cH').replaceChildren(...(clima.horas || []).slice(0, 5).map((h) => { const d = document.createElement('div'); d.className = 'h'; d.innerHTML = `${h.h}<i>${h.icone}</i>${h.temp}°`; return d; }));
  }
}

// ---------- dados ----------
window.deck.onIslandState((s) => { st = { ...st, ...s }; if (st.mode === 'open') lerTudo(); desenha(); });
async function j(u) { try { const r = await fetch(API + u, { cache: 'no-store' }); return r.ok ? r.json() : null; } catch { return null; } }
async function lerPc() { const s = await j('/api/state'); if (s && s.pc) pc = s.pc; }
async function lerMidia() {
  const m = await j('/api/media'); media = m && m.media;
  if (media && media.title) { const k = media.title + (media.artist || ''); if ($('mArt').dataset.k !== k) { $('mArt').dataset.k = k; $('mArt').src = API + '/api/art?t=' + Date.now(); } }
  else $('mArt').removeAttribute('src');
  desenha();
}
async function lerPush() {
  const c = await j('/api/push/clima'); if (c && c.data && c.data.atual) clima = c.data;
  const t = await j('/api/push/tarefas'); if (t && t.data) tarefas = t.data;
}
async function lerTudo() { await Promise.all([lerPc(), lerMidia(), lerPush()]); desenha(); }
setInterval(() => { if (st.mode === 'open') { lerPc().then(desenha); if (st.page === 'musica') lerMidia(); } else desenha(); }, 2000);
setInterval(() => { if (st.foco && st.foco.rodando) { st.foco.restanteMs = Math.max(0, st.foco.restanteMs - 1000); desenha(); } }, 1000);
setInterval(lerPush, 60000);
lerPush().then(desenha);
