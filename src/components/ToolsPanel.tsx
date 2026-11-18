import { t } from '../lib/i18n';
import { useEffect, useState } from 'react';
import { Braces, FileCode2, Plug, Plus, Trash2, Wand2 } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './ui/button';
import {
  useToolsStore,
  type ToolConfig,
  type ToolKind,
} from '../lib/tools-store';
const categories = [
  {
    kind: 'skill' as const,
    label: '技能',
    icon: Wand2,
    placeholder: '技能目录的绝对路径',
    description: '保存本机技能目录引用，供后续 Agent Adapter 加载。',
  },
  {
    kind: 'instruction' as const,
    label: '指令',
    icon: FileCode2,
    placeholder: '输入可复用的指令内容',
    description: '保存常用指令，可直接插入当前会话草稿。',
  },
  {
    kind: 'mcp' as const,
    label: 'MCP 服务器',
    icon: Plug,
    placeholder: '例如：{"command":"npx","args":["server-package"]}',
    description: '保存 MCP 服务器配置；此版本尚不启动 MCP 连接。',
  },
];
export function ToolsPanel({ onInsert }: { onInsert: (text: string) => void }) {
  const store = useToolsStore();
  const [category, setCategory] = useState<ToolKind | null>(null);
  const [editing, setEditing] = useState<Partial<ToolConfig> | null>(null);
  const [error, setError] = useState('');
  const current = categories.find((c) => c.kind === category);
  useEffect(() => {
    setEditing(null);
    setError('');
  }, [category]);
  return (
    <section className="tools-section">
      <div className="sidebar-label">{t('工具')}</div>
      <div>
        {categories.map((item) => (
          <button
            className="tool-nav-row"
            key={item.kind}
            onClick={() => setCategory(item.kind)}
          >
            <item.icon size={15} />
            <span>{t(item.label)}</span>
            <small>
              {
                store.items.filter((i) => i.kind === item.kind && i.enabled)
                  .length
              }
            </small>
          </button>
        ))}
      </div>
      <Modal
        title={t(current?.label ?? '工具')}
        description={t(current?.description ?? '')}
        open={!!category}
        onClose={() => setCategory(null)}
      >
        <div className="tool-config-list">
          {store.items
            .filter((i) => i.kind === category)
            .map((item) => (
              <div className="tool-config-row" key={item.id}>
                <Braces size={15} />
                <button
                  className="tool-config-name"
                  onClick={() => {
                    setEditing(item);
                    setError('');
                  }}
                >
                  {item.name}
                  <small>{item.enabled ? t('已配置') : t('已停用')}</small>
                </button>
                {category === 'instruction' && (
                  <button
                    className="text-button"
                    onClick={() => {
                      onInsert(item.value);
                      setCategory(null);
                    }}
                  >
                    {t('插入草稿')}
                  </button>
                )}
                <button
                  className="icon-button"
                  aria-label={t('移除工具 {0}', item.name)}
                  onClick={() => store.remove(item.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
        </div>
        {editing ? (
          <form
            className="tool-editor"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                if (category === 'mcp') {
                  const config = JSON.parse(editing.value ?? '');
                  if (
                    !config ||
                    typeof config !== 'object' ||
                    Array.isArray(config) ||
                    (!config.command && !config.url)
                  )
                    throw Error(t('MCP 配置需要 command 或 url 字段。'));
                }
                store.save({
                  id: editing.id,
                  kind: category!,
                  name: editing.name ?? '',
                  value: editing.value ?? '',
                  enabled: editing.enabled ?? true,
                });
                setEditing(null);
                setError('');
              } catch (e) {
                setError(String(e));
              }
            }}
          >
            <label className="form-field">
              {t('名称')}
              <input
                required
                value={editing.name ?? ''}
                onChange={(e) =>
                  setEditing((v) => ({ ...v, name: e.target.value }))
                }
              />
            </label>
            <label className="form-field">
              {category === 'skill' ? t('目录') : t('内容')}
              <textarea
                required
                value={editing.value ?? ''}
                placeholder={t(current?.placeholder ?? '')}
                onChange={(e) =>
                  setEditing((v) => ({ ...v, value: e.target.value }))
                }
              />
            </label>
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={editing.enabled ?? true}
                onChange={(e) =>
                  setEditing((v) => ({ ...v, enabled: e.target.checked }))
                }
              />
              {t('启用此配置')}
            </label>
            {error && (
              <p className="inline-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditing(null)}
              >
                {t('取消')}
              </Button>
              <Button type="submit">{t('保存')}</Button>
            </div>
          </form>
        ) : (
          <div className="dialog-actions">
            <Button
              size="sm"
              onClick={() => setEditing({ kind: category!, enabled: true })}
            >
              <Plus size={14} />
              {t('添加 {0}', t(current?.label ?? '工具'))}
            </Button>
          </div>
        )}
      </Modal>
    </section>
  );
}
