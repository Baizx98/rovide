import { focusTerminal } from '../lib/terminal-runtime';
import { useOperations } from '../lib/operations';
import { t } from '../lib/i18n';
import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
export function Modal({
  title,
  description,
  open,
  onClose,
  children,
  restoreTerminal = false,
  placement = 'center',
  className = '',
}: {
  title: string;
  description: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  restoreTerminal?: boolean;
  placement?: 'center' | 'bottom';
  className?: string;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className={`dialog-overlay ${placement === 'bottom' ? 'status-popover-overlay' : ''}`}
        />
        <Dialog.Content
          onCloseAutoFocus={
            restoreTerminal
              ? (event) => {
                  const { vaultActive, vaultTerminalId } =
                    useOperations.getState();
                  if (!vaultActive || !vaultTerminalId) return;
                  event.preventDefault();
                  requestAnimationFrame(() => {
                    if (!document.querySelector('[role=dialog]'))
                      focusTerminal(vaultTerminalId);
                  });
                }
              : undefined
          }
          className={`dialog-content ${placement === 'bottom' ? 'status-popover' : ''} ${className}`}
        >
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description>{description}</Dialog.Description>
          <Dialog.Close asChild>
            <button
              className="icon-button modal-close"
              aria-label={t('关闭对话框')}
            >
              <X size={18} />
            </button>
          </Dialog.Close>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
