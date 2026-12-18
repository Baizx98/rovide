export type Entry = { cmd: string; name: string; at: number };
const utf8 = new TextEncoder();
function encode(data: Uint8Array) {
  let str = '';
  for (let i = 0; i < data.length; i += 8192)
    str += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(str);
}
const decode = (str: string) =>
  Uint8Array.from(atob(str), (x) => x.charCodeAt(0));
async function key(phrase: string, salt: Uint8Array<ArrayBuffer>) {
  if ([...phrase].length < 12) throw Error('历史加密口令至少 12 个字符');
  const base = await crypto.subtle.importKey(
    'raw',
    utf8.encode(phrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
export function merge(rows: Entry[]) {
  const seen = new Set<string>();
  return rows
    .filter(
      (x) =>
        x &&
        typeof x.cmd === 'string' &&
        typeof x.name === 'string' &&
        x.cmd.length > 0 &&
        x.cmd.length <= 512 &&
        !/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(x.cmd) &&
        Number.isFinite(x.at),
    )
    .sort((a, b) => b.at - a.at)
    .filter((x) => {
      if (seen.has(x.cmd)) return false;
      seen.add(x.cmd);
      return true;
    })
    .slice(0, 200)
    .map(({ cmd, name, at }) => ({ cmd, name: name.slice(0, 80), at }));
}
export async function seal(phrase: string, rows: Entry[]) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const result = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await key(phrase, salt),
    utf8.encode(JSON.stringify(merge(rows))),
  );
  return [
    'RVH1',
    encode(salt),
    encode(iv),
    encode(new Uint8Array(result)),
  ].join('.');
}
export async function unseal(phrase: string, body: string): Promise<Entry[]> {
  if (!body) return [];
  try {
    const parts = body.split('.');
    if (parts.length !== 4 || parts[0] !== 'RVH1') throw Error();
    const text = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decode(parts[2]) },
      await key(phrase, decode(parts[1])),
      decode(parts[3]),
    );
    return merge(JSON.parse(new TextDecoder().decode(text)));
  } catch {
    throw Error('历史加密口令错误或快照已损坏，未上传数据');
  }
}
