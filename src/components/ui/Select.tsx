import { t } from '../../lib/i18n';
import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
export function Select({
  value,
  options,
  onChange,
  label,
  placeholder = t('选择…'),
  disabled = false,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [highlight, setHighlight] = useState(0);
  const anchor = useRef<HTMLDivElement>(null);
  const id = useId();
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selectedLabel = options[selectedIndex]?.label ?? placeholder;
  const activeOption =
    open && options[highlight] ? `option-${id}-${highlight}` : undefined;
  useEffect(() => {
    if (activeOption)
      document
        .getElementById(activeOption)
        ?.scrollIntoView({ block: 'nearest' });
  }, [activeOption]);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!anchor.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  return (
    <div
      className="styled-select"
      ref={anchor}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        type="button"
        disabled={disabled}
        role="combobox"
        aria-label={label}
        title={selectedLabel}
        aria-expanded={open}
        aria-controls={open ? `select-${id}` : undefined}
        aria-activedescendant={activeOption}
        onClick={() => {
          setHighlight(Math.max(0, selectedIndex));
          setOpen(!open);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            if (open) {
              e.preventDefault();
              e.stopPropagation();
            }
            setOpen(false);
            return;
          }
          if (
            ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key) ||
            (open && ['Home', 'End'].includes(e.key))
          ) {
            e.preventDefault();
            if (!open) {
              setHighlight(Math.max(0, selectedIndex));
              setOpen(true);
            } else if (e.key === 'Home') setHighlight(0);
            else if (e.key === 'End')
              setHighlight(Math.max(0, options.length - 1));
            else if (e.key === 'ArrowDown')
              setHighlight((v) =>
                Math.max(0, Math.min(options.length - 1, v + 1)),
              );
            else if (e.key === 'ArrowUp')
              setHighlight((v) => Math.max(0, v - 1));
            else if (options[highlight]) {
              onChange(options[highlight].value);
              setOpen(false);
            }
          }
        }}
      >
        <span>{selectedLabel}</span>
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="select-options" role="listbox" id={`select-${id}`}>
          {options.map((o, i) => (
            <button
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={value === o.value}
              id={`option-${id}-${i}`}
              key={o.value}
              className={i === highlight ? 'highlighted' : ''}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => {
                onChange(o.value);
                setOpen(false);
                anchor.current?.querySelector('button')?.focus();
              }}
            >
              <span>{o.label}</span>
              {value === o.value && <Check size={13} />}
            </button>
          ))}
          {!options.length && (
            <span className="empty-caption">{t('没有可选连接')}</span>
          )}
        </div>
      )}
    </div>
  );
}
