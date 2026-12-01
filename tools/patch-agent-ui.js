// Virtual Deck: na tela de configurações do PhoneBox, "Adicionar um widget" numa página cheia passa a abrir espaço
// sozinho — diminui os blocos maiores (até o mínimo de cada um) e coloca o novo no menor tamanho que ele aceita.
// Uso: node tools/patch-agent-ui.js <pasta>/agent/PhoneBox.Agent
const fs = require('fs');
const f = process.argv[2] + '/settings.html';
let s = fs.readFileSync(f, 'utf8');
if (s.includes('function makeRoom(')) { console.log('já aplicado'); process.exit(0); }

const call = "const spot = newWidgetSpot(p, d.w, d.h, d.minW, d.minH);\n  if (!spot) { toast(t('s.js.noFreeSpace'), true); return; }";
if (!s.includes(call)) throw new Error('ponto do addWidget não encontrado');
s = s.replace(call,
  "const spot = newWidgetSpot(p, d.w, d.h, d.minW, d.minH) || makeRoom(p, d);\n  if (!spot) { toast(t('s.js.noFreeSpace'), true); return; }");

const anchor = 'function addWidget(d) {';
const helper = `/** Virtual Deck: página cheia — diminui os maiores blocos, um passo por vez, até caber o novo no tamanho mínimo. */
function makeRoom(p, d) {
  const minW = d.minW || 1, minH = d.minH || 1;
  const before = p.widgets.map((w) => ({ w: w.w, h: w.h }));
  for (let step = 0; step < 300; step++) {
    let best = null, slack = 0;
    for (const w of p.widgets) {
      if (w.landscapeHidden === true) continue;
      const def = widgetDef(w.type) || {};
      const sw = w.w - (def.minW || 1), sh = w.h - (def.minH || 1);
      if (sw <= 0 && sh <= 0) continue;
      const area = w.w * w.h;
      if (!best || area > slack) { best = { w, sw, sh }; slack = area; }
    }
    if (!best) break;
    if (best.sw >= best.sh && best.sw > 0) best.w.w--; else best.w.h--;
    const spot = newWidgetSpot(p, minW, minH, minW, minH);
    if (spot) { toast('Abri espaço diminuindo os outros blocos'); return spot; }
  }
  p.widgets.forEach((w, i) => { w.w = before[i].w; w.h = before[i].h; }); // não coube nem assim: desfaz
  return null;
}

`;
if (!s.includes(anchor)) throw new Error('addWidget não encontrado');
s = s.replace(anchor, helper + anchor);
fs.writeFileSync(f, s);
console.log('patch ui ok');
