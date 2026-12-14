import { t, ui } from '../lib/i18n';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Radio, Pencil, ChevronRight, PanelsTopLeft } from 'lucide-react';
export type CardAction = {
  label: string;
  action: () => void;
  disabled?: boolean;
  danger?: boolean;
  children?: CardAction[];
};
export function VaultCard({
  icon,
  title,
  detail,
  selected,
  onSelect,
  onOpen,
  onEdit,
  onPersistent,
  actions,
}: {
  icon: ReactNode;
  title: string;
  detail: ReactNode;
  selected?: boolean;
  onSelect?: () => void;
  onOpen: () => void;
  onEdit: () => void;
  onPersistent?: () => void;
  actions: CardAction[];
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    ref.current
      ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
      ?.focus();
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenu(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenu(null);
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape, true);
    };
  }, [menu]);
  return (
    <>
      <article
        className={`host-card vault-card ${selected ? 'selected' : ''}`}
        tabIndex={0}
        aria-label={title}
        onClick={(e) => {
          if (!onPersistent || e.detail <= 1) onSelect?.();
        }}
        onDoubleClick={onPersistent ? undefined : onOpen}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({
            x: Math.min(e.clientX, window.innerWidth - 225),
            y: Math.min(e.clientY, window.innerHeight - 155),
          });
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter') onOpen();
          if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.left, y: r.bottom });
          }
        }}
      >
        <span className="host-avatar">{icon}</span>
        <div className="host-card-copy">
          <h2>{title}</h2>
          {detail}
        </div>
        {onPersistent && (
          <button
            className="card-tmux"
            title={ui('Persistent session', '持久会话')}
            aria-label={'tmux · ' + title}
            onClick={(e) => {
              e.stopPropagation();
              onPersistent();
            }}
          >
            <Radio size={15} />
            tmux
          </button>
        )}
        <button
          className="icon-button host-edit"
          aria-label={t('编辑 {0}', title)}
          title={ui('Edit', '编辑')}
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Pencil size={16} />
        </button>
      </article>
      {menu &&
        createPortal(
          <div
            ref={ref}
            className="vault-card-menu"
            role="menu"
            style={{ left: menu.x, top: menu.y }}
            onKeyDown={(e) => {
              if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key))
                return;
              e.preventDefault();
              const b = Array.from(
                e.currentTarget.querySelectorAll<HTMLButtonElement>(
                  'button:not(:disabled)',
                ),
              );
              let i = b.indexOf(document.activeElement as HTMLButtonElement);
              i =
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? b.length - 1
                    : (i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) %
                      b.length;
              b[i]?.focus();
            }}
          >
            {actions.map((a) =>
              a.children ? (
                <div className="vault-submenu" key={a.label} tabIndex={0}>
                  <span>
                    {a.label}
                    <ChevronRight size={13} />
                  </span>
                  <div
                    role="menu"
                    style={
                      menu.x > window.innerWidth - 450
                        ? { left: 'auto', right: '100%' }
                        : undefined
                    }
                  >
                    {a.children.map((child) => (
                      <button
                        role="menuitem"
                        key={child.label}
                        onClick={() => {
                          setMenu(null);
                          child.action();
                        }}
                      >
                        <PanelsTopLeft size={14} />
                        {child.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <button
                  key={a.label}
                  role="menuitem"
                  disabled={a.disabled}
                  className={a.danger ? 'danger' : ''}
                  onClick={() => {
                    setMenu(null);
                    a.action();
                  }}
                >
                  {a.label}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
