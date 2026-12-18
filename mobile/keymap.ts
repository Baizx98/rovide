export const SHIFT = 1,
  ALT = 2,
  CTRL = 4;
const cursor: Record<string, string> = {
  '↑': 'A',
  '↓': 'B',
  '→': 'C',
  '←': 'D',
  Home: 'H',
  End: 'F',
  F1: 'P',
  F2: 'Q',
  F3: 'R',
  F4: 'S',
};
const number: Record<string, number> = {
  Ins: 2,
  Del: 3,
  PgUp: 5,
  PgDn: 6,
  F5: 15,
  F6: 17,
  F7: 18,
  F8: 19,
  F9: 20,
  F10: 21,
  F11: 23,
  F12: 24,
};
const basic: Record<string, string> = {
  Esc: '\x1b',
  Tab: '\t',
  Enter: '\r',
  Space: ' ',
  Backspace: '\x7f',
};
const normal = "1234567890-=[]\\;'\x60,./";
const upper = '!@#$%^&*()_+{}|:"~<>?';
export function encodeKey(key: string, mods = 0, application = false) {
  const suffix = mods ? ';' + (mods + 1) : '';
  if (Object.hasOwn(cursor, key))
    return (
      '\x1b' +
      (mods ? '[1' + suffix : application || key.startsWith('F') ? 'O' : '[') +
      cursor[key]
    );
  if (Object.hasOwn(number, key)) return '\x1b[' + number[key] + suffix + '~';
  if (key === 'Tab' && mods & SHIFT)
    return '\x1b[' + (mods > 1 ? '1' + suffix : '') + 'Z';
  let ch = Object.hasOwn(basic, key) ? basic[key] : key;
  if (ch.length !== 1) return ch;
  if (mods & SHIFT) {
    const pos = normal.indexOf(ch);
    ch = pos < 0 ? ch.toUpperCase() : upper[pos];
  }
  if (mods & CTRL) {
    if (ch === ' ' || ch === '2') ch = '\0';
    else if (ch === '?' || ch === '8') ch = '\x7f';
    else if (ch === '\x7f') ch = '\x08';
    else if (/^[3-7]$/.test(ch)) ch = String.fromCharCode(+ch + 24);
    else if (/^[a-z@-_\x60]$/i.test(ch))
      ch = String.fromCharCode(ch.toUpperCase().charCodeAt(0) & 31);
  }
  return (mods & ALT ? '\x1b' : '') + ch;
}
