// Tabela de teclas compartilhada entre o processo principal e o editor.
// Converte "Ctrl+Shift+S" <-> códigos virtuais do Windows (VK).
(function (root) {
  const NAMES = {
    Ctrl: 0x11, Shift: 0x10, Alt: 0x12, Win: 0x5B,
    Enter: 0x0D, Esc: 0x1B, Tab: 0x09, Space: 0x20, Backspace: 0x08,
    Delete: 0x2E, Insert: 0x2D, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22,
    Up: 0x26, Down: 0x28, Left: 0x25, Right: 0x27,
    PrintScreen: 0x2C, Pause: 0x13, CapsLock: 0x14, NumLock: 0x90, ScrollLock: 0x91, Menu: 0x5D,
    'Num0': 0x60, 'Num1': 0x61, 'Num2': 0x62, 'Num3': 0x63, 'Num4': 0x64,
    'Num5': 0x65, 'Num6': 0x66, 'Num7': 0x67, 'Num8': 0x68, 'Num9': 0x69,
    'Num*': 0x6A, 'Num+': 0x6B, 'Num-': 0x6D, 'Num.': 0x6E, 'Num/': 0x6F,
    ';': 0xBA, '=': 0xBB, ',': 0xBC, '-': 0xBD, '.': 0xBE, '/': 0xBF, '`': 0xC0,
    '[': 0xDB, '\\': 0xDC, ']': 0xDD, "'": 0xDE,
    VolumeMute: 0xAD, VolumeDown: 0xAE, VolumeUp: 0xAF,
    MediaNext: 0xB0, MediaPrev: 0xB1, MediaStop: 0xB2, MediaPlayPause: 0xB3
  };
  for (let i = 0; i < 26; i++) NAMES[String.fromCharCode(65 + i)] = 0x41 + i;
  for (let i = 0; i <= 9; i++) NAMES[String(i)] = 0x30 + i;
  for (let i = 1; i <= 24; i++) NAMES['F' + i] = 0x6F + i;

  const ALIASES = {
    control: 'Ctrl', ctl: 'Ctrl', cmd: 'Win', super: 'Win', meta: 'Win', windows: 'Win', option: 'Alt',
    return: 'Enter', escape: 'Esc', del: 'Delete', ins: 'Insert', pgup: 'PageUp', pgdn: 'PageDown',
    espaco: 'Space', 'espaço': 'Space', arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right',
    prtsc: 'PrintScreen', printscr: 'PrintScreen', plus: '=', minus: '-'
  };
  const LOWER = {};
  Object.keys(NAMES).forEach(k => { LOWER[k.toLowerCase()] = k; });
  Object.keys(ALIASES).forEach(k => { LOWER[k] = ALIASES[k]; });

  const BY_VK = {};
  Object.keys(NAMES).forEach(k => { if (BY_VK[NAMES[k]] === undefined) BY_VK[NAMES[k]] = k; });

  const MODS = ['Ctrl', 'Shift', 'Alt', 'Win'];

  function normalizeName(part) {
    const p = String(part).trim();
    if (!p) return null;
    return LOWER[p.toLowerCase()] || null;
  }

  // "ctrl+shift+s" -> [0x11,0x10,0x53]; retorna null se alguma tecla for desconhecida
  function parse(combo) {
    if (!combo) return null;
    const parts = String(combo).split('+');
    // trata "Ctrl++" (tecla +)
    const vks = [];
    for (let i = 0; i < parts.length; i++) {
      let part = parts[i];
      if (part === '' && i === parts.length - 1 && parts.length > 1) part = '=';
      if (part === '') continue;
      const n = normalizeName(part);
      if (!n) return null;
      vks.push(NAMES[n]);
    }
    return vks.length ? vks : null;
  }

  function format(combo) {
    const parts = String(combo || '').split('+').map(normalizeName).filter(Boolean);
    const mods = MODS.filter(m => parts.includes(m));
    const rest = parts.filter(p => !MODS.includes(p));
    return mods.concat(rest).join('+');
  }

  function fromVks(vks) {
    return vks.map(v => BY_VK[v] || null).filter(Boolean).join('+');
  }

  // KeyboardEvent.code -> nome
  function nameFromCode(code) {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    if (/^Numpad[0-9]$/.test(code)) return 'Num' + code.slice(6);
    const map = {
      Enter: 'Enter', NumpadEnter: 'Enter', Escape: 'Esc', Tab: 'Tab', Space: 'Space', Backspace: 'Backspace',
      Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
      ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', PrintScreen: 'PrintScreen',
      Pause: 'Pause', CapsLock: 'CapsLock', NumLock: 'NumLock', ScrollLock: 'ScrollLock', ContextMenu: 'Menu',
      NumpadMultiply: 'Num*', NumpadAdd: 'Num+', NumpadSubtract: 'Num-', NumpadDecimal: 'Num.', NumpadDivide: 'Num/',
      Semicolon: ';', Equal: '=', Comma: ',', Minus: '-', Period: '.', Slash: '/', Backquote: '`',
      BracketLeft: '[', Backslash: '\\', BracketRight: ']', Quote: "'", IntlBackslash: '\\', IntlRo: '/'
    };
    return map[code] || null;
  }

  const api = { NAMES, MODS, parse, format, fromVks, nameFromCode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Keymap = api;
})(typeof self !== 'undefined' ? self : this);
