// Desenha o aviso da ilha e devolve a resposta (botão clicado) para o app.
const $ = (id) => document.getElementById(id);
let atual = null;

window.deck.onIsland((m) => {
  if (m.kind === 'hide') { $('ilha').classList.remove('on'); atual = null; return; }
  atual = m.item;
  $('ico').textContent = atual.icon || '🐒';
  $('t').textContent = atual.title || '';
  $('x').textContent = atual.text || '';
  $('bts').replaceChildren(...(atual.actions || []).map((a) => {
    const b = document.createElement('button');
    b.textContent = a.label;
    if (a.primary) b.className = 'p';
    b.onclick = () => { if (atual) window.deck.islandAction(atual.id, a.id); };
    return b;
  }));
  requestAnimationFrame(() => $('ilha').classList.add('on'));
});
