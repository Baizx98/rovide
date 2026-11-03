import { useEffect, useState, type ReactNode } from 'react';
import { ArrowDown, Plus, Trash2 } from 'lucide-react';
import type { Host, HostInventory, HostProxy } from '../lib/backend';
import { PropertyPanel, useDiscardGuard } from './PropertyPanel';
import { HostIcon, HostSummary } from './HostIdentity';
import { Button } from './ui/button';
import { Select } from './ui/Select';

// These pages edit a local draft. Only Save applies it to the parent Host form.
function HostOptionFrame({
  title,
  dirty,
  valid,
  onDirty,
  onBack,
  onSave,
  children,
  footer,
}: {
  title: string;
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
        source="Host Properties"
        onClose={back}
        onBack={back}
        actions={
          <Button
            size="sm"
            className="host-option-save"
            disabled={!valid}
            onClick={onSave}
          >
            Save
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
        : variables.every(
            (v) =>
              /^[A-Za-z_][A-Za-z0-9_]*$/.test(v.name) &&
              !/[\x00-\x1f]/.test(v.value),
          ) && new Set(variables.map((v) => v.name)).size === variables.length;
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
    else
      onApply({
        environment: variables.map((v) => `${v.name}=${v.value}`).join('\n'),
      });
  };
  return (
    <HostOptionFrame
      title={
        page === 'chain'
          ? 'Host Chaining'
          : page === 'proxy'
            ? 'Proxy'
            : 'Environment Variables'
      }
      dirty={dirty}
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
            Clear
          </Button>
        ) : undefined
      }
    >
      {page === 'chain' ? (
        <>
          <section className="property-section">
            <p className="key-help">
              按顺序添加跳板主机，连接将沿此链路到达目标主机。每个节点使用自己的
              SSH 凭据。
            </p>
            <button
              className="chain-add"
              disabled={nodes.length >= 8}
              onClick={() => setChoosing((v) => !v)}
            >
              <Plus size={15} />
              Add a Host
            </button>
          </section>
          {choosing && (
            <section
              className="property-section chain-picker"
              aria-label="选择跳板主机"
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
                  没有可添加的主机。请先在 Hosts
                  中保存一个未配置代理或跳板链的主机。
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
                    <strong>{h?.name ?? '主机不可用'}</strong>
                    {h && <HostSummary host={h} />}
                  </span>
                  <button
                    className="icon-button node-remove"
                    aria-label={`移除跳板 ${i + 1}`}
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
                <strong>{host.name || host.target || 'Destination'}</strong>
                <HostSummary host={host} />
              </span>
            </div>
          </div>
        </>
      ) : page === 'proxy' ? (
        <section className="property-section proxy-form">
          {host.proxyCommand && !host.proxy && (
            <p className="key-help">
              此主机使用旧版 ProxyCommand；保存后将替换为以下代理配置。
            </p>
          )}
          <Select
            label="Proxy protocol"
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
              aria-label="Proxy hostname"
              placeholder="Hostname"
              value={proxy.hostname}
              onChange={(e) =>
                change(() =>
                  setProxy((p) => ({ ...p, hostname: e.target.value })),
                )
              }
            />
            <input
              aria-label="Proxy port"
              placeholder="Port"
              inputMode="numeric"
              value={port}
              onChange={(e) => change(() => setPort(e.target.value))}
            />
          </div>
          <input
            aria-label="Proxy username"
            placeholder="Username"
            autoComplete="off"
            value={proxy.username}
            onChange={(e) =>
              change(() =>
                setProxy((p) => ({ ...p, username: e.target.value })),
              )
            }
          />
          <input
            aria-label="Proxy password"
            placeholder="Password"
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
              <p className="key-help">已保存密码</p>
            )}
          {!valid && (
            <p className="field-hint">
              请输入有效的地址和端口；填写密码时需同时填写用户名。
            </p>
          )}
        </section>
      ) : (
        <>
          <section className="property-section">
            <p className="key-help">
              为此主机设置 SSH 环境变量。服务器需通过 AcceptEnv 允许接收，通常为
              LANG 和 LC_*。
            </p>
            <button
              className="chain-add"
              onClick={() =>
                change(() =>
                  setVariables((v) => [...v, { name: '', value: '' }]),
                )
              }
            >
              <Plus size={15} />
              Add a variable
            </button>
          </section>
          {variables.map((v, i) => (
            <section className="property-section host-variable-card" key={i}>
              <button
                className="icon-button variable-remove"
                aria-label={`删除变量 ${i + 1}`}
                onClick={() =>
                  change(() => setVariables((v) => v.filter((_, j) => j !== i)))
                }
              >
                <Trash2 size={14} />
              </button>
              <input
                aria-label={`变量名 ${i + 1}`}
                placeholder="Variable"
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
                aria-label={`变量值 ${i + 1}`}
                placeholder="Value"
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
            </section>
          ))}
          {!valid && (
            <p role="alert" className="inline-error">
              变量名需唯一，以字母或下划线开头；值不能包含控制字符。
            </p>
          )}
        </>
      )}
    </HostOptionFrame>
  );
}
