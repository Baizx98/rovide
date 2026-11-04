import { describe, it, expect } from 'vitest';
import { recoveryNotice } from './terminal-recovery';
describe('SSH recovery UI', () => {
  it('maps disconnected, retrying, failed and recovered without claiming PTY recovery', () => {
    expect(recoveryNotice({ status: 'closed' }, false)?.phase).toBe(
      'disconnected',
    );
    expect(recoveryNotice({ status: 'connecting' }, true)?.phase).toBe(
      'reconnecting',
    );
    expect(
      recoveryNotice({ status: 'error', message: 'refused' }, true)?.phase,
    ).toBe('failed');
    expect(recoveryNotice({ status: 'connected' }, true)?.detail).toContain(
      '原 PTY 未恢复',
    );
    expect(recoveryNotice({ status: 'connected' }, false)).toBeNull();
  });
});
