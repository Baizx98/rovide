import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
export function Modal({
  title,
  description,
  open,
  onClose,
  children,
  placement = 'center',
}: {
  title: string;
  description: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  placement?: 'center' | 'bottom';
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
          className={`dialog-content ${placement === 'bottom' ? 'status-popover' : ''}`}
        >
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description>{description}</Dialog.Description>
          <Dialog.Close asChild>
            <button className="icon-button modal-close" aria-label="关闭对话框">
              <X size={18} />
            </button>
          </Dialog.Close>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
