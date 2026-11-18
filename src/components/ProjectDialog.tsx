import { t } from '../lib/i18n';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { useAppStore } from '../lib/store';
import type { Host } from '../lib/backend';
import type { Workspace } from '../lib/workspace';
import type { EnvironmentInventory } from './EnvironmentPanel';
import { DirectoryPicker } from './DirectoryPicker';
import { backend, desktop } from '../lib/backend';
export interface ProjectDialogData {
  project?: Workspace;
  kind?: 'ssh' | 'local' | 'wsl';
  distribution?: string;
}
export function ProjectDialog({
  data,
  hosts,
  environments,
  onClose,
  onDone,
}: {
  data: ProjectDialogData | null;
  hosts: Host[];
  environments?: EnvironmentInventory;
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const [kind, setKind] = useState<'ssh' | 'local' | 'wsl'>('ssh');
  const [name, setName] = useState('');
  const [hostId, setHostId] = useState('');
  const [distribution, setDistribution] = useState('');
  const [directory, setDirectory] = useState('');
  const [error, setError] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    generation.current++;
    setBusy(false);
    setBrowsing(false);
    if (data) {
      const kind = data.project?.kind ?? data.kind ?? 'ssh';
      setKind(kind);
      setName(data.project?.name ?? '');
      setHostId(data.project?.hostId ?? hosts[0]?.id ?? '');
      setDistribution(
        data.project?.distribution ??
          data.distribution ??
          environments?.wslDistributions[0] ??
          '',
      );
      setDirectory(
        data.project?.directory ??
          (kind === 'local' ? (environments?.localHome ?? '') : ''),
      );
      setError('');
    }
  }, [data]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const token = generation.current;
    const h = hosts.find((h) => h.id === hostId);
    if (kind === 'ssh' && !h) {
      setError(t('请选择 SSH 主机。'));
      return;
    }
    const input = {
      kind,
      name,
      hostId: kind === 'ssh' ? hostId : undefined,
      host:
        kind === 'ssh'
          ? h!.target
          : kind === 'wsl'
            ? distribution
            : (environments?.localName ?? t('本机')),
      username: h?.username ?? 'default',
      port: String(h?.port ?? 22),
      directory,
      distribution: kind === 'wsl' ? distribution : undefined,
    };
    try {
      setBusy(true);
      setError('');
      if (desktop)
        await backend.readProject(
          input.hostId,
          directory,
          '',
          'list',
          kind,
          input.distribution,
        );
      if (token !== generation.current) return;
      if (data?.project)
        useAppStore.getState().updateWorkspace(data.project.id, input);
      else useAppStore.getState().addWorkspace(input);
      const id = data?.project?.id ?? useAppStore.getState().activeId!;
      onClose();
      onDone(id);
    } catch (e) {
      if (token === generation.current) setError(String(e));
    } finally {
      if (token === generation.current) setBusy(false);
    }
  };
  return (
    <Modal
      title={data?.project ? t('项目设置') : t('添加项目')}
      description=""
      open={!!data}
      onClose={onClose}
    >
      <form onSubmit={(e) => void submit(e)}>
        <div className="project-type-selector" role="tablist">
          {(['ssh', 'wsl', 'local'] as const).map((k) => (
            <button
              key={k}
              role="tab"
              type="button"
              aria-selected={kind === k}
              onClick={() => {
                setKind(k);
                setDirectory(
                  k === 'local' ? (environments?.localHome ?? '') : '',
                );
              }}
            >
              {{ ssh: 'SSH', wsl: 'WSL', local: t('本地') }[k]}
            </button>
          ))}
        </div>
        <label className="form-field">
          {t('项目名称')}
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
          />
        </label>
        {kind === 'ssh' && (
          <label className="form-field">
            {t('主机')}
            <select
              required
              value={hostId}
              onChange={(e) => setHostId(e.target.value)}
            >
              <option value="" disabled>
                {t('选择主机')}
              </option>
              {hosts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'wsl' && (
          <label className="form-field">
            {t('发行版')}
            <select
              required
              value={distribution}
              onChange={(e) => setDistribution(e.target.value)}
            >
              <option value="" disabled>
                {t('选择发行版')}
              </option>
              {environments?.wslDistributions.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
        )}
        <label className="form-field">
          {t('项目目录')}
          <input
            required
            value={directory}
            onChange={(e) => setDirectory(e.target.value)}
            placeholder={
              kind === 'local' ? 'C:\\projects\\app' : '/home/user/project'
            }
          />
        </label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={
            !desktop ||
            busy ||
            (kind === 'ssh' && !hostId) ||
            (kind === 'wsl' && !distribution)
          }
          onClick={() => setBrowsing(true)}
        >
          {t('浏览目录…')}
        </Button>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <Button type="button" variant="outline" onClick={onClose}>
            {t('取消')}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? t('验证目录…') : t('保存')}
          </Button>
        </div>
      </form>
      <DirectoryPicker
        open={browsing}
        source={{
          kind,
          hostId: kind === 'ssh' ? hostId : undefined,
          distribution: kind === 'wsl' ? distribution : undefined,
        }}
        initial={
          directory ||
          (kind === 'local' ? (environments?.localHome ?? 'C:\\') : '/')
        }
        onClose={() => setBrowsing(false)}
        onSelect={setDirectory}
      />
    </Modal>
  );
}
