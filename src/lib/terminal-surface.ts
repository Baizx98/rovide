import type { Layout, WorkTab } from './store';
export const VAULT_TERMINALS = '__vault_sessions';
export function terminalSurface(owner: string, tab: WorkTab) {
  return owner === VAULT_TERMINALS || tab.surface === 'vault'
    ? 'vault'
    : 'workbench';
}
export function terminalIds(
  layouts: Record<string, Layout>,
  surface: 'vault' | 'workbench',
) {
  return new Set(
    Object.entries(layouts).flatMap(([owner, l]) =>
      l.tabs
        .filter(
          (t) => t.kind === 'terminal' && terminalSurface(owner, t) === surface,
        )
        .map((t) => t.id),
    ),
  );
}
