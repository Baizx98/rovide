import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
export function AnchoredPopover({
  label,
  icon,
  children,
  active = false,
  className = '',
}: {
  label: string;
  icon: ReactNode;
  children: ReactNode;
  active?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const button = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (
        !button.current?.contains(e.target as Node) &&
        !panel.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }
    };
    const close = () => setOpen(false);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  return (
    <>
      <button
        ref={button}
        className={`icon-button anchored-trigger ${active ? 'selected' : ''} ${className}`}
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          const r = button.current!.getBoundingClientRect();
          setPosition({
            left: Math.max(8, Math.min(r.left, window.innerWidth - 248)),
            top: r.bottom + 6,
          });
          setOpen(!open);
        }}
      >
        {icon}
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            className="anchored-popover"
            role="dialog"
            aria-label={label}
            style={position}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('[data-dismiss-popover]'))
                setOpen(false);
            }}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
