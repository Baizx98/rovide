import { invoke, isTauri } from '@tauri-apps/api/core';
const native = isTauri();
const keys = [
  'rovide:preferences',
  'rovide:vault-data',
  'rovide:dock-layouts',
  'rovide:vault-tabs',
  'rovide:config',
  'rovide:tools',
  'rovide:remote-editors',
];
const cache = new Map<string, string>();
const pending = new Map<string, string | null>();
let timer: ReturnType<typeof setTimeout> | undefined;
let writing: Promise<void> = Promise.resolve();
export async function initializeStorage() {
  if (!native) return;
  for (const key of keys) {
    let value = await invoke<string | null>('read_ui_state', { key });
    if (value === null) {
      value = localStorage.getItem(key);
      if (value !== null) await invoke('write_ui_state', { key, value });
    }
    if (value !== null) {
      cache.set(key, value);
      localStorage.removeItem(key);
    }
  }
}
export async function flushStorage() {
  clearTimeout(timer);
  // Serialize batches so older writes cannot overwrite a newer value.
  writing = writing
    .catch(() => {})
    .then(async () => {
      while (pending.size) {
        const [key, value] = pending.entries().next().value!;
        await invoke('write_ui_state', { key, value });
        if (pending.get(key) === value) pending.delete(key);
      }
    });
  return writing;
}
function schedule(key: string, value: string | null) {
  pending.set(key, value);
  clearTimeout(timer);
  timer = setTimeout(() => {
    void flushStorage().catch(() =>
      window.dispatchEvent(new Event('rovide:storage-error')),
    );
  }, 150);
}
export const appStorage = {
  getItem: (key: string) =>
    native ? (cache.get(key) ?? null) : localStorage.getItem(key),
  setItem: (key: string, value: string) => {
    if (native) {
      cache.set(key, value);
      schedule(key, value);
    } else localStorage.setItem(key, value);
  },
  removeItem: (key: string) => {
    if (native) {
      cache.delete(key);
      schedule(key, null);
    } else localStorage.removeItem(key);
  },
};
