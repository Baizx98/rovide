import { useState, useEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './ui/button';
export function useDiscardGuard(dirty: boolean) {
  const [pending, setPending] = useState<(() => void) | null>(null);
  return {
    request: (action: () => void) => {
      if (dirty) setPending(() => action);
      else action();
    },
    confirmation: (
      <Modal
        title="放弃未保存修改？"
        description="已保存的主机、密钥及真实文件不受影响。"
        open={!!pending}
        onClose={() => setPending(null)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setPending(null)}>
            继续编辑
          </Button>
          <Button
            onClick={() => {
              const action = pending;
              setPending(null);
              action?.();
            }}
          >
            放弃修改
          </Button>
        </div>
      </Modal>
    ),
  };
}
export function PropertyPanel({
  title,
  source,
  actions,
  onClose,
  onBack,
  children,
  footer,
}: {
  title: string;
  source: string;
  actions?: ReactNode;
  onClose: () => void;
  onBack?: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current
      ?.querySelector<HTMLInputElement>(
        'input:not(:disabled),textarea:not(:disabled)',
      )
      ?.focus({ preventScroll: true });
  }, [title]);
  return (
    <aside
      ref={panel}
      className="vault-property-panel"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header>
        {onBack && (
          <button
            className="icon-button"
            aria-label="Back to Host"
            onClick={onBack}
          >
            <ArrowLeft size={17} />
          </button>
        )}
        <div>
          <h2>{title}</h2>
          <small>{source}</small>
        </div>
        {actions}
        <button
          className="icon-button"
          title="关闭属性面板"
          aria-label="关闭属性面板"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </header>
      <div className="property-scroll">{children}</div>
      {footer && <footer>{footer}</footer>}
    </aside>
  );
}
