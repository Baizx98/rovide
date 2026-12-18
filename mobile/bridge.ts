export type Host = {
  workspace?: import('../src/lib/routes').Workspace;
  jumpHosts?: string[];
  id: string;
  name: string;
  username: string;
  target: string;
  port: number;
  group: string;
  tags?: string[];
  keyRef: string;
  hasPassword: boolean;
};
export type Snippet = { name: string; command: string };
export type Vault = {
  hosts: Host[];
  keys: { id: string; name: string; fingerprint: string }[];
  account: string;
  lastSync: number;
  snippets?: Snippet[];
};
export type Session = {
  directory?: string;
  id: string;
  host: Host;
  name: string;
  state: '连接中' | '在线' | '已断开';
};
type Event = { id: string; type: string; data: unknown };
declare global {
  interface Window {
    RovideNative: { send: (json: string) => void };
    rovideEvent: (event: Event) => void;
    rovideBack: () => boolean;
  }
}
export const listeners = new Map<
  string,
  (type: string, data: string) => void
>();
const pending = new Map<string, (event: Event) => void>();
window.rovideEvent = (event) => {
  const callback = pending.get(event.id);
  if (callback) {
    pending.delete(event.id);
    callback(event);
  } else listeners.get(event.id)?.(event.type, String(event.data ?? ''));
};
export function send(op: string, args: object, id = crypto.randomUUID()) {
  window.RovideNative.send(JSON.stringify({ ...args, id, op }));
}
export function request<T = Vault>(op: string, args: object = {}) {
  return new Promise<T>((resolve, reject) => {
    const id = crypto.randomUUID();
    pending.set(id, ({ type, data }) =>
      type === 'result' ? resolve(data as T) : reject(new Error(String(data))),
    );
    try {
      send(op, args, id);
    } catch (e) {
      pending.delete(id);
      reject(e);
    }
  });
}
