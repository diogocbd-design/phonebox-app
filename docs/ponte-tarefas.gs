// Ponte Google Tarefas -> PhoneBox (Google Apps Script)
// 1. Em script.google.com crie um projeto novo e cole este arquivo.
// 2. Em "Serviços" (+) adicione "Tasks API" (Google Tasks).
// 3. Troque CHAVE por uma senha longa sua.
// 4. Implantar > Nova implantação > App da Web: executar como "Eu", acesso "Qualquer pessoa".
// 5. No PhoneBox: ícone da bandeja > Tarefas do Google > Configurar link… e cole o link /exec e a CHAVE.
const CHAVE = 'TROQUE-POR-UMA-SENHA-LONGA';

function doGet(e) {
  if (!e || !e.parameter || e.parameter.k !== CHAVE) return json({ erro: 'chave inválida' });
  const listas = [];
  for (const l of (Tasks.Tasklists.list({ maxResults: 100 }).items || [])) {
    const tarefas = [];
    let token;
    do {
      const r = Tasks.Tasks.list(l.id, { showCompleted: false, showHidden: false, maxResults: 100, pageToken: token });
      for (const t of (r.items || [])) {
        if (t.status === 'completed' || !t.title) continue;
        tarefas.push({ titulo: t.title, notas: t.notes || '', prazo: t.due || '', pai: t.parent || '', ordem: t.position || '' });
      }
      token = r.nextPageToken;
    } while (token);
    tarefas.sort((a, b) => a.ordem < b.ordem ? -1 : 1);
    listas.push({ nome: l.title, tarefas });
  }
  return json({ atualizado: new Date().toISOString(), listas });
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
