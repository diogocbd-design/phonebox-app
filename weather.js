// Clima do Virtual Deck, pelo serviço meteorológico da Noruega (MET Norway, api.met.no, gratuito, cobre o mundo todo).
// O PhoneBox usa o Open-Meteo, que às vezes fica fora do ar; este módulo não depende dele.
// A cidade vem das configurações do painel (Configurações > Geral > Clima). O resultado vai para o push "clima",
// que os blocos widgets/clima.html e widgets/semana.html desenham.
const { net } = require('electron');

const PUSH = 'http://127.0.0.1:8765/api/push/clima';
const UA = 'VirtualDeck/3.0 (+https://github.com/ersinkoc/phonebox)'; // o MET pede um nome de app no User-Agent
const EVERY_MIN = 15;
let timer = null, last = { ok: false, msg: 'ainda não lido' };

const DESC = {
  clearsky: 'Céu limpo', fair: 'Poucas nuvens', partlycloudy: 'Parcialmente nublado', cloudy: 'Nublado', fog: 'Neblina',
  lightrainshowers: 'Pancadas fracas', rainshowers: 'Pancadas de chuva', heavyrainshowers: 'Pancadas fortes',
  lightrain: 'Chuva fraca', rain: 'Chuva', heavyrain: 'Chuva forte',
  lightrainshowersandthunder: 'Chuva com trovoadas', rainshowersandthunder: 'Chuva com trovoadas',
  heavyrainshowersandthunder: 'Temporal', lightrainandthunder: 'Chuva com trovoadas', rainandthunder: 'Chuva com trovoadas',
  heavyrainandthunder: 'Temporal', sleet: 'Chuva com neve', snow: 'Neve', lightsnow: 'Neve fraca', heavysnow: 'Neve forte'
};
function descOf(sym) { const b = String(sym || '').replace(/_(day|night|polartwilight)$/, ''); return DESC[b] || DESC[b.replace(/showers/, '')] || 'Tempo variável'; }
function iconOf(sym) {
  const s = String(sym || ''), night = /_night/.test(s);
  if (/thunder/.test(s)) return '⛈️';
  if (/snow|sleet/.test(s)) return '🌨️';
  if (/heavyrain/.test(s)) return '🌧️';
  if (/rainshowers/.test(s)) return night ? '🌧️' : '🌦️';
  if (/rain/.test(s)) return '🌧️';
  if (/fog/.test(s)) return '🌫️';
  if (/cloudy/.test(s) && !/partly/.test(s)) return '☁️';
  if (/partlycloudy/.test(s)) return night ? '☁️' : '⛅';
  if (/fair/.test(s)) return night ? '🌙' : '🌤️';
  if (/clearsky/.test(s)) return night ? '🌙' : '☀️';
  return '🌡️';
}

async function local() {
  const r = await net.fetch('http://127.0.0.1:8765/api/config', { cache: 'no-store' });
  const w = ((await r.json()).config || {}).weather || {};
  if (typeof w.lat !== 'number') throw new Error('cidade do clima não configurada');
  return { cidade: w.city || '', lat: w.lat, lon: w.lon };
}

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
function build(loc, data) {
  const ts = data.properties.timeseries;
  const now = ts[0];
  const i = now.data.instant.details;
  const sym = (now.data.next_1_hours || now.data.next_6_hours || {}).summary?.symbol_code;
  const horas = ts.slice(0, 13).filter((_, k) => k > 0).slice(0, 8).map(t => {
    const s = (t.data.next_1_hours || t.data.next_6_hours || {}).summary?.symbol_code;
    return { h: new Date(t.time).getHours() + 'h', temp: Math.round(t.data.instant.details.air_temperature), icone: iconOf(s),
             chuva: (t.data.next_1_hours?.details?.precipitation_amount) || 0 };
  });
  // dias: máximas e mínimas a partir de todas as leituras do dia (hora local)
  const byDay = new Map();
  for (const t of ts) {
    const d = new Date(t.time), key = d.toDateString();
    if (!byDay.has(key)) byDay.set(key, { d, temps: [], chuva: 0, simbolos: [] });
    const e = byDay.get(key);
    e.temps.push(t.data.instant.details.air_temperature);
    const p = t.data.next_1_hours?.details?.precipitation_amount ?? (t.data.next_6_hours?.details?.precipitation_amount ?? 0) / 6;
    e.chuva += p || 0;
    const h = d.getHours(), s = (t.data.next_6_hours || t.data.next_1_hours || {}).summary?.symbol_code;
    if (!s) continue;
    (h >= 8 && h <= 16 ? (e.dia = e.dia || []) : (e.resto = e.resto || [])).push(s.replace(/_night|_polartwilight/, '_day'));
  }
  const hoje = new Date().toDateString();
  const dias = [...byDay.values()].slice(0, 7).map(e => {
    const s = (e.dia || e.resto || [])[0];
    return {
      dia: e.d.toDateString() === hoje ? 'Hoje' : DIAS[e.d.getDay()],
      max: Math.round(Math.max(...e.temps)), min: Math.round(Math.min(...e.temps)),
      chuva: Math.round(e.chuva * 10) / 10, icone: iconOf(s), desc: descOf(s)
    };
  });
  return {
    cidade: loc.cidade, fonte: 'MET Norway',
    atual: { temp: Math.round(i.air_temperature), sensacao: Math.round(i.apparent_air_temperature ?? i.air_temperature),
             umidade: Math.round(i.relative_humidity), vento: Math.round((i.wind_speed || 0) * 3.6),
             pressao: Math.round(i.air_pressure_at_sea_level || 0), icone: iconOf(sym), desc: descOf(sym),
             max: dias[0]?.max, min: dias[0]?.min },
    horas, dias,
    // campos do widget "push" padrão, para quem usar o estilo "Valor grande"
    title: loc.cidade || 'Clima', value: String(Math.round(i.air_temperature)), unit: '°C', sub: descOf(sym), level: 'ok'
  };
}

async function syncNow() {
  try {
    const loc = await local();
    const r = await net.fetch(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${loc.lat.toFixed(4)}&lon=${loc.lon.toFixed(4)}`,
      { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error('MET Norway respondeu ' + r.status);
    const body = build(loc, await r.json());
    const p = await net.fetch(PUSH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!p.ok) throw new Error('painel respondeu ' + p.status);
    last = { ok: true, msg: `${body.atual.temp}° ${body.atual.desc} em ${loc.cidade}`, when: Date.now() };
  } catch (e) { last = { ok: false, msg: e.message, when: Date.now() }; }
  return last;
}

function start() {
  clearInterval(timer);
  setTimeout(syncNow, 9000);
  timer = setInterval(syncNow, EVERY_MIN * 60000);
}

module.exports = { start, syncNow, status: () => last, build, iconOf, descOf };
