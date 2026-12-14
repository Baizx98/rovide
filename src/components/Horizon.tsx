import { memo } from 'react';

// A deterministic ridgeline, shared by the desktop and WebView. No remote assets.
function noise(i: number) {
  const n = Math.sin(i * 73.789 + 0.336) * 11376.613;
  return n - Math.floor(n);
}
function ridge(points: number[], seed: number, rough: number, trees = false) {
  const coords: string[] = [];
  for (let x = 0; x <= 800; x += 2) {
    const u = (x / 800) * (points.length - 1),
      a = Math.floor(u);
    const y =
      points[a] +
      ((points[a + 1] ?? points[a]) - points[a]) * (u - a) +
      rough *
        (Math.sin(x / 11 + seed) * 2 +
          Math.sin(x / 5) * 1.3 +
          Math.sin(x / 2.7) * 0.6 +
          (noise(x + seed) - 0.5) * 4);
    const z = Math.round(y);
    coords.push(x + ',' + z);
    if (trees && noise(x) > 0.52) {
      const h = Math.round(
        (0.15 + noise(x + 11)) * Math.max(5, (x - 555) / 9, (260 - x) / 9),
      );
      coords.push(
        x - 3 + ',' + z + ' ' + x + ',' + (z - h) + ' ' + (x + 3) + ',' + z,
      );
    }
  }
  return 'M0 220L' + coords.join(' ') + 'V220Z';
}
const ranges = [
  ridge(
    [190, 170, 144, 133, 92, 119, 84, 114, 141, 134, 89, 116, 87, 79, 104, 138],
    1,
    1.1,
  ),
  ridge(
    [
      170, 190, 156, 128, 150, 125, 148, 114, 92, 131, 150, 123, 117, 75, 85,
      60,
    ],
    23,
    1.2,
  ),
  ridge(
    [
      208, 182, 165, 135, 123, 103, 130, 151, 145, 164, 166, 147, 125, 130, 92,
      83,
    ],
    43,
    0.9,
    true,
  ),
  ridge(
    [
      208, 198, 180, 167, 150, 160, 170, 168, 188, 182, 166, 159, 146, 108, 125,
      114,
    ],
    82,
    0.8,
    true,
  ),
];
export const Horizon = memo(function Horizon() {
  return (
    <svg
      className="rv-horizon"
      aria-hidden="true"
      viewBox="0 0 800 220"
      fill="none"
    >
      <defs>
        <radialGradient id="rv-dusk">
          <stop stopColor="#ff711f" stopOpacity=".64" />
          <stop offset=".45" stopColor="#f95e27" stopOpacity=".23" />
          <stop offset="1" stopColor="#fc6e35" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="rv-sun" x2="0" y2="1">
          <stop stopColor="#ffd39a" />
          <stop offset=".46" stopColor="#ff9445" />
          <stop offset="1" stopColor="#ff5424" />
        </linearGradient>
        <clipPath id="rv-disc">
          <circle cx="509" cy="106" r="69" />
        </clipPath>
      </defs>
      <ellipse fill="url(#rv-dusk)" cx="504" cy="141" rx="330" ry="183" />
      {Array.from({ length: 90 }, (_, i) => (
        <circle
          key={i}
          fill="#ffebcd"
          opacity={noise(i) * 0.57 + 0.1}
          cx={noise(600 + i) * 800}
          cy={noise(i + 97) * 154}
          r={noise(70 + i) * 0.8 + 0.25}
        />
      ))}
      <g stroke="#ff9956" opacity=".23" strokeWidth=".8">
        <circle cx="509" cy="106" r="86" />
        <circle cx="509" cy="106" r="103" strokeDasharray="2 6" />
      </g>
      <g clipPath="url(#rv-disc)" fill="url(#rv-sun)">
        <path
          fillRule="evenodd"
          d={
            'M435 35H580V180H435Z' +
            Array.from(
              { length: 12 },
              (_, i) =>
                'M435 ' + (88 + i * 7) + 'h145v' + (1 + i * 0.37) + 'H435Z',
            ).join('')
          }
        />
      </g>
      <g fill="#ffb573" opacity=".5">
        {[315, 603, 406, 527, 363, 604].map((x, i) => (
          <rect
            key={i}
            x={x}
            y={56 + i * 9}
            width={noise(i) * 60 + 24}
            height=".9"
          />
        ))}
      </g>
      {ranges.map((path, i) => (
        <path
          key={i}
          d={path}
          fill={['#884331', '#512d29', '#291f22', '#151619'][i]}
          stroke={['#bd6239', '#854329', '#613525', '#412b25'][i]}
          strokeWidth=".8"
        />
      ))}
      <path
        d="M336 69l5 1 3 3 2-5 5-2m-32 14 4 1 2 2 3-4 4-1m26-19 4 1 2 2 2-4 4-1"
        stroke="#ffbd86"
        strokeWidth="1.2"
      />
    </svg>
  );
});
