import { t, ui } from '../lib/i18n';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft, Check, X } from 'lucide-react';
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
        title={t('放弃未保存修改？')}
        description={t('已保存的主机、密钥及真实文件不受影响。')}
        open={!!pending}
        onClose={() => setPending(null)}
      >
        <div className="dialog-actions">
          <Button variant="outline" onClick={() => setPending(null)}>
            {t('继续编辑')}
          </Button>
          <Button
            onClick={() => {
              const action = pending;
              setPending(null);
              action?.();
            }}
          >
            {t('放弃修改')}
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
  save,
  onClose,
  onBack,
  children,
  footer,
}: {
  title: string;
  source: string;
  actions?: ReactNode;
  save?: { label: string; disabled?: boolean; action: () => void };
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
            aria-label={ui('Back', '返回')}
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
        {save && (
          <button
            className="icon-button"
            type="button"
            title={save.label}
            aria-label={save.label}
            disabled={save.disabled}
            onClick={save.action}
          >
            <Check size={18} aria-hidden="true" />
          </button>
        )}
        <button
          className="icon-button"
          title={t('关闭属性面板')}
          aria-label={t('关闭属性面板')}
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
