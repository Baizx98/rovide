import { useState } from 'react';
import {
  Braces,
  Plus,
  Check,
  Play,
  ClipboardPaste,
  Trash2,
  TextCursorInput,
  Folder,
} from 'lucide-react';
import { useVaultData, type Snippet } from '../lib/ui-store';
import { useAppStore } from '../lib/store';
import {
  pasteSnippet,
  runSnippet,
  useTerminalStatus,
} from '../lib/terminal-runtime';
import { VaultToolbar } from './VaultToolbar';
import { VaultCard } from './VaultCard';
import { PropertyPanel, useDiscardGuard } from './PropertyPanel';
import { Button } from './ui/button';
import { Select } from './ui/Select';
import { Modal } from './Modal';
export function Snippets({ onSelect }: { onSelect: (id: string) => void }) {
  const data = useVaultData(),
    layouts = useAppStore((s) => s.layouts),
    statuses = useTerminalStatus((s) => s.sessions);
  const [query, setQuery] = useState(''),
    [pkg, setPkg] = useState(''),
    [editing, setEditing] = useState<Snippet | null>(null),
    [removing, setRemoving] = useState<Snippet | null>(null),
    [runner, setRunner] = useState<Snippet | null>(null),
    [targets, setTargets] = useState<string[]>([]),
    [results, setResults] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const saved = data.snippets.find((s) => s.id === editing?.id);
  const dirty = !!editing && JSON.stringify(editing) !== JSON.stringify(saved);
  const guard = useDiscardGuard(dirty);
  const open = (snippet: Snippet) =>
    guard.request(() => {
      setEditing({ ...snippet });
      setRunner(null);
      setError('');
    });
  const create = () =>
    open({
      id: crypto.randomUUID(),
      name: '',
      command: '',
      package: '',
      description: '',
    });
  const terminals = [
    ...new Map(
      Object.values(layouts)
        .flatMap((l) => l.tabs)
        .filter(
          (t) =>
            t.kind === 'terminal' &&
            ['connected', 'running'].includes(statuses[t.id]?.status) &&
            ['ssh', 'local', 'wsl'].includes(statuses[t.id]?.operation ?? ''),
        )
        .map((t) => [t.id, t]),
    ).values(),
  ];
  const packages = [
    ...new Set(
      data.snippets.map((s) => s.package).filter((s): s is string => !!s),
    ),
  ].sort();
  const filtered = data.snippets.filter(
    (s) =>
      (!pkg || s.package === pkg) &&
      [s.name, s.command, s.description, s.package]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const copy = (s: Snippet) =>
    void navigator.clipboard
      .writeText(s.command)
      .catch(() => setError('复制失败'));
  const use = (s: Snippet) =>
    guard.request(() => {
      setRunner(s);
      setTargets([]);
      setResults({});
    });
  const send = async (run: boolean) => {
    if (!runner) return;
    setBusy(true);
    const result: Record<string, string> = {};
    for (const id of targets) {
      try {
        if (run) await runSnippet(id, runner.command);
        else pasteSnippet(id, runner.command);
        result[id] = run ? '已发送执行请求' : '已粘贴';
      } catch (e) {
        result[id] = String(e);
      }
      setResults({ ...result });
    }
    setBusy(false);
  };
  return (
    <div className="snippet-editor-layout">
      <main className="host-library vault-library-page">
        <VaultToolbar
          query={query}
          onQuery={setQuery}
          placeholder="Search snippets"
          actions={
            <>
              <Select
                label="Snippet package"
                value={pkg}
                onChange={setPkg}
                options={[
                  { value: '', label: 'All packages' },
                  ...packages.map((p) => ({ value: p, label: p })),
                ]}
              />
              <Button size="sm" onClick={create}>
                <Plus size={14} />
                New Snippet
              </Button>
            </>
          }
        />
        <div className="snippet-library-grid">
          {editing && !saved && (
            <VaultCard
              title={editing.name || 'New Snippet'}
              icon={<Braces size={25} />}
              detail={<p>{editing.package || 'Script'}</p>}
              selected
              onOpen={() => {}}
              onEdit={() => {}}
              actions={[]}
            />
          )}
          {filtered.map((s) => (
            <VaultCard
              key={s.id}
              title={s.name}
              icon={<Braces size={25} />}
              detail={
                <>
                  <p>{s.description || s.command.split('\n')[0]}</p>
                  <small className="snippet-package">
                    {s.package || 'Unsorted'}
                  </small>
                </>
              }
              selected={editing?.id === s.id}
              onSelect={() => open(s)}
              onOpen={() => open(s)}
              onEdit={() => open(s)}
              actions={[
                { label: 'Edit', action: () => open(s) },
                { label: 'Paste / Run', action: () => use(s) },
                { label: 'Copy', action: () => copy(s) },
                {
                  label: 'Duplicate',
                  action: () =>
                    open({
                      ...s,
                      id: crypto.randomUUID(),
                      name: s.name + ' copy',
                    }),
                },
                {
                  label: 'Remove',
                  action: () => guard.request(() => setRemoving(s)),
                  danger: true,
                },
              ]}
            />
          ))}
        </div>
        {!filtered.length && !editing && (
          <div className="vault-empty-state">
            <Braces size={32} />
            <h2>
              {data.snippets.length ? '没有匹配的脚本' : '保存常用命令与脚本'}
            </h2>
            <p>按 Package 组织，随时 Paste 或 Run。</p>
          </div>
        )}
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
      </main>
      {runner ? (
        <PropertyPanel
          title="Paste / Run"
          source={runner.name}
          onClose={() => {
            if (!busy) setRunner(null);
          }}
          footer={
            <>
              <Button
                variant="outline"
                disabled={busy || !targets.length}
                onClick={() => void send(false)}
              >
                <ClipboardPaste size={14} />
                Paste
              </Button>
              <Button
                disabled={busy || !targets.length}
                onClick={() => void send(true)}
              >
                <Play size={14} />
                Run on {targets.length}
              </Button>
            </>
          }
        >
          <pre className="snippet-script-preview">{runner.command}</pre>
          <p className="key-help">
            选择已连接终端。Paste 不追加 Enter；Run 会发送脚本并追加
            Enter。发送完成不代表命令执行成功。
          </p>
          <div className="snippet-target-list">
            {terminals.map((t) => (
              <div key={t.id}>
                <label>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={targets.includes(t.id)}
                    onChange={(e) =>
                      setTargets((v) =>
                        e.target.checked
                          ? [...v, t.id]
                          : v.filter((id) => id !== t.id),
                      )
                    }
                  />
                  <span>
                    <strong>{t.title}</strong>
                    <small>
                      {statuses[t.id]?.cwd || t.directory || t.id.slice(0, 8)}
                    </small>
                  </span>
                </label>
                <button onClick={() => onSelect(t.id)}>打开终端</button>
                {results[t.id] && <p role="status">{results[t.id]}</p>}
              </div>
            ))}
          </div>
          {!terminals.length && (
            <p className="quiet-empty">请先打开并连接一个终端。</p>
          )}
        </PropertyPanel>
      ) : (
        editing && (
          <PropertyPanel
            title={saved ? 'Snippet Properties' : 'New Snippet'}
            source="Rovide Vault"
            onClose={() => guard.request(() => setEditing(null))}
            actions={
              editing.name.trim() &&
              editing.command.trim() &&
              dirty && (
                <button
                  className="icon-button"
                  aria-label="Save Snippet"
                  title="Save Snippet"
                  onClick={() => {
                    const value = {
                      ...editing,
                      name: editing.name.trim(),
                      package: editing.package?.trim(),
                    };
                    data.save(value);
                    setEditing(value);
                  }}
                >
                  <Check size={18} />
                </button>
              )
            }
            footer={
              saved ? (
                <Button
                  className="full-width-action"
                  disabled={dirty}
                  onClick={() => use(saved)}
                >
                  <Play size={14} />
                  Paste / Run
                </Button>
              ) : (
                <span className="key-help">填写后点击顶部对号保存。</span>
              )
            }
          >
            <section className="property-section">
              <label className="icon-field">
                <TextCursorInput size={15} />
                <input
                  aria-label="Snippet label"
                  placeholder="Action description"
                  value={editing.name}
                  onChange={(e) =>
                    setEditing({ ...editing, name: e.target.value })
                  }
                />
              </label>
              <label className="icon-field">
                <Folder size={15} />
                <input
                  aria-label="Snippet package"
                  placeholder="Package · 可选"
                  list="snippet-packages"
                  value={editing.package ?? ''}
                  onChange={(e) =>
                    setEditing({ ...editing, package: e.target.value })
                  }
                />
              </label>
              <datalist id="snippet-packages">
                {packages.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
              <textarea
                aria-label="Snippet description"
                rows={2}
                placeholder="Description · 可选"
                value={editing.description ?? ''}
                onChange={(e) =>
                  setEditing({ ...editing, description: e.target.value })
                }
              />
            </section>
            <section className="property-section">
              <h3>Script</h3>
              <textarea
                className="snippet-script-editor"
                aria-label="Snippet script"
                rows={12}
                spellCheck={false}
                placeholder="Shell command or script"
                value={editing.command}
                onChange={(e) =>
                  setEditing({ ...editing, command: e.target.value })
                }
              />
            </section>
          </PropertyPanel>
        )
      )}
      {guard.confirmation}
      <Modal
        open={!!removing}
        title="Remove snippet?"
        description="仅移除保存的脚本，不影响正在运行的终端。"
        onClose={() => setRemoving(null)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setRemoving(null)}>
            取消
          </Button>
          <Button
            onClick={() => {
              if (removing) {
                data.removeSnippet(removing.id);
                if (editing?.id === removing.id) setEditing(null);
              }
              setRemoving(null);
            }}
          >
            <Trash2 size={14} />
            Remove
          </Button>
        </div>
      </Modal>
    </div>
  );
}
