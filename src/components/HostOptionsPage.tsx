import { t, ui } from '../lib/i18n';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, Plus, Trash2 } from 'lucide-react';
import type { Host, HostInventory, HostProxy } from '../lib/backend';
import { PropertyPanel, useDiscardGuard } from './PropertyPanel';
import { HostIcon, HostSummary } from './HostIdentity';
import { Button } from './ui/button';
import { Select } from './ui/Select';

// These pages edit a local draft. Only Save applies it to the parent Host form.
export function HostOptionFrame({
  title,
  source = ui('Host Properties', '主机属性'),
  dirty,
  valid,
  onDirty,
  onBack,
  onSave,
  children,
  footer,
}: {
  title: string;
  source?: string;
  dirty: boolean;
  valid: boolean;
  onDirty: (dirty: boolean) => void;
  onBack: () => void;
  onSave: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const guard = useDiscardGuard(dirty);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  const back = () => guard.request(onBack);
  return (
    <>
      <PropertyPanel
        title={title}
        source={source}
        onClose={back}
        onBack={back}
        actions={
          <Button
            size="sm"
            className="host-option-save"
            disabled={!valid}
            onClick={onSave}
          >
            {ui('Save', '保存')}
          </Button>
        }
        footer={footer}
      >
        {children}
      </PropertyPanel>
      {guard.confirmation}
    </>
  );
}

export function HostOptionsPage({
  page,
  host,
  inventory,
  proxyPassword,
  onBack,
  onApply,
  onDirty,
}: {
  page: 'chain' | 'proxy' | 'environment';
  host: Host;
  inventory?: HostInventory;
  proxyPassword?: string;
  onBack: () => void;
  onApply: (patch: Partial<Host>, password?: string) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [nodes, setNodes] = useState(host.jumpHosts ?? []);
  const [choosing, setChoosing] = useState(false);
  const [proxy, setProxy] = useState<HostProxy>(
    host.proxy ?? { protocol: 'http', hostname: '', port: 3128, username: '' },
  );
  const [port, setPort] = useState(String(proxy.port));
  const [password, setPassword] = useState(proxyPassword ?? '');
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [variables, setVariables] = useState(() =>
    (host.environment ?? '')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const i = line.indexOf('=');
        return { name: line.slice(0, i), value: line.slice(i + 1) };
      }),
  );
  const [dirty, setDirty] = useState(false);
  const [touchedVariables, setTouchedVariables] = useState<number[]>([]);
  const variableFields = useRef<Array<HTMLInputElement | null>>([]);
  const newVariable = useRef<number>(undefined);
  const variableId = useId();
  useEffect(() => {
    if (newVariable.current === undefined) return;
    variableFields.current[newVariable.current]?.focus();
    newVariable.current = undefined;
  }, [variables.length]);
  const environmentRows = variables.filter((v) => v.name || v.value);
  const environmentText = environmentRows
    .map((v) => v.name + '=' + v.value)
    .join('\n');
  const variableErrors = variables.map((v) => {
    if (!v.name && !v.value) return '';
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v.name))
      return ui(
        'Start the name with a letter or underscore and use only letters, numbers, or underscores.',
        '变量名须以字母或下划线开头，且只包含字母、数字或下划线。',
      );
    if (environmentRows.filter((row) => row.name === v.name).length > 1)
      return ui('This variable name is already used.', '此变量名已重复。');
    if (/[\x00-\x1f]/.test(v.value))
      return ui(
        'The value contains a control character.',
        '变量值包含控制字符。',
      );
    return '';
  });
  const change = (action: () => void) => {
    action();
    setDirty(true);
  };
  const chainHosts = nodes.map((id) =>
    inventory?.hosts.find((h) => h.id === id),
  );
  const candidates = (inventory?.hosts ?? []).filter(
    (h) =>
      h.id !== host.id &&
      !nodes.includes(h.id) &&
      !h.jumpHosts?.length &&
      !h.proxyJump &&
      !h.proxyCommand &&
      !h.proxy,
  );
  const valid =
    page === 'chain'
      ? nodes.length <= 8 && chainHosts.every(Boolean)
      : page === 'proxy'
        ? !!proxy.hostname.trim() &&
          !/[\s\x00-\x1f/@\\]/.test(proxy.hostname) &&
          /^\d+$/.test(port) &&
          +port > 0 &&
          +port <= 65535 &&
          !/[\x00-\x1f]/.test(proxy.username + password) &&
          (!password || !!proxy.username) &&
          new TextEncoder().encode(proxy.username).length <= 255 &&
          new TextEncoder().encode(password).length <= 255 &&
          (proxy.protocol !== 'http' || !proxy.username.includes(':'))
        : variableErrors.every((error) => !error);
  const save = () => {
    if (!valid) return;
    if (page === 'chain')
      onApply({
        jumpHosts: nodes,
        proxyJump: null,
        ...(nodes.length ? { proxy: null, proxyCommand: null } : {}),
      });
    else if (page === 'proxy')
      onApply(
        {
          proxy: { ...proxy, hostname: proxy.hostname.trim(), port: +port },
          proxyCommand: null,
          proxyJump: null,
          jumpHosts: [],
        },
        passwordChanged ? password : proxyPassword,
      );
    else onApply({ environment: environmentText });
  };
  return (
    <HostOptionFrame
      title={
        page === 'chain'
          ? ui('Host Chaining', '跳板链')
          : page === 'proxy'
            ? ui('Proxy', '代理')
            : ui('Environment Variables', '环境变量')
      }
      dirty={
        page === 'environment'
          ? environmentText !==
            (host.environment ?? '').split('\n').filter(Boolean).join('\n')
          : dirty
      }
      valid={valid}
      onDirty={onDirty}
      onBack={onBack}
      onSave={save}
      footer={
        page === 'chain' ? (
          <Button
            className="host-option-clear"
            variant="outline"
            onClick={() => change(() => setNodes([]))}
          >
            {ui('Clear', '清除')}
          </Button>
        ) : undefined
      }
    >
      {page === 'chain' ? (
        <>
          <section className="property-section">
            <p className="key-help">{t('按顺序添加跳板，连接至目标主机。')}</p>
            <button
              className="chain-add"
              disabled={nodes.length >= 8}
              onClick={() => setChoosing((v) => !v)}
            >
              <Plus size={15} />
              {ui('Add a Host', '添加主机')}
            </button>
          </section>
          {choosing && (
            <section
              className="property-section chain-picker"
              aria-label={t('选择跳板主机')}
            >
              {candidates.map((h) => (
                <button
                  key={h.id}
                  onClick={() =>
                    change(() => {
                      setNodes((v) => [...v, h.id]);
                      setChoosing(false);
                    })
                  }
                >
                  <HostIcon host={h} size={24} />
                  <span>
                    <strong>{h.name}</strong>
                    <HostSummary host={h} />
                  </span>
                  <Plus size={14} />
                </button>
              ))}
              {!candidates.length && (
                <p className="key-help">
                  {t(
                    '没有可添加的主机。请先在 Hosts 中保存一个未配置代理或跳板链的主机。',
                  )}
                </p>
              )}
            </section>
          )}
          <div className="host-chain-path">
            {chainHosts.map((h, i) => (
              <div className="host-chain-step" key={nodes[i]}>
                <div className="host-chain-card">
                  <HostIcon host={h} size={26} />
                  <span>
                    <strong>{h?.name ?? t('主机不可用')}</strong>
                    {h && <HostSummary host={h} />}
                  </span>
                  <button
                    className="icon-button node-remove"
                    aria-label={t('移除跳板 {0}', i + 1)}
                    onClick={() =>
                      change(() => setNodes((v) => v.filter((_, j) => i !== j)))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <ArrowDown size={17} />
              </div>
            ))}
            <div className="host-chain-card destination">
              <HostIcon host={host} size={26} />
              <span>
                <strong>
                  {host.name || host.target || ui('Destination', '目标主机')}
                </strong>
                <HostSummary host={host} />
              </span>
            </div>
          </div>
        </>
      ) : page === 'proxy' ? (
        <section className="property-section proxy-form">
          {host.proxyCommand && !host.proxy && (
            <p className="key-help">
              {t('此主机使用旧版 ProxyCommand；保存后将替换为以下代理配置。')}
            </p>
          )}
          <Select
            label={ui('Proxy protocol', '代理协议')}
            value={proxy.protocol}
            options={[
              { value: 'http', label: 'HTTP' },
              { value: 'socks5', label: 'SOCKS5' },
            ]}
            onChange={(protocol) =>
              change(() => {
                setProxy((p) => ({
                  ...p,
                  protocol: protocol as HostProxy['protocol'],
                }));
                setPort(protocol === 'http' ? '3128' : '1080');
              })
            }
          />
          <div className="proxy-address-row">
            <input
              aria-label={ui('Proxy hostname', '代理地址')}
              placeholder={ui('Hostname', '主机名')}
              value={proxy.hostname}
              onChange={(e) =>
                change(() =>
                  setProxy((p) => ({ ...p, hostname: e.target.value })),
                )
              }
            />
            <input
              aria-label={ui('Proxy port', '代理端口')}
              placeholder={ui('Port', '端口')}
              inputMode="numeric"
              value={port}
              onChange={(e) => change(() => setPort(e.target.value))}
            />
          </div>
          <input
            aria-label={ui('Proxy username', '代理用户名')}
            placeholder={ui('Username', '用户名')}
            autoComplete="off"
            value={proxy.username}
            onChange={(e) =>
              change(() =>
                setProxy((p) => ({ ...p, username: e.target.value })),
              )
            }
          />
          <input
            aria-label={ui('Proxy password', '代理密码')}
            placeholder={ui('Password', '密码')}
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) =>
              change(() => {
                setPassword(e.target.value);
                setPasswordChanged(true);
              })
            }
          />
          {host.proxy?.hasPassword &&
            !passwordChanged &&
            proxyPassword === undefined && (
              <p className="key-help">{t('已保存密码')}</p>
            )}
          {!valid && (
            <p className="field-hint">
              {t('请输入有效的地址和端口；填写密码时需同时填写用户名。')}
            </p>
          )}
        </section>
      ) : (
        <>
          <section className="property-section">
            <p className="key-help">
              {t('设置远端环境变量，需服务器允许 AcceptEnv。')}
            </p>
            <button
              className="chain-add"
              onClick={() => {
                newVariable.current = variables.length;
                setVariables((v) => [...v, { name: '', value: '' }]);
              }}
            >
              <Plus size={15} />
              {ui('Add a variable', '添加变量')}
            </button>
          </section>
          {variables.map((v, i) => (
            <section
              className="property-section host-variable-card"
              key={i}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget))
                  setTouchedVariables((indices) =>
                    indices.includes(i) ? indices : [...indices, i],
                  );
              }}
            >
              <button
                className="icon-button variable-remove"
                aria-label={t('删除变量 {0}', i + 1)}
                onClick={() => {
                  setVariables((v) => v.filter((_, j) => j !== i));
                  setTouchedVariables((indices) =>
                    indices
                      .filter((index) => index !== i)
                      .map((index) => (index > i ? index - 1 : index)),
                  );
                }}
              >
                <Trash2 size={14} />
              </button>
              <input
                ref={(element) => {
                  variableFields.current[i] = element;
                }}
                aria-label={t('变量名 {0}', i + 1)}
                aria-describedby={
                  touchedVariables.includes(i) && variableErrors[i]
                    ? variableId + '-' + i
                    : undefined
                }
                placeholder={ui('Variable', '变量')}
                value={v.name}
                onChange={(e) =>
                  change(() =>
                    setVariables((values) =>
                      values.map((v, j) =>
                        j === i ? { ...v, name: e.target.value } : v,
                      ),
                    ),
                  )
                }
              />
              <input
                aria-label={t('变量值 {0}', i + 1)}
                aria-describedby={
                  touchedVariables.includes(i) && variableErrors[i]
                    ? variableId + '-' + i
                    : undefined
                }
                placeholder={ui('Value', '值')}
                value={v.value}
                onChange={(e) =>
                  change(() =>
                    setVariables((values) =>
                      values.map((v, j) =>
                        j === i ? { ...v, value: e.target.value } : v,
                      ),
                    ),
                  )
                }
              />
              {touchedVariables.includes(i) && variableErrors[i] && (
                <p
                  id={variableId + '-' + i}
                  role="alert"
                  className="inline-error"
                >
                  {variableErrors[i]}
                </p>
              )}
            </section>
          ))}
        </>
      )}
    </HostOptionFrame>
  );
}
