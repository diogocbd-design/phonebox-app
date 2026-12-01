// Importa perfis do app Stream Deck (formato ProfilesV3) para o formato do Deck Virtual.
const fs = require('fs');
const path = require('path');
const Keymap = require('./keymap');

const PROFILES_DIR = path.join(process.env.APPDATA || '', 'Elgato', 'StreamDeck', 'ProfilesV3');

// Modelos conhecidos -> [colunas, linhas]
const MODELS = {
  '20GAA9901': [5, 3], '20GAA9902': [5, 3], '20GBA9901': [5, 3], '10GAA9901': [5, 3],
  '20GAI9901': [3, 2], '20GAI9902': [3, 2],
  '20GAT9901': [8, 4], '20GAT9902': [8, 4],
  '20GBD9901': [4, 2], '20GBJ9901': [4, 2]
};

// Ordem das opções da ação "Multimedia" do Stream Deck (confira após importar)
const MEDIA_IDX = ['playpause', 'next', 'prev', 'stop', 'volup', 'voldown', 'mute'];

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function findPageDir(profileDir, id) {
  const base = path.join(profileDir, 'Profiles');
  if (!fs.existsSync(base)) return null;
  const hit = fs.readdirSync(base).find(d => d.toLowerCase() === String(id).toLowerCase());
  return hit ? path.join(base, hit) : null;
}

function imageToDataUrl(pageDir, rel) {
  if (!rel) return null;
  const file = path.join(pageDir, rel);
  if (!fs.existsSync(file)) return null;
  const ext = path.extname(file).toLowerCase();
  const mime = ext === '.svg' ? 'image/svg+xml' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.gif' ? 'image/gif' : 'image/png';
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
}

function hotkeyFrom(settings) {
  const list = (settings && settings.Hotkeys) || [];
  const combos = [];
  for (const h of list) {
    if (!h || h.VKeyCode === undefined || h.VKeyCode < 0) continue;
    const parts = [];
    if (h.KeyCtrl) parts.push('Ctrl');
    if (h.KeyShift) parts.push('Shift');
    if (h.KeyOption) parts.push('Alt');
    if (h.KeyCmd) parts.push('Win');
    const k = Keymap.fromVks([h.VKeyCode]);
    if (!k) continue;
    if (!parts.includes(k)) parts.push(k);
    combos.push(parts.join('+'));
  }
  return combos;
}

function listProfiles() {
  if (!fs.existsSync(PROFILES_DIR)) return [];
  const out = [];
  for (const d of fs.readdirSync(PROFILES_DIR)) {
    if (!d.toLowerCase().endsWith('.sdprofile')) continue;
    const dir = path.join(PROFILES_DIR, d);
    const m = readJson(path.join(dir, 'manifest.json'));
    if (!m) continue;
    let buttons = 0;
    const base = path.join(dir, 'Profiles');
    if (fs.existsSync(base)) {
      for (const p of fs.readdirSync(base)) {
        const pm = readJson(path.join(base, p, 'manifest.json'));
        const ctrl = pm && pm.Controllers && pm.Controllers.find(c => c.Type === 'Keypad');
        if (ctrl && ctrl.Actions) buttons += Object.keys(ctrl.Actions).length;
      }
    }
    const model = m.Device && m.Device.Model;
    out.push({ id: d, name: m.Name || d, model, size: MODELS[model] || null, buttons });
  }
  return out;
}

