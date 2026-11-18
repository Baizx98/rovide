import { beforeEach, describe, it, expect, vi } from 'vitest';
const api = vi.hoisted(() => ({
  readRemote: vi.fn(),
  saveRemote: vi.fn(),
  memory: new Map<string, string>(),
}));
vi.mock('./backend', () => ({ backend: api }));
vi.mock('./app-storage', () => ({
  appStorage: {
    getItem: (k: string) => api.memory.get(k) ?? null,
    setItem: (k: string, v: string) => api.memory.set(k, v),
    removeItem: (k: string) => api.memory.delete(k),
  },
}));
import {
  documentId,
  useRemoteDocuments,
  useRemoteEditors,
} from './remote-documents';
import type { RemoteDocument } from './backend';
const file = { hostId: 'server-a', path: '/project/main.ts' };
const snapshot = (content = 'original'): RemoteDocument => ({
  path: file.path,
  canonicalPath: file.path,
  content,
  bom: false,
  version: {
    hash: content,
    size: content.length,
    permissions: 0o100640,
    uid: 1,
    gid: 1,
    modified: 1,
  },
});
beforeEach(() => {
  for (const id of Object.keys(useRemoteDocuments.getState().files))
    useRemoteDocuments.getState().forget(id);
  useRemoteEditors.setState({ groups: {}, right: {} });
  api.readRemote.mockReset();
  api.saveRemote.mockReset();
  api.memory.clear();
  api.readRemote.mockResolvedValue(snapshot());
});
describe('remote documents', () => {
  it('deduplicates loading and keys documents by host and path', async () => {
    await Promise.all([
      useRemoteDocuments.getState().open(file),
      useRemoteDocuments.getState().open(file),
    ]);
    expect(api.readRemote).toHaveBeenCalledTimes(1);
    await useRemoteDocuments.getState().open({ ...file, hostId: 'server-b' });
    expect(Object.keys(useRemoteDocuments.getState().files)).toHaveLength(2);
    useRemoteDocuments.getState().edit(documentId(file), 'edited');
    expect(api.saveRemote).not.toHaveBeenCalled();
    expect(
      useRemoteDocuments.getState().files[
        documentId({ ...file, hostId: 'server-b' })
      ].content,
    ).toBe('original');
  });
  it('preserves edits typed during asynchronous save', async () => {
    const s = useRemoteDocuments.getState();
    await s.open(file);
    const id = documentId(file);
    s.edit(id, 'sent');
    let resolve!: (value: unknown) => void;
    api.saveRemote.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const saving = s.save(id);
    s.edit(id, 'newer edits');
    resolve({
      status: 'saved',
      document: snapshot('sent'),
      atomic: true,
      durable: true,
    });
    expect(await saving).toBe(true);
    expect(useRemoteDocuments.getState().files[id]).toMatchObject({
      content: 'newer edits',
      dirty: true,
      snapshot: { content: 'sent' },
    });
  });
  it('retains unsaved text on disconnect/failure and retries in the same document', async () => {
    const s = useRemoteDocuments.getState();
    await s.open(file);
    const id = documentId(file);
    s.edit(id, 'buffer');
    api.saveRemote.mockRejectedValueOnce(new Error('disconnected'));
    expect(await s.save(id)).toBe(false);
    expect(useRemoteDocuments.getState().files[id]).toMatchObject({
      content: 'buffer',
      dirty: true,
      status: 'error',
    });
    api.saveRemote.mockResolvedValueOnce({
      status: 'saved',
      document: snapshot('buffer'),
      atomic: true,
      durable: true,
    });
    expect(await s.save(id)).toBe(true);
    expect(Object.keys(useRemoteDocuments.getState().files)).toEqual([id]);
    expect(useRemoteDocuments.getState().files[id].dirty).toBe(false);
  });
  it('never overwrites a conflict until the displayed remote version is explicitly selected', async () => {
    const s = useRemoteDocuments.getState();
    await s.open(file);
    const id = documentId(file);
    s.edit(id, 'mine');
    api.saveRemote.mockResolvedValueOnce({
      status: 'conflict',
      remote: snapshot('theirs'),
      reason: 'changed',
    });
    expect(await s.save(id)).toBe(false);
    expect(useRemoteDocuments.getState().files[id]).toMatchObject({
      content: 'mine',
      dirty: true,
      status: 'conflict',
    });
    expect(api.saveRemote).toHaveBeenCalledTimes(1);
    api.saveRemote.mockResolvedValueOnce({
      status: 'saved',
      document: snapshot('mine'),
      atomic: true,
      durable: true,
    });
    expect(await s.save(id, snapshot('theirs'))).toBe(true);
    expect(api.saveRemote.mock.calls[1][4].hash).toBe('theirs');
  });
  it('ignores stale reads when a closed file is reopened', async () => {
    let resolve!: (d: RemoteDocument) => void;
    api.readRemote.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const s = useRemoteDocuments.getState(),
      old = s.open(file);
    s.forget(documentId(file));
    await s.open(file);
    s.edit(documentId(file), 'new draft');
    resolve(snapshot('old late result'));
    await old;
    expect(useRemoteDocuments.getState().files[documentId(file)].content).toBe(
      'new draft',
    );
  });
  it('moves a group without serializing file contents or losing its document identity', async () => {
    const e = useRemoteEditors.getState(),
      g = e.create();
    e.open(g, file);
    await useRemoteDocuments.getState().open(file);
    useRemoteDocuments
      .getState()
      .edit(documentId(file), 'private unsaved buffer');
    e.attach(g, 'terminal-scope');
    e.detach(g);
    e.attach(g, 'another-terminal');
    expect(useRemoteEditors.getState().groups[g].active).toBe(documentId(file));
    expect(useRemoteDocuments.getState().files[documentId(file)].dirty).toBe(
      true,
    );
    expect([...api.memory.values()].join('')).not.toContain(
      'private unsaved buffer',
    );
    e.closeGroup(g);
    expect(useRemoteDocuments.getState().files).toEqual({});
  });
  it('reorders editor files without replacing the active document', () => {
    const editors = useRemoteEditors.getState();
    const group = editors.create();
    const other = { ...file, path: '/second.txt' };
    editors.open(group, file);
    editors.open(group, other);
    editors.reorder(group, documentId(other), documentId(file));
    expect(useRemoteEditors.getState().groups[group]).toMatchObject({
      files: [other, file],
      active: documentId(other),
    });
  });
});
