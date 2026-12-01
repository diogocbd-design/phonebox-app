// Ponte Google (Tarefas, Agenda e YouTube) -> Virtual Deck — Google Apps Script
// 1. Em script.google.com crie um projeto novo e cole este arquivo.
// 2. Em "Serviços" (+) adicione "Tasks API" e "YouTube Data API v3".
// 3. Troque CHAVE por uma senha longa sua.
// 4. Implantar > Nova implantação > App da Web: executar como "Eu", acesso "Qualquer pessoa".
//    (Para atualizar depois sem mudar o link: Implantar > Gerenciar implantações > editar > Nova versão.)
// 5. No Virtual Deck: ícone da bandeja > Tarefas do Google > Configurar link… e cole o link /exec e a CHAVE.
//
// Leitura:   <link>?k=CHAVE                                   -> listas de tarefas, agenda dos próximos dias, YouTube
// Ações:     <link>?k=CHAVE&acao=concluir&lista=ID&id=ID      -> marca a tarefa como feita
//            <link>?k=CHAVE&acao=reabrir&lista=ID&id=ID       -> desmarca
//            <link>?k=CHAVE&acao=adicionar&lista=ID&titulo=…[&prazo=AAAA-MM-DD]
const CHAVE = 'TROQUE-POR-UMA-SENHA-LONGA';
const DIAS_AGENDA = 7;

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.k !== CHAVE) return json({ erro: 'chave inválida' });
  try {
    if (p.acao) return json(acao(p));
    return json({ atualizado: new Date().toISOString(), listas: listas(), agenda: agenda(), youtube: youtube() });
  } catch (err) {
    return json({ erro: String(err && err.message || err) });
  }
}

function acao(p) {
  if (p.acao === 'concluir' || p.acao === 'reabrir') {
    const t = Tasks.Tasks.patch({ status: p.acao === 'concluir' ? 'completed' : 'needsAction' }, p.lista, p.id);
    return { ok: true, id: t.id, status: t.status };
  }
  if (p.acao === 'adicionar') {
    if (!p.titulo) return { erro: 'sem título' };
    const nova = { title: String(p.titulo).slice(0, 1000) };
    if (p.prazo) nova.due = p.prazo + 'T00:00:00.000Z';
    const lista = p.lista || Tasks.Tasklists.list({ maxResults: 1 }).items[0].id;
    const t = Tasks.Tasks.insert(nova, lista);
    return { ok: true, id: t.id, lista };
  }
  return { erro: 'ação desconhecida' };
}

function listas() {
  const out = [];
  for (const l of (Tasks.Tasklists.list({ maxResults: 100 }).items || [])) {
    const tarefas = [];
    let token;
    do {
      const r = Tasks.Tasks.list(l.id, { showCompleted: false, showHidden: false, maxResults: 100, pageToken: token });
      for (const t of (r.items || [])) {
        if (t.status === 'completed' || !t.title) continue;
        tarefas.push({ id: t.id, titulo: t.title, notas: t.notes || '', prazo: t.due || '', pai: t.parent || '', ordem: t.position || '' });
      }
      token = r.nextPageToken;
    } while (token);
    tarefas.sort((a, b) => a.ordem < b.ordem ? -1 : 1);
    out.push({ id: l.id, nome: l.title, tarefas });
  }
  return out;
}

function agenda() {
  const ini = new Date(), fim = new Date(ini.getTime() + DIAS_AGENDA * 86400000);
  const out = [];
  for (const cal of CalendarApp.getAllCalendars()) {
    if (cal.isHidden()) continue;
    for (const ev of cal.getEvents(ini, fim)) {
      out.push({ titulo: ev.getTitle(), inicio: ev.getStartTime().toISOString(), fim: ev.getEndTime().toISOString(),
                 diaInteiro: ev.isAllDayEvent(), agenda: cal.getName() });
    }
  }
  out.sort((a, b) => a.inicio < b.inicio ? -1 : 1);
  return out.slice(0, 50);
}

function youtube() {
  try {
    const r = YouTube.Channels.list('snippet,statistics', { mine: true });
    const c = r.items && r.items[0];
    if (!c) return null;
    return { canal: c.snippet.title, inscritos: Number(c.statistics.subscriberCount || 0),
             views: Number(c.statistics.viewCount || 0), videos: Number(c.statistics.videoCount || 0) };
  } catch (err) { return null; } // sem canal ou serviço não adicionado
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