function convertProfile(id) {
  const dir = path.join(PROFILES_DIR, id);
  const m = readJson(path.join(dir, 'manifest.json'));
  if (!m) throw new Error('Perfil não encontrado');

  const folders = {};
  const unsupported = new Set();
  let maxC = 0, maxR = 0;
  let n = 0;
  const newId = () => 'f' + Date.now().toString(36) + (n++);

  function convertAction(a, pageDir, visiting) {
    const st = (a.States && a.States[a.State || 0]) || {};
    const btn = {
      title: st.Title || '',
      icon: imageToDataUrl(pageDir, st.Image),
      emoji: '',
      bg: '#1e2230',
      color: '#ffffff',
      action: { type: 'none' }
    };
    const s = a.Settings || {};
    const uuid = a.UUID || '';
    switch (uuid) {
      case 'com.elgato.streamdeck.system.openapp': {
        let p = s.exec || s.bundle_path || '';
        if (s.is_bundle && s.bundle_id && String(s.bundle_id).includes('!')) p = 'shell:AppsFolder\\' + s.bundle_id;
        btn.action = { type: 'open', path: p, args: s.args || '' };
        if (!btn.icon && !btn.title) btn.title = s.app_name || '';
        btn.appIcon = s.exec || '';
        break;
      }
      case 'com.elgato.streamdeck.system.open':
        btn.action = { type: 'open', path: s.path || '', args: '' };
        if (!btn.icon && !btn.title) btn.title = path.basename(s.path || '');
        break;
      case 'com.elgato.streamdeck.system.website':
        btn.action = { type: 'url', url: s.path || s.url || '' };
        if (!btn.icon && !btn.title) btn.emoji = '🌐';
        break;
      case 'com.elgato.streamdeck.system.hotkey': {
        const combos = hotkeyFrom(s);
        if (combos.length === 1) btn.action = { type: 'hotkey', keys: combos[0] };
        else if (combos.length > 1) btn.action = { type: 'multi', script: combos.map(c => 'tecla ' + c).join('\n') };
        if (!btn.icon && !btn.title) btn.title = combos.join(' ') || 'Atalho';
        break;
      }
      case 'com.elgato.streamdeck.system.text':
        btn.action = { type: 'text', text: s.pastedText || '', enter: !!s.isSendingEnter };
        if (!btn.icon && !btn.title) btn.emoji = '✍️';
        break;
      case 'com.elgato.streamdeck.system.multimedia': {
        const cmd = MEDIA_IDX[s.actionIdx || 0] || 'playpause';
        btn.action = { type: 'media', cmd };
        if (!btn.icon) btn.emoji = { playpause: '⏯️', next: '⏭️', prev: '⏮️', stop: '⏹️', volup: '🔊', voldown: '🔉', mute: '🔇' }[cmd];
        break;
      }
      case 'com.elgato.streamdeck.page.next':
        btn.action = { type: 'nextPage' }; if (!btn.icon) btn.emoji = '➡️'; break;
      case 'com.elgato.streamdeck.page.previous':
        btn.action = { type: 'prevPage' }; if (!btn.icon) btn.emoji = '⬅️'; break;
      case 'com.elgato.streamdeck.profile.backtoparent':
        btn.action = { type: 'back' }; if (!btn.icon) btn.emoji = '↩️'; break;
      case 'com.elgato.streamdeck.profile.openchild': {
        const child = s.ProfileUUID;
        if (child && !visiting.has(child.toLowerCase())) {
          const fid = convertFolder([child], btn.title || 'Pasta', visiting);
          btn.action = { type: 'folder', folderId: fid };
        }
        if (!btn.icon) btn.emoji = '📁';
        if (!btn.title) btn.title = 'Pasta';
        break;
      }
      default:
        unsupported.add(a.Name || uuid);
        if (!btn.title) btn.title = a.Name || 'Ação';
        btn.bg = '#3a2a2a';
        btn.note = 'Ação do Stream Deck sem equivalente: ' + (a.Name || uuid);
    }
    return btn;
  }

  function convertFolder(pageIds, name, visiting) {
    const fid = newId();
    const v = new Set(visiting);
    pageIds.forEach(p => v.add(String(p).toLowerCase()));
    folders[fid] = { name, pages: [] };
    for (const pid of pageIds) {
      const pageDir = findPageDir(dir, pid);
      const pm = pageDir && readJson(path.join(pageDir, 'manifest.json'));
      const ctrl = pm && pm.Controllers && pm.Controllers.find(c => c.Type === 'Keypad');
      const buttons = {};
      if (ctrl && ctrl.Actions) {
        for (const key of Object.keys(ctrl.Actions)) {
          const [c, r] = key.split(',').map(Number);
          maxC = Math.max(maxC, c); maxR = Math.max(maxR, r);
          buttons[`${c},${r}`] = convertAction(ctrl.Actions[key], pageDir, v);
        }
      }
      folders[fid].pages.push({ buttons });
    }
    if (!folders[fid].pages.length) folders[fid].pages.push({ buttons: {} });
    return fid;
  }

  let pages = (m.Pages && m.Pages.Pages) || [];
  if (!pages.length && m.Pages && m.Pages.Default) pages = [m.Pages.Default];
  const root = convertFolder(pages, m.Name || 'Stream Deck', new Set());
  const size = MODELS[m.Device && m.Device.Model] || [Math.max(maxC + 1, 3), Math.max(maxR + 1, 2)];
  return { rootFolder: root, folders, cols: size[0], rows: size[1], name: m.Name || 'Stream Deck', unsupported: [...unsupported] };
}

module.exports = { listProfiles, convertProfile, PROFILES_DIR };
