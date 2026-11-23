import { t, ui } from '../lib/i18n';
import { useVaultTabs } from '../lib/vault-tabs';
import { useRef, useState, type ReactNode } from 'react';
import {
  Columns2,
  Rows2,
  X,
  Plus,
  Maximize2,
  MoreHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { useDockStore } from '../lib/dock-store';
import { type DockNode, type Edge } from '../lib/dock';
import { dockEdge, useDockDrag } from '../lib/dock-drag';
import { focusTab } from './ui/keyboard-navigation';
export interface PanelDescriptor {
  title: string;
  icon: LucideIcon;
  content: (visible: boolean) => ReactNode;
  closable?: boolean;
  tabless?: boolean;
  headerActions?: ReactNode;
}
export const PANEL_DRAG = 'application/x-rovide-panel';
export function DockLayout({
  scope,
  tree,
  describe,
  onClose,
  visible = true,
  onPanelFocus,
  onAdd,
  onTabMenu,
  leading,
  paneMode = false,
  splitPane = false,
  onRestore,
  focusedPanel,
}: {
  scope: string;
  tree: DockNode;
  describe: (id: string) => PanelDescriptor;
  onClose?: (id: string) => void;
  visible?: boolean;
  onPanelFocus?: (panel: string) => void;
  onAdd?: (groupId: string) => void;
  onTabMenu?: (panel: string, x: number, y: number) => void;
  leading?: ReactNode;
  paneMode?: boolean;
  splitPane?: boolean;
  onRestore?: (panel: string) => void;
  focusedPanel?: string;
}) {
  const dock = useDockStore();
  const container = useRef<HTMLDivElement>(null);
  const [drop, setDrop] = useState<Edge | null>(null);
  const drag = useDockDrag((s) => s.drag);
  const moved = useRef(false);
  if (tree.type === 'split')
    return (
      <div className={`dock-split ${tree.axis}`} ref={container}>
        <div
          className="dock-branch"
          style={{ flexGrow: tree.ratio, flexBasis: 0 }}
        >
          <DockLayout
            scope={scope}
            tree={tree.first}
            paneMode={paneMode}
            splitPane={splitPane}
            onRestore={onRestore}
            focusedPanel={focusedPanel}
            leading={leading}
            describe={describe}
            onClose={onClose}
            visible={visible}
            onPanelFocus={onPanelFocus}
            onAdd={onAdd}
            onTabMenu={onTabMenu}
          />
        </div>
        <div
          className="dock-separator"
          role="separator"
          aria-label={t('调整面板大小')}
          aria-orientation={
            tree.axis === 'horizontal' ? 'vertical' : 'horizontal'
          }
          aria-valuenow={Math.round(tree.ratio * 100)}
          tabIndex={0}
          onKeyDown={(e) => {
            if (
              (tree.axis === 'horizontal'
                ? ['ArrowLeft', 'ArrowRight']
                : ['ArrowUp', 'ArrowDown']
              ).includes(e.key)
            ) {
              e.preventDefault();
              dock.resize(
                scope,
                tree.id,
                tree.ratio +
                  (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -0.03 : 0.03),
              );
            }
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            const handle = e.currentTarget;
            handle.dataset.resizing = 'true';
            const rect = container.current!.getBoundingClientRect();
            const move = (event: PointerEvent) =>
              dock.resize(
                scope,
                tree.id,
                tree.axis === 'horizontal'
                  ? (event.clientX - rect.left) / rect.width
                  : (event.clientY - rect.top) / rect.height,
              );
            const up = () => {
              delete handle.dataset.resizing;
              window.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up);
              window.removeEventListener('pointercancel', up);
              window.removeEventListener('blur', up);
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up, { once: true });
            window.addEventListener('pointercancel', up, { once: true });
            window.addEventListener('blur', up, { once: true });
          }}
        />
        <div
          className="dock-branch"
          style={{ flexGrow: 1 - tree.ratio, flexBasis: 0 }}
        >
          <DockLayout
            scope={scope}
            tree={tree.second}
            paneMode={paneMode}
            splitPane={splitPane}
            onRestore={onRestore}
            focusedPanel={focusedPanel}
            describe={describe}
            onClose={onClose}
            visible={visible}
            onPanelFocus={onPanelFocus}
            onAdd={onAdd}
            onTabMenu={onTabMenu}
          />
        </div>
      </div>
    );
  const getEdge = (element: HTMLElement, x: number, y: number): Edge => {
    return dockEdge(element.getBoundingClientRect(), x, y);
  };
  const preview =
    drag?.scope === scope && drag.target === tree.id ? drag.edge : drop;
  return (
    <section
      className={`dock-group ${preview ? 'drag-target' : ''}`}
      data-dock-group={tree.id}
      data-pane-active={tree.active === focusedPanel}
      data-dock-scope={scope}
      onPointerDown={() => onPanelFocus?.(tree.active)}
      onFocusCapture={() => onPanelFocus?.(tree.active)}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(PANEL_DRAG)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDrop(getEdge(e.currentTarget, e.clientX, e.clientY));
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(null);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrop(null);
        try {
          const payload = JSON.parse(e.dataTransfer.getData(PANEL_DRAG));
          if (
            paneMode &&
            payload.scope !== scope &&
            payload.scope?.startsWith('vault-tab:') &&
            scope.startsWith('vault-tab:') &&
            typeof payload.panel === 'string'
          ) {
            useVaultTabs
              .getState()
              .merge(
                payload.scope,
                payload.panel,
                scope,
                tree.id,
                getEdge(e.currentTarget, e.clientX, e.clientY),
              );
            onPanelFocus?.(payload.panel);
          } else if (
            payload.scope === scope &&
            typeof payload.panel === 'string'
          ) {
            dock.move(
              scope,
              payload.panel,
              tree.id,
              getEdge(e.currentTarget, e.clientX, e.clientY),
            );
            onPanelFocus?.(payload.panel);
          }
        } catch {
          /* An unrelated drag is ignored. */
        }
      }}
    >
      {paneMode && splitPane && (
        <div
          className="vault-pane-heading"
          onPointerDown={(e) => {
            if (e.button !== 0 || (e.target as HTMLElement).closest('button'))
              return;
            e.preventDefault();
            e.stopPropagation();
            onPanelFocus?.(tree.active);
            const x = e.clientX,
              y = e.clientY;
            let moved = false;
            let target:
              { scope: string; group: string; edge: Edge } | undefined;
            let strip = false;
            e.currentTarget.setPointerCapture(e.pointerId);
            const cleanup = () => {
              window.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up);
              window.removeEventListener('pointercancel', cancel);
              window.removeEventListener('blur', cancel);
              useDockDrag.setState({ drag: undefined });
              document
                .querySelector('.vault-global-tabs')
                ?.classList.remove('pane-return-target');
            };
            const move = (ev: PointerEvent) => {
              if (!moved && Math.hypot(ev.clientX - x, ev.clientY - y) < 6)
                return;
              moved = true;
              const elements = document.elementsFromPoint(
                ev.clientX,
                ev.clientY,
              );
              strip = elements.some((el) => el.closest('.vault-global-tabs'));
              document
                .querySelector('.vault-global-tabs')
                ?.classList.toggle('pane-return-target', strip);
              const el = elements
                .map((el) => el.closest<HTMLElement>('[data-dock-group]'))
                .find(Boolean);
              target =
                !strip && el
                  ? {
                      scope: el.dataset.dockScope!,
                      group: el.dataset.dockGroup!,
                      edge: dockEdge(
                        el.getBoundingClientRect(),
                        ev.clientX,
                        ev.clientY,
                      ),
                    }
                  : undefined;
              useDockDrag.setState({
                drag: target
                  ? {
                      scope: target.scope,
                      panel: tree.active,
                      target: target.group,
                      edge: target.edge === 'center' ? 'right' : target.edge,
                    }
                  : undefined,
              });
            };
            const up = () => {
              cleanup();
              if (!moved) return;
              if (strip) {
                useVaultTabs.getState().restore(scope, tree.active);
                return;
              }
              if (target?.scope.startsWith('vault-tab:'))
                useVaultTabs
                  .getState()
                  .merge(
                    scope,
                    tree.active,
                    target.scope,
                    target.group,
                    target.edge === 'center' ? 'right' : target.edge,
                  );
            };
            const cancel = () => cleanup();
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up, { once: true });
            window.addEventListener('pointercancel', cancel, { once: true });
            window.addEventListener('blur', cancel, { once: true });
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            onTabMenu?.(tree.active, e.clientX, e.clientY);
          }}
        >
          <span title={describe(tree.active).title}>
            {describe(tree.active).title}
          </span>
          {describe(tree.active).headerActions}
          <div className="vault-pane-hover">
            {onTabMenu && (
              <button
                title={ui('Terminal actions', '终端操作')}
                aria-label={ui('Terminal actions', '终端操作')}
                aria-haspopup="menu"
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  onTabMenu(tree.active, rect.left, rect.bottom);
                }}
              >
                <MoreHorizontal size={14} />
              </button>
            )}
            <button
              title={t('还原为独立标签')}
              aria-label={t('还原为独立标签')}
              onClick={() => onRestore?.(tree.active)}
            >
              <Maximize2 size={14} />
            </button>
            <button
              title={t('关闭终端')}
              aria-label={t('关闭终端窗格')}
              onClick={() => onClose?.(tree.active)}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}
      {!paneMode &&
        !(tree.tabs.length === 1 && describe(tree.tabs[0]).tabless) && (
          <div className="dock-tabbar" role="tablist">
            {leading}
            <div className="dock-tabs">
              {tree.tabs.map((panel) => {
                const item = describe(panel);
                return (
                  <div
                    className={`dock-tab ${tree.active === panel ? 'active' : ''}`}
                    key={panel}
                    onClickCapture={(e) => {
                      if (moved.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        moved.current = false;
                      }
                    }}
                    onPointerDown={(e) => {
                      if (
                        !onAdd ||
                        item.tabless ||
                        e.button !== 0 ||
                        (e.target as HTMLElement).closest('.dock-close')
                      )
                        return;
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      const x = e.clientX,
                        y = e.clientY;
                      moved.current = false;
                      const move = (event: PointerEvent) => {
                        if (
                          !moved.current &&
                          Math.hypot(event.clientX - x, event.clientY - y) < 8
                        )
                          return;
                        moved.current = true;
                        const target = document
                          .elementFromPoint(event.clientX, event.clientY)
                          ?.closest<HTMLElement>('[data-dock-group]');
                        useDockDrag.setState({
                          drag:
                            target?.dataset.dockScope === scope
                              ? {
                                  scope,
                                  panel,
                                  target: target.dataset.dockGroup!,
                                  edge: dockEdge(
                                    target.getBoundingClientRect(),
                                    event.clientX,
                                    event.clientY,
                                  ),
                                }
                              : undefined,
                        });
                      };
                      const finish = (event: Event) => {
                        window.removeEventListener('pointermove', move);
                        window.removeEventListener('pointerup', finish);
                        window.removeEventListener('pointercancel', cancel);
                        window.removeEventListener('blur', cancel);
                        const destination = useDockDrag.getState().drag;
                        if (
                          event.type !== 'pointercancel' &&
                          event.type !== 'blur'
                        ) {
                          if (moved.current && destination)
                            dock.move(
                              scope,
                              panel,
                              destination.target,
                              destination.edge,
                            );
                          else if (!moved.current)
                            dock.activate(scope, tree.id, panel);
                          onPanelFocus?.(panel);
                        }
                        useDockDrag.setState({ drag: undefined });
                      };
                      const cancel = (event: Event) => finish(event);
                      window.addEventListener('pointermove', move);
                      window.addEventListener('pointerup', finish, {
                        once: true,
                      });
                      window.addEventListener('pointercancel', cancel, {
                        once: true,
                      });
                      window.addEventListener('blur', cancel, { once: true });
                    }}
                    onContextMenu={(e) => {
                      if (!onTabMenu) return;
                      e.preventDefault();
                      onTabMenu(panel, e.clientX, e.clientY);
                    }}
                    draggable={!onAdd && !item.tabless}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData(
                        PANEL_DRAG,
                        JSON.stringify({ scope, panel }),
                      );
                    }}
                  >
                    <button
                      role="tab"
                      tabIndex={tree.active === panel ? 0 : -1}
                      aria-selected={tree.active === panel}
                      onKeyDown={(event) => {
                        if (
                          onTabMenu &&
                          (event.key === 'ContextMenu' ||
                            (event.shiftKey && event.key === 'F10'))
                        ) {
                          event.preventDefault();
                          const rect =
                            event.currentTarget.getBoundingClientRect();
                          onTabMenu(panel, rect.left, rect.bottom);
                        } else focusTab(event);
                      }}
                      onClick={() => {
                        dock.activate(scope, tree.id, panel);
                        onPanelFocus?.(panel);
                      }}
                    >
                      <item.icon size={14} />
                      <span>{item.title}</span>
                    </button>
                    {item.closable !== false && (
                      <button
                        className="dock-close"
                        aria-label={t('关闭面板 {0}', item.title)}
                        onClick={() =>
                          onClose ? onClose(panel) : dock.close(scope, panel)
                        }
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
              <div className="dock-tab-spacer" />
            </div>
            {describe(tree.active).headerActions}
            {onAdd ? (
              <button
                className="icon-button dock-new-tab"
                aria-label={t('新建 SSH 标签页')}
                title={t('新建标签页')}
                onClick={() => onAdd(tree.id)}
              >
                <Plus size={15} />
              </button>
            ) : (
              <>
                <button
                  className="icon-button dock-split-button"
                  title={t('将当前面板向右分屏')}
                  aria-label={t('向右分屏 {0}', describe(tree.active).title)}
                  disabled={tree.tabs.length < 2}
                  onClick={() =>
                    dock.move(scope, tree.active, tree.id, 'right')
                  }
                >
                  <Columns2 size={13} />
                </button>
                <button
                  className="icon-button dock-split-button"
                  title={t('将当前面板向下分屏')}
                  aria-label={t('向下分屏 {0}', describe(tree.active).title)}
                  disabled={tree.tabs.length < 2}
                  onClick={() =>
                    dock.move(scope, tree.active, tree.id, 'bottom')
                  }
                >
                  <Rows2 size={13} />
                </button>
              </>
            )}
          </div>
        )}
      <div className="dock-body">
        {tree.tabs.map((panel) => (
          <div
            className="dock-panel"
            key={panel}
            hidden={tree.active !== panel}
          >
            {describe(panel).content(visible && tree.active === panel)}
          </div>
        ))}
      </div>
      {preview && (
        <div className={`dock-drop-preview ${preview}`} aria-hidden="true">
          <span>{preview === 'center' ? t('合并标签') : t('拆分面板')}</span>
        </div>
      )}
    </section>
  );
}
