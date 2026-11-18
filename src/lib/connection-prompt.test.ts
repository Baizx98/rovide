import { describe, expect, it } from 'vitest';
import { connectionPrompt } from './connection-prompt';
describe('SSH authentication prompts', () => {
  it('only asks for input after an actual prompt', () => {
    expect(connectionPrompt()).toBeUndefined();
    expect(
      connectionPrompt('SSH process started. Waiting for the remote shell.'),
    ).toBeUndefined();
    expect(
      connectionPrompt('Welcome to Ubuntu\nLast login: Thursday'),
    ).toBeUndefined();
    expect(
      connectionPrompt('Permission denied (publickey,password).'),
    ).toBeUndefined();
    expect(connectionPrompt("user@example's password: ")).toBe('password');
    expect(
      connectionPrompt(
        "Enter passphrase for key '/home/user/.ssh/id_ed25519': ",
      ),
    ).toBe('password');
    expect(connectionPrompt('Verification code:')).toBe('password');
    expect(
      connectionPrompt(
        'Are you sure you want to continue connecting (yes/no/[fingerprint])? ',
      ),
    ).toBe('confirmation');
  });
});
