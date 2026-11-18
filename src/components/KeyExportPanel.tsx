import { t } from '../lib/i18n';
import { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Search,
  Upload,
  CheckCircle2,
  LoaderCircle,
  AlertCircle,
} from 'lucide-react';
import type { HostInventory, PublicKey, TerminalRequest } from '../lib/backend';
import {
  useTerminalStatus,
  startBackgroundUpload,
  type RuntimeStatus,
} from '../lib/terminal-runtime';
import { PropertyPanel } from './PropertyPanel';
import { HostIcon, HostSummary } from './HostIdentity';
import { Button } from './ui/button';
export function KeyExportPanel({
  keyFile,
  inventory,
  jobs,
  results,
  onResults,
  onJobs,
  onLaunch,
  onReturn,
  onBack,
}: {
  keyFile: PublicKey;
  inventory?: HostInventory;
  jobs: Record<string, string>;
  results: Record<string, RuntimeStatus>;
  onResults: (changes: Record<string, RuntimeStatus>) => void;
  onJobs: (jobs: Record<string, string>) => void;
  onLaunch: (r: TerminalRequest, title: string) => string | void;
  onReturn?: () => void;
  onBack: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const statuses = useTerminalStatus((s) => s.sessions);
  useEffect(() => {
    const capture = (
      state: ReturnType<typeof useTerminalStatus.getState>,
      previous?: ReturnType<typeof useTerminalStatus.getState>,
    ) => {
      const changes: Record<string, RuntimeStatus> = {};
      for (const id of Object.values(jobs)) {
        const status = state.sessions[id];
        if (status && ['closed', 'error'].includes(status.status))
          changes[id] = status;
        else if (!status && previous?.sessions[id])
          changes[id] = ['closed', 'error'].includes(
            previous.sessions[id].status,
          )
            ? previous.sessions[id]
            : {
                ...previous.sessions[id],
                status: 'closed',
                code: null,
                message: t('终端已关闭，上传结果未知。'),
              };
      }
      if (Object.keys(changes).length) onResults(changes);
    };
    capture(useTerminalStatus.getState());
    return useTerminalStatus.subscribe(capture);
  }, [jobs]);
  const hosts = (inventory?.hosts ?? []).filter((h) =>
    (h.name + ' ' + h.target).toLowerCase().includes(query.toLowerCase()),
  );
  const active = (id: string) =>
    ['running', 'connecting', 'connected'].includes(statuses[jobs[id]]?.status);
  const [launching, setLaunching] = useState(false);
  const start = async () => {
    setLaunching(true);
    const next = { ...jobs };
    const failures: Record<string, string> = {};
    for (const id of selected) {
      if (active(id)) continue;
      try {
        const host = inventory?.hosts.find((h) => h.id === id);
        const terminal = onLaunch(
          { type: 'upload', hostId: id, privatePath: keyFile.privatePath },
          'Export public key · ' + (host?.name ?? id),
        );
        if (typeof terminal !== 'string') throw Error(t('无法创建上传终端'));
        next[id] = terminal;
        onJobs({ ...next });
        await startBackgroundUpload(terminal);
      } catch (e) {
        failures[id] = String(e);
      }
    }
    onJobs(next);
    setErrors(failures);
    setLaunching(false);
    onReturn?.();
  };
  return (
    <PropertyPanel
      title="Export to host"
      source={keyFile.name}
      onClose={onBack}
      footer={
        <Button
          className="full-width-action"
          disabled={launching || !selected.some((id) => !active(id))}
          onClick={() => void start()}
        >
          <Upload size={14} />
          Upload to {selected.length} hosts
        </Button>
      }
    >
      <button className="credential-add" onClick={onBack}>
        <ArrowLeft size={14} />
        Key properties
      </button>
      <p className="key-help">
        {t(
          '选择目标主机，将公钥安装至对应用户的 authorized_keys。需要认证时，打开上传终端继续。',
        )}
      </p>
      <label className="library-search export-host-search">
        <Search size={14} />
        <input
          aria-label={t('搜索导出目标')}
          placeholder="Search hosts"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <label className="export-select-all">
        <input
          type="checkbox"
          checked={
            hosts.length > 0 && hosts.every((h) => selected.includes(h.id))
          }
          onChange={(e) =>
            setSelected((v) =>
              e.target.checked
                ? [...new Set([...v, ...hosts.map((h) => h.id)])]
                : v.filter((id) => !hosts.some((h) => h.id === id)),
            )
          }
        />
        Select all
      </label>
      <div className="export-host-list">
        {hosts.map((host) => {
          const id = jobs[host.id];
          const status = statuses[id] ?? results[id];
          const success = status?.status === 'closed' && status.code === 0;
          const failed =
            errors[host.id] ||
            status?.status === 'error' ||
            (status?.status === 'closed' && status.code !== 0);
          return (
            <div className="export-host-row" key={host.id}>
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(host.id)}
                  onChange={(e) =>
                    setSelected((v) =>
                      e.target.checked
                        ? [...v, host.id]
                        : v.filter((id) => id !== host.id),
                    )
                  }
                />
                <HostIcon host={host} size={23} />
                <span>
                  <strong>{host.name}</strong>
                  <HostSummary host={host} />
                </span>
              </label>
              {(id || failed) && (
                <div
                  className={
                    'export-result ' +
                    (success ? 'success' : failed ? 'failed' : '')
                  }
                  role="status"
                >
                  {success ? (
                    <CheckCircle2 size={13} />
                  ) : failed ? (
                    <AlertCircle size={13} />
                  ) : (
                    <LoaderCircle className="spin" size={13} />
                  )}
                  <span>
                    {success
                      ? t('公钥已安装')
                      : failed
                        ? errors[host.id] || status?.message || t('上传失败')
                        : t('上传中 · 如需认证请打开终端')}
                  </span>
                  {id && (
                    <button
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent('rovide:terminal-select', {
                            detail: id,
                          }),
                        )
                      }
                    >
                      {t('打开终端')}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {!hosts.length && <p className="quiet-empty">{t('没有可选择的主机')}</p>}
    </PropertyPanel>
  );
}
