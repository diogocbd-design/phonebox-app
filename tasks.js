// Sincroniza as Tarefas do Google com o PhoneBox.
// Um script do Google Apps Script na conta do usuário publica as tarefas pendentes em JSON (protegido por chave);
// aqui buscamos esse JSON de tempos em tempos e enviamos para o widget "Pushed value" do PhoneBox (estilo lista).
const { net } = require('electron');

const PUSH = 'http://127.0.0.1:8765/api/push/';
let timer = null, getConfig, lastResult = { ok: false, msg: 'ainda não sincronizado', when: 0, count: 0 };

function slug(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lista';
}

function dayDiff(iso) {
  // o Google guarda o prazo como meia-noite UTC do dia escolhido
  const d = new Date(iso);
  const due = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due - today) / 86400000);
}

function dueLabel(iso) {
  if (!iso) return { value: '', level: undefined, rank: 1e9 };
  const n = dayDiff(iso);
  const d = new Date(iso);
  const dm = String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0');
  if (n < -1) return { value: `há ${-n} dias`, level: 'error', rank: n };
  if (n === -1) return { value: 'ontem', level: 'error', rank: n };
  if (n === 0) return { value: 'hoje', level: 'warn', rank: n };
  if (n === 1) return { value: 'amanhã', level: undefined, rank: n };
  return { value: dm, level: undefined, rank: n };
}

function toItems(tasks) {
  return tasks
    .filter(t => !t.pai) // só as tarefas principais; subtarefas ficam de fora para caber no painel
    .map((t, i) => ({ t, d: dueLabel(t.prazo), i }))
    .sort((a, b) => (a.d.rank - b.d.rank) || (a.i - b.i))
    .map(({ t, d }) => {
      const it = { label: t.titulo };
      if (d.value) it.value = d.value;
      if (d.level) it.level = d.level;
      return it;
    });
}

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
function agendaWidget(evs) {
  const now = new Date();
  const hoje = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const items = evs.filter(e => new Date(e.fim) > now).slice(0, 12).map(e => {
    const d = new Date(e.inicio);
    const dia = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - hoje) / 86400000);
    const quando = dia <= 0 ? 'hoje' : dia === 1 ? 'amanhã' : DIAS[d.getDay()] + ' ' + String(d.getDate()).padStart(2, '0');
    const hora = e.diaInteiro ? '' : ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const it = { label: e.titulo || '(sem título)', value: quando + hora };
    if (dia <= 0) it.level = 'warn';
    return it;
  });
  const n = items.filter(i => i.level).length;
  return { title: 'Agenda', value: String(n), unit: n === 1 ? 'evento hoje' : 'eventos hoje', sub: items[0] ? `${items[0].label} · ${items[0].value}` : 'nada marcado', level: 'ok', items };
}

function fmt(n) {
  n = Number(n) || 0;
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',') + ' mi';
  if (n >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace('.', ',') + ' mil';
  return n.toLocaleString('pt-BR');
}
function youtubeWidget(y) {
  return {
    title: y.canal || 'YouTube', value: fmt(y.inscritos), unit: 'inscritos',
    sub: `${fmt(y.views)} visualizações · ${fmt(y.videos)} vídeos`, level: 'ok',
    items: [{ label: 'Inscritos', value: fmt(y.inscritos) }, { label: 'Visualizações', value: fmt(y.views) }, { label: 'Vídeos', value: fmt(y.videos) }]
  };
}

async function push(key, body) {
  const r = await net.fetch(PUSH + encodeURIComponent(key), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('PhoneBox respondeu ' + r.status);
}

async function syncNow() {
  const cfg = (getConfig().settings.tasks) || {};
  if (!cfg.url || !cfg.key) { lastResult = { ok: false, msg: 'link das tarefas não configurado', when: Date.now(), count: 0 }; return lastResult; }
  try {
    const url = cfg.url + (cfg.url.includes('?') ? '&' : '?') + 'k=' + encodeURIComponent(cfg.key);
    const r = await net.fetch(url, { redirect: 'follow', cache: 'no-store' });
    const text = await r.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('o Google não devolveu as tarefas (resposta ' + r.status + ')'); }
    if (data.erro) throw new Error('o script recusou: ' + data.erro);
    const lists = data.listas || [];
    let total = 0, overdue = 0;
    const all = [];
    for (const l of lists) {
      const items = toItems(l.tarefas || []);
      total += items.length;
      overdue += items.filter(x => x.level === 'error').length;
      await push('tarefas-' + slug(l.nome), {
        title: l.nome, value: String(items.length), unit: items.length === 1 ? 'tarefa' : 'tarefas',
        sub: items.some(x => x.level === 'error') ? `${items.filter(x => x.level === 'error').length} atrasada(s)` : 'em dia',
        level: items.some(x => x.level === 'error') ? 'warn' : 'ok', items
      });
      for (const it of items) all.push({ ...it, label: it.label, value: it.value ? `${it.value} · ${l.nome}` : l.nome, _lvl: it.level });
    }
    // uma lista geral com tudo (atrasadas primeiro)
    const rank = x => x._lvl === 'error' ? 0 : x._lvl === 'warn' ? 1 : 2;
    await push('tarefas', {
      title: 'Tarefas', value: String(total), unit: total === 1 ? 'tarefa' : 'tarefas',
      sub: overdue ? `${overdue} atrasada(s)` : 'em dia', level: overdue ? 'warn' : 'ok',
      items: all.sort((a, b) => rank(a) - rank(b)).map(({ _lvl, ...x }) => x)
    });
    // agenda dos próximos dias (Google Agenda) e números do canal do YouTube, quando a ponte manda
    if (Array.isArray(data.agenda)) await push('agenda', agendaWidget(data.agenda));
    if (data.youtube) await push('youtube', youtubeWidget(data.youtube));
    // o bloco interativo de tarefas (marcar e criar) fala direto com a ponte; ele pega o link por aqui
    await push('ponte', { url: cfg.url, k: cfg.key });
    lastResult = { ok: true, msg: `${total} tarefas em ${lists.length} listas`, when: Date.now(), count: total, lists: lists.map(l => ({ nome: l.nome, key: 'tarefas-' + slug(l.nome) })) };
  } catch (e) {
    lastResult = { ok: false, msg: e.message, when: Date.now(), count: 0 };
  }
  return lastResult;
}

function start(opts) {
  getConfig = opts.getConfig;
  restart();
}

let firstSync = null;
function restart() {
  clearInterval(timer);
  clearTimeout(firstSync); // salvar o link de novo não acumula sincronizações extras
  const cfg = (getConfig().settings.tasks) || {};
  if (!cfg.url || !cfg.key) return;
  const min = Math.max(1, Math.min(Number(cfg.minutes) || 2, 2)); // no máximo a cada 2 min, para a agenda ficar em dia
  firstSync = setTimeout(syncNow, 8000); // dá tempo do PhoneBox subir
  timer = setInterval(syncNow, min * 60000);
}

module.exports = { start, restart, syncNow, status: () => lastResult };
