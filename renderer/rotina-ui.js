// Tela "Rotina": água, olhos, lembretes e "Arrumar a Área de Trabalho".
const $ = (id) => document.getElementById(id);
let r = null;

function quandoTxt(ms) {
  const d = new Date(ms);
  return d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }) + ' ' +
    d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function draw() {
  const a = r.agua, o = r.olhos;
  $('aOn').checked = a.on; $('aMeta').value = a.meta; $('aMl').value = a.ml; $('aCada').value = a.cadaMin;
  $('aN').innerHTML = `${a.copos} <small>de ${a.meta}</small>`;
  $('aBar').style.width = Math.min(100, (a.copos / a.meta) * 100) + '%';
  $('oOn').checked = o.on; $('oCada').value = o.cadaMin; $('oAl').value = o.alongarMin;
  $('sDe').value = r.silencio.de; $('sAte').value = r.silencio.ate;
  const ls = r.lembretes.slice().sort((x, y) => (x.feito - y.feito) || (x.quando - y.quando));
  $('lList').replaceChildren(...(ls.length ? ls.map((l) => {
    const li = document.createElement('li');
    if (l.feito) li.className = 'feito';
    const q = document.createElement('span'); q.className = 'q'; q.textContent = quandoTxt(l.quando);
    const tx = document.createElement('span'); tx.className = 'tx'; tx.textContent = l.texto;
    const del = document.createElement('button'); del.className = 'ghost danger'; del.textContent = 'Apagar';
    del.onclick = async () => { r = await window.deck.lembreteDel(l.id); draw(); };
    li.append(q, tx, del);
    return li;
  }) : [Object.assign(document.createElement('li'), { textContent: 'Nenhum lembrete marcado.', style: 'color:var(--muted)' })]));
}

async function save() {
  r = await window.deck.rotinaSet({
    agua: { on: $('aOn').checked, meta: +$('aMeta').value || 8, ml: +$('aMl').value || 250, cadaMin: +$('aCada').value || 60 },
    olhos: { on: $('oOn').checked, cadaMin: +$('oCada').value || 20, alongarMin: +$('oAl').value || 0 },
    silencio: { de: +$('sDe').value || 0, ate: +$('sAte').value || 0 }
  });
  draw();
}
for (const id of ['aOn', 'aMeta', 'aMl', 'aCada', 'oOn', 'oCada', 'oAl', 'sDe', 'sAte']) $(id).addEventListener('change', save);

$('aMais').onclick = async () => { r = await window.deck.aguaBebi(1); draw(); };
$('aMenos').onclick = async () => { r = await window.deck.aguaBebi(-1); draw(); };
$('testar').onclick = () => window.deck.islandTest();

// lembrete: por padrão daqui a 1 hora, arredondado
const padrao = new Date(Date.now() + 3600000); padrao.setMinutes(0, 0, 0);
const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
$('lQ').value = local(padrao);
$('lAdd').onclick = async () => {
  const tx = $('lTx').value.trim(), q = new Date($('lQ').value).getTime();
  if (!tx) { $('lTx').focus(); return; }
  if (!q) { $('lQ').focus(); return; }
  r = await window.deck.lembreteAdd(tx, q);
  $('lTx').value = '';
  draw();
};
$('lTx').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('lAdd').click(); });

// Área de Trabalho
async function ver() {
  const s = await window.deck.desktopScan();
  const gs = Object.entries(s.grupos);
  $('dGr').replaceChildren(...gs.map(([g, nomes]) => {
    const d = document.createElement('div'); d.className = 'g';
    const b = document.createElement('b'); b.textContent = `${g} (${nomes.length})`;
    d.append(b, ...nomes.slice(0, 6).map((n) => Object.assign(document.createElement('span'), { textContent: n })),
      ...(nomes.length > 6 ? [Object.assign(document.createElement('span'), { textContent: `+ ${nomes.length - 6} outros` })] : []));
    return d;
  }));
  $('dArr').disabled = !s.total;
  $('dDesf').disabled = !s.podeDesfazer;
  $('dMsg').textContent = s.total ? `${s.total} arquivo(s) soltos em ${s.pasta}. Clique em Arrumar para mover.` : 'A Área de Trabalho já está arrumada. 🎉';
}
$('dVer').onclick = ver;
$('dArr').onclick = async () => {
  $('dArr').disabled = true;
  const res = await window.deck.desktopApply();
  await ver();
  $('dMsg').innerHTML = `<span class="ok">${res.movidos} arquivo(s) arrumado(s).</span>` +
    (res.erros.length ? ` Não deu para mover: ${res.erros.map((e) => e.nome + ' (' + e.motivo + ')').join(', ')}.` : '');
};
$('dDesf').onclick = async () => {
  const res = await window.deck.desktopUndo();
  await ver();
  $('dMsg').innerHTML = `<span class="ok">${res.voltaram} arquivo(s) voltaram para a Área de Trabalho.</span>` +
    (res.erros.length ? ` Ficaram: ${res.erros.map((e) => e.nome + ' (' + e.motivo + ')').join(', ')}.` : '');
};

(async () => { r = await window.deck.rotinaGet(); draw(); ver(); })();
