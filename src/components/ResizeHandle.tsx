import { useLayoutEffect, useRef, useState } from 'react';

export function ResizeHandle({
  value,
  onChange,
  min = 190,
  max = 480,
  label,
  reverse = false,
  axis = 'vertical',
  measureSibling = false,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  label: string;
  reverse?: boolean;
  axis?: 'vertical' | 'horizontal';
  measureSibling?: boolean;
}) {
  const handleRef = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<{
    value: number;
    min: number;
    max: number;
  }>();
  const siblingFor = (handle: HTMLDivElement) =>
    reverse ? handle.nextElementSibling : handle.previousElementSibling;
  const currentSize = (handle: HTMLDivElement) => {
    if (!measureSibling) return value;
    const sibling = siblingFor(handle);
    const rect = sibling?.getBoundingClientRect();
    return rect ? (axis === 'vertical' ? rect.width : rect.height) : value;
  };
  useLayoutEffect(() => {
    const handle = handleRef.current;
    if (!measureSibling || !handle) return;
    const sibling = siblingFor(handle);
    const parent = handle.parentElement;
    if (!sibling || !parent) return;
    const update = () => {
      const style = getComputedStyle(sibling);
      const cssMax = axis === 'vertical' ? style.maxWidth : style.maxHeight;
      const cssMin = axis === 'vertical' ? style.minWidth : style.minHeight;
      const parentStyle = getComputedStyle(parent);
      const parentSize =
        axis === 'vertical' ? parentStyle.width : parentStyle.height;
      const size = parseFloat(parentSize);
      const padding =
        axis === 'vertical'
          ? parseFloat(parentStyle.paddingLeft) +
            parseFloat(parentStyle.paddingRight)
          : parseFloat(parentStyle.paddingTop) +
            parseFloat(parentStyle.paddingBottom);
      const contentSize =
        parentStyle.boxSizing === 'border-box' ? size - padding : size;
      const limit = cssMax.endsWith('%')
        ? (parseFloat(cssMax) * contentSize) / 100
        : parseFloat(cssMax);
      const maximum = Math.floor(
        Number.isFinite(limit) ? Math.min(max, limit) : max,
      );
      const minimum = Math.min(parseFloat(cssMin) || min, maximum);
      const actual = Math.round(currentSize(handle));
      setMeasured({
        value: actual,
        min: Math.min(minimum, actual),
        max: Math.max(maximum, actual),
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    observer.observe(sibling);
    update();
    return () => observer.disconnect();
  }, [axis, max, measureSibling, min, reverse]);
  const clamp = (next: number) =>
    Math.max(measured?.min ?? min, Math.min(measured?.max ?? max, next));
  return (
    <div
      ref={handleRef}
      className={`resize-handle ${axis}`}
      role="separator"
      aria-orientation={axis}
      aria-label={label}
      aria-valuenow={measured?.value ?? Math.round(value)}
      aria-valuemin={measured?.min ?? min}
      aria-valuemax={measured?.max ?? max}
      tabIndex={0}
      onKeyDown={(e) => {
        if (
          (axis === 'vertical'
            ? ['ArrowLeft', 'ArrowRight']
            : ['ArrowUp', 'ArrowDown']
          ).includes(e.key)
        ) {
          e.preventDefault();
          onChange(
            clamp(
              currentSize(e.currentTarget) +
                (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -12 : 12) *
                  (reverse ? -1 : 1),
            ),
          );
        }
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const start = axis === 'vertical' ? e.clientX : e.clientY;
        const handle = e.currentTarget;
        handle.dataset.resizing = 'true';
        const initial = currentSize(handle);
        const lower = measured?.min ?? min;
        const upper = measured?.max ?? max;
        const move = (next: PointerEvent) =>
          onChange(
            Math.max(
              lower,
              Math.min(
                upper,
                initial +
                  ((axis === 'vertical' ? next.clientX : next.clientY) -
                    start) *
                    (reverse ? -1 : 1),
              ),
            ),
          );
        const end = () => {
          delete handle.dataset.resizing;
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', end);
          handle.removeEventListener('lostpointercapture', end);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', end, { once: true });
        handle.addEventListener('lostpointercapture', end, { once: true });
      }}
    />
  );
}
