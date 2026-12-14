import { useState } from 'react';
import {
  Check,
  FolderOpen,
  RotateCcw,
  Sun,
  Moon,
  Monitor,
  Terminal,
  GitBranch,
} from 'lucide-react';
import { usePreferences } from '../lib/ui-store';
import { backend, desktop } from '../lib/backend';
import { ui } from '../lib/i18n';
import { interfaceStyles, resolveInterfaceStyle } from '../lib/ui-appearance';
import { bundledThemes } from '../lib/bundled-themes';
import {
  terminalPalettes,
  currentAppAppearance,
  resolveTerminalAppearance,
} from '../lib/terminal-appearance';

export function DirectoryChoice() {
  const prefs = usePreferences();
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="studio-folder">
      <code>
        {prefs.defaultDirectory || ui('Home directory', '用户主目录')}
      </code>
      <button
        disabled={!desktop || busy}
        onClick={async () => {
          setBusy(true);
          fail('');
          try {
            const path = await backend.pickTerminalFolder();
            if (path) prefs.set({ defaultDirectory: path });
          } catch (e) {
            fail(String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <FolderOpen size={15} />
        {ui('Choose', '选择目录')}
      </button>
      {prefs.defaultDirectory && (
        <button onClick={() => prefs.set({ defaultDirectory: '' })}>
          <RotateCcw size={14} />
          {ui('Reset', '重置')}
        </button>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
const featured = ['tide', 'orbit', 'ember', 'linen', 'glacier'];
export function Studio() {
  const p = usePreferences();
  const [legacy, expand] = useState(false);
  const mode = resolveTerminalAppearance(
    p.terminalTheme,
    currentAppAppearance(),
  );
  const schemes = [
    {
      id: 'default' as const,
      ...terminalPalettes[mode],
      label: mode === 'dark' ? 'Sunset' : 'Daylight',
      dark: mode === 'dark',
      accent: mode === 'dark' ? '#ff874e' : '#b64412',
    },
    ...(Object.keys(bundledThemes) as (keyof typeof bundledThemes)[]).map(
      (id) => ({ id, ...bundledThemes[id] }),
    ),
  ];
  const chosen = schemes.find((s) => s.id === p.palette) ?? schemes[0];
  const [hover, preview] = useState<string>();
  const sample = schemes.find((s) => s.id === hover) ?? chosen;
  return (
    <div className="studio">
      <div
        className="sample"
        style={{
          background: sample.background,
          color: sample.foreground,
          borderColor: sample.accent + '66',
        }}
      >
        <div className="sample-head">
          <Terminal size={16} color={sample.accent} /> {sample.label}
          <span />
          <GitBranch size={13} />
          main
        </div>
        <div
          className="sample-code"
          style={{
            fontFamily: p.fontFamily,
            fontSize: p.fontSize,
            lineHeight: p.lineHeight,
          }}
        >
          <div>
            <b style={{ color: sample.green }}>dev</b>{' '}
            <span style={{ color: sample.blue }}>~/project</span>{' '}
            <b style={{ color: sample.accent }}>❯</b> pnpm test
          </div>
          <div>
            <b style={{ color: sample.green }}>✓</b>{' '}
            <span style={{ color: sample.magenta }}>session</span>.test.ts{' '}
            <span style={{ color: sample.yellow }}>42 ms</span>
          </div>
          <b style={{ color: sample.accent }}>❯ ▋</b>
        </div>
        <div className="sample-ramp">
          {[
            sample.red,
            sample.yellow,
            sample.green,
            sample.cyan,
            sample.blue,
            sample.magenta,
          ].map((c) => (
            <i key={c} style={{ background: c }} />
          ))}
        </div>
      </div>
      <div className="studio-group">
        <strong>{ui('Color themes', '配色方案')}</strong>
        <div className="mode-toggle">
          {(['auto', 'dark', 'light'] as const).map((v, i) => {
            const Icon = [Monitor, Moon, Sun][i];
            return (
              <button
                key={v}
                aria-pressed={p.terminalTheme === v && p.palette === 'default'}
                onClick={() => p.set({ terminalTheme: v, palette: 'default' })}
              >
                <Icon size={14} />
                {
                  [
                    ui('App', '跟随应用'),
                    ui('Dark', '深色'),
                    ui('Light', '浅色'),
                  ][i]
                }
              </button>
            );
          })}
        </div>
      </div>
      <div className="swatch-book">
        {schemes
          .filter(
            (s) =>
              legacy ||
              s.id === 'default' ||
              featured.includes(s.id) ||
              s.id === p.palette,
          )
          .map((s) => (
            <button
              key={s.id}
              style={{ background: s.background, color: s.foreground }}
              aria-pressed={chosen.id === s.id}
              onPointerEnter={() => preview(s.id)}
              onPointerLeave={() => preview(undefined)}
              onFocus={() => preview(s.id)}
              onBlur={() => preview(undefined)}
              onClick={() => p.set({ palette: s.id })}
            >
              <span>
                {s.label}
                {chosen.id === s.id && <Check size={15} color={s.accent} />}
              </span>
              <div>
                {[s.accent, s.green, s.blue, s.magenta, s.yellow].map((c) => (
                  <i key={c} style={{ background: c }} />
                ))}
              </div>
            </button>
          ))}
      </div>
      <button
        className="studio-more"
        aria-expanded={legacy}
        onClick={() => expand(!legacy)}
      >
        {legacy
          ? ui('Hide classic themes', '收起经典配色')
          : ui('More themes', '更多经典配色')}
      </button>
      <div className="studio-group">
        <strong>{ui('Workspace layout', '工作台布局')}</strong>
      </div>
      <div className="layout-book">
        {interfaceStyles.map((style, i) => (
          <button
            key={style.id}
            data-shape={style.id}
            aria-pressed={resolveInterfaceStyle(p.interfaceStyle) === style.id}
            onClick={() => p.set({ interfaceStyle: style.id })}
          >
            <span className="mini-layout">
              {Array.from({ length: [3, 4, 2][i] }, (_, n) => (
                <i key={n} />
              ))}
            </span>
            <span>
              {ui(style.name, style.chinese)}
              <small>{ui(style.detail, style.description)}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
