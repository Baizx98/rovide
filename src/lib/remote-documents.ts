import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { appStorage } from './app-storage';
import { moveItem } from './utils';
import { backend, type RemoteDocument, type RemoteSaveResult } from './backend';
import { invalidateDirectoryHost } from './sftp-files';
export interface RemoteRef {
  hostId: string;
  path: string;
}
export const documentId = (file: RemoteRef) =>
  JSON.stringify([file.hostId, file.path]);
export interface OpenDocument extends RemoteRef {
  id: string;
  content: string;
  image?: string;
  snapshot?: RemoteDocument;
  dirty: boolean;
  status: 'loading' | 'ready' | 'saving' | 'saved' | 'error' | 'conflict';
  error?: string;
  conflict?: Extract<RemoteSaveResult, { status: 'conflict' }>;
  savedNote?: string;
}
interface Documents {
  files: Record<string, OpenDocument>;
  open: (file: RemoteRef) => Promise<void>;
  edit: (id: string, content: string) => void;
  save: (id: string, remote?: RemoteDocument | null) => Promise<boolean>;
  reload: (id: string) => Promise<void>;
  forget: (id: string) => void;
  adopt: (file: RemoteRef, snapshot: RemoteDocument, note?: string) => void;
}
const inflight = new Map<string, Promise<void>>();
const generations = new Map<string, number>();
const nextGeneration = (id: string) => {
  const n = (generations.get(id) ?? 0) + 1;
  generations.set(id, n);
  return n;
};
export const useRemoteDocuments = create<Documents>((set, get) => ({
  files: {},
  open: async (file) => {
    const id = documentId(file);
    if (get().files[id]) return inflight.get(id);
    const generation = nextGeneration(id);
    const operation = (async () => {
      set((s) => ({
        files: {
          ...s.files,
          [id]: { ...file, id, content: '', dirty: false, status: 'loading' },
        },
      }));
      try {
        if (/\.(png|jpe?g|gif|webp)$/i.test(file.path)) {
          const image = await backend.readRemoteImage(file.hostId, file.path);
          if (get().files[id] && generations.get(id) === generation)
            set((s) => ({
              files: {
                ...s.files,
                [id]: { ...s.files[id], image, status: 'ready' },
              },
            }));
          return;
        }
        const snapshot = await backend.readRemote(file.hostId, file.path);
        if (get().files[id] && generations.get(id) === generation)
          set((s) => ({
            files: {
              ...s.files,
              [id]: {
                ...s.files[id],
                content: snapshot.content,
                snapshot,
                status: 'ready',
              },
            },
          }));
      } catch (e) {
        if (get().files[id] && generations.get(id) === generation)
          set((s) => ({
            files: {
              ...s.files,
              [id]: { ...s.files[id], status: 'error', error: String(e) },
            },
          }));
      }
    })();
    inflight.set(id, operation);
    try {
      await operation;
    } finally {
      if (inflight.get(id) === operation) inflight.delete(id);
    }
  },
  edit: (id, content) =>
    set((s) => {
      const d = s.files[id];
      return d
        ? {
            files: {
              ...s.files,
              [id]: {
                ...d,
                content,
                dirty: content !== d.snapshot?.content,
                status:
                  d.status === 'saving'
                    ? 'saving'
                    : d.conflict
                      ? 'conflict'
                      : 'ready',
              },
            },
          }
        : {};
    }),
  save: async (id, remote) => {
    const d = get().files[id];
    if (!d || !d.snapshot || d.status === 'saving') return false;
    const content = d.content;
    set((s) => ({
      files: {
        ...s.files,
        [id]: { ...s.files[id], status: 'saving', error: undefined },
      },
    }));
    try {
      const expected = remote === undefined ? d.snapshot : remote;
      const result = await backend.saveRemote(
        d.hostId,
        d.path,
        content,
        d.snapshot.bom,
        expected?.version ?? null,
        expected?.canonicalPath ?? null,
      );
      if (!get().files[id]) return false;
      if (result.status === 'conflict') {
        set((s) => ({
          files: {
            ...s.files,
            [id]: {
              ...s.files[id],
              status: 'conflict',
              conflict: result,
              error: undefined,
            },
          },
        }));
        return false;
      }
      invalidateDirectoryHost(d.hostId);
      if (typeof window !== 'undefined')
        window.dispatchEvent(
          new CustomEvent('rovide:remote-file-saved', {
            detail: { hostId: d.hostId, path: d.path },
          }),
        );
      set((s) => ({
        files: {
          ...s.files,
          [id]: {
            ...s.files[id],
            snapshot: result.document,
            dirty: s.files[id].content !== content,
            status: 'saved',
            error: undefined,
            conflict: undefined,
            savedNote: !result.atomic
              ? '已保存 · 非原子重命名（新文件）'
              : !result.durable
                ? '已原子替换；服务器未提供 fsync 确认'
                : '已保存',
          },
        },
      }));
      return true;
    } catch (e) {
      if (get().files[id])
        set((s) => ({
          files: {
            ...s.files,
            [id]: { ...s.files[id], status: 'error', error: String(e) },
          },
        }));
      return false;
    }
  },
  reload: async (id) => {
    const d = get().files[id];
    if (!d || d.status === 'saving') return;
    const generation = nextGeneration(id);
    set((s) => ({
      files: {
        ...s.files,
        [id]: { ...s.files[id], status: 'loading', error: undefined },
      },
    }));
    try {
      if (/\.(png|jpe?g|gif|webp)$/i.test(d.path)) {
        const image = await backend.readRemoteImage(d.hostId, d.path);
        if (get().files[id] && generations.get(id) === generation)
          set((s) => ({
            files: {
              ...s.files,
              [id]: { ...s.files[id], image, status: 'ready' },
            },
          }));
        return;
      }
      const snapshot = await backend.readRemote(d.hostId, d.path);
      if (get().files[id] && generations.get(id) === generation)
        set((s) => ({
          files: {
            ...s.files,
            [id]: {
              ...s.files[id],
              content: snapshot.content,
              snapshot,
              dirty: false,
              status: 'ready',
              conflict: undefined,
            },
          },
        }));
    } catch (e) {
      if (get().files[id] && generations.get(id) === generation)
        set((s) => ({
          files: {
            ...s.files,
            [id]: { ...s.files[id], status: 'error', error: String(e) },
          },
        }));
    }
  },
  forget: (id) => {
    nextGeneration(id);
    inflight.delete(id);
    set((s) => {
      const files = { ...s.files };
      delete files[id];
      return { files };
    });
  },
  adopt: (file, snapshot, note) =>
    set((s) => {
      const id = documentId(file),
        d = s.files[id];
      return {
        files: {
          ...s.files,
          [id]: d?.dirty
            ? d
            : {
                ...file,
                id,
                snapshot,
                content: snapshot.content,
                dirty: false,
                status: 'saved',
                savedNote: note,
              },
        },
      };
    }),
}));
export interface EditorGroup {
  id: string;
  files: RemoteRef[];
  active?: string;
}
interface Editors {
  groups: Record<string, EditorGroup>;
  right: Record<string, string>;
  width: number;
  create: () => string;
  open: (group: string, file: RemoteRef) => void;
  select: (group: string, id: string) => void;
  reorder: (group: string, source: string, target: string) => void;
  remove: (group: string, id: string) => void;
  attach: (group: string, scope: string) => void;
  detach: (group: string) => void;
  setWidth: (width: number) => void;
  closeGroup: (group: string) => void;
}
export const useRemoteEditors = create<Editors>()(
  persist(
    (set) => ({
      groups: {},
      right: {},
      width: 420,
      create: () => {
        const id = crypto.randomUUID();
        set((s) => ({ groups: { ...s.groups, [id]: { id, files: [] } } }));
        return id;
      },
      open: (group, file) => {
        const id = documentId(file);
        set((s) => {
          const g = s.groups[group] ?? { id: group, files: [] };
          return {
            groups: {
              ...s.groups,
              [group]: {
                ...g,
                files: g.files.some((f) => documentId(f) === id)
                  ? g.files
                  : [...g.files, file],
                active: id,
              },
            },
          };
        });
        void useRemoteDocuments.getState().open(file);
      },
      select: (group, id) =>
        set((s) => ({
          groups: { ...s.groups, [group]: { ...s.groups[group], active: id } },
        })),
      reorder: (group, source, target) =>
        set((s) => {
          const g = s.groups[group];
          if (!g) return s;
          const files = moveItem(
            g.files,
            g.files.findIndex((file) => documentId(file) === source),
            g.files.findIndex((file) => documentId(file) === target),
          );
          return files === g.files
            ? s
            : { groups: { ...s.groups, [group]: { ...g, files } } };
        }),
      remove: (group, id) =>
        set((s) => {
          const g = s.groups[group];
          if (!g) return {};
          const files = g.files.filter((f) => documentId(f) !== id);
          return {
            groups: {
              ...s.groups,
              [group]: {
                ...g,
                files,
                active:
                  g.active === id
                    ? files.at(-1) && documentId(files.at(-1)!)
                    : g.active,
              },
            },
          };
        }),
      attach: (group, scope) =>
        set((s) => {
          const existing = s.groups[s.right[scope]],
            g = s.groups[group];
          const files = [
            ...(g?.files ?? []),
            ...(existing?.files ?? []).filter(
              (f) => !g?.files.some((a) => documentId(a) === documentId(f)),
            ),
          ];
          const groups = { ...s.groups };
          if (existing && existing.id !== group) delete groups[existing.id];
          return {
            groups: {
              ...groups,
              [group]: {
                ...g,
                id: group,
                files,
                active: g?.active ?? (files[0] && documentId(files[0])),
              },
            },
            right: {
              ...Object.fromEntries(
                Object.entries(s.right).filter(([, id]) => id !== group),
              ),
              [scope]: group,
            },
          };
        }),
      detach: (group) =>
        set((s) => ({
          right: Object.fromEntries(
            Object.entries(s.right).filter(([, id]) => id !== group),
          ),
        })),
      closeGroup: (group) => {
        set((s) => {
          const groups = { ...s.groups };
          delete groups[group];
          return {
            groups,
            right: Object.fromEntries(
              Object.entries(s.right).filter(([, id]) => id !== group),
            ),
          };
        });
        releaseUnusedDocuments();
      },
      setWidth: (width) => set({ width }),
    }),
    {
      name: 'rovide:remote-editors',
      storage: createJSONStorage(() => appStorage),
      partialize: ({ groups, right, width }) => ({ groups, right, width }),
    },
  ),
);

export function releaseUnusedDocuments() {
  const used = new Set(
    Object.values(useRemoteEditors.getState().groups).flatMap((g) =>
      g.files.map(documentId),
    ),
  );
  for (const id of Object.keys(useRemoteDocuments.getState().files))
    if (!used.has(id)) useRemoteDocuments.getState().forget(id);
}
