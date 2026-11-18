import type { ITheme } from '@xterm/xterm';
export type TerminalThemeMode = 'auto' | 'light' | 'dark';
export type TerminalAppearance = 'light' | 'dark';
export const terminalPalettes: Record<
  TerminalAppearance,
  ITheme & { background: string; foreground: string }
> = {
  light: {
    background: '#FAFAFA',
    foreground: '#596579',
    cursor: '#5C6D84',
    cursorAccent: '#FAFAFA',
    selectionBackground: '#CDD8E699',
    selectionInactiveBackground: '#DDE3EB80',
    black: '#303945',
    red: '#AD4857',
    green: '#39724E',
    yellow: '#906B26',
    blue: '#4C73A6',
    magenta: '#896096',
    cyan: '#347B86',
    white: '#677486',
    brightBlack: '#7C8797',
    brightRed: '#B83D52',
    brightGreen: '#2E8051',
    brightYellow: '#96701A',
    brightBlue: '#3D78B9',
    brightMagenta: '#9258A2',
    brightCyan: '#248590',
    brightWhite: '#303945',
  },
  dark: {
    background: '#28313D',
    foreground: '#E2E9F1',
    cursor: '#ADCCF3',
    cursorAccent: '#28313D',
    selectionBackground: '#486587',
    selectionInactiveBackground: '#384A61',
    black: '#17212B',
    red: '#E6998D',
    green: '#8FCEA9',
    yellow: '#DDCC93',
    blue: '#8DB4D2',
    magenta: '#C0A7D4',
    cyan: '#8CCFC9',
    white: '#D6E0EB',
    brightBlack: '#A0AFBF',
    brightRed: '#F0ADA2',
    brightGreen: '#A4DDBB',
    brightYellow: '#EBDDAB',
    brightBlue: '#A8CBE5',
    brightMagenta: '#D3BEE3',
    brightCyan: '#A3DFD9',
    brightWhite: '#EDF5F1',
  },
};
export function resolveTerminalAppearance(
  mode: TerminalThemeMode,
  appTheme: TerminalAppearance,
): TerminalAppearance {
  return mode === 'auto' ? appTheme : mode;
}
export function currentAppAppearance(): TerminalAppearance {
  if (typeof document === 'undefined') return 'light';
  const root = document.documentElement;
  if (root.dataset.theme === 'dark' || root.classList.contains('dark'))
    return 'dark';
  if (
    root.dataset.theme === 'system' &&
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-color-scheme: dark)').matches
  )
    return 'dark';
  // Rovide currently has a light application shell; do not inherit a dark OS
  // preference unless the application explicitly follows the system theme.
  return 'light';
}
