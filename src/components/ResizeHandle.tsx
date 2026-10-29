export function ResizeHandle({
  value,
  onChange,
  min = 190,
  max = 480,
  label,
  reverse = false,
  axis = 'vertical',
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  label: string;
  reverse?: boolean;
  axis?: 'vertical' | 'horizontal';
}) {
  const clamp = (next: number) => Math.max(min, Math.min(max, next));
  return (
    <div
      className={`resize-handle ${axis}`}
      role="separator"
      aria-orientation={axis}
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onKeyDown={(e) => {
        if (
          ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)
        ) {
          e.preventDefault();
          onChange(
            clamp(
              value +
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
        const move = (next: PointerEvent) =>
          onChange(
            clamp(
              value +
                ((axis === 'vertical' ? next.clientX : next.clientY) - start) *
                  (reverse ? -1 : 1),
            ),
          );
        const end = () => {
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
