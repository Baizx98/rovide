import { it, expect } from 'vitest';
import { terminalIds, VAULT_TERMINALS } from './terminal-surface';
import { initialLayout, type WorkTab } from './store';
it('keeps agent and vault terminals to the same host in disjoint sets, including migrated tabs', () => {
  const tab = (id: string, surface?: 'vault'): WorkTab => ({
    id,
    kind: 'terminal',
    title: id,
    hostId: 'same-host',
    surface,
  });
  const layouts = {
    project: { ...initialLayout(), tabs: [tab('agent')] },
    __global: { ...initialLayout(), tabs: [tab('legacy', 'vault')] },
    [VAULT_TERMINALS]: { ...initialLayout(), tabs: [tab('vault')] },
  };
  expect([...terminalIds(layouts, 'workbench')]).toEqual(['agent']);
  expect([...terminalIds(layouts, 'vault')]).toEqual(['legacy', 'vault']);
});
