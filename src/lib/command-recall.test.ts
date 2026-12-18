import { expect, it } from 'vitest';
import { knownCommand } from './command-recall';
it('only recalls whole known shell commands', () => {
  expect(knownCommand('dev@lab:~$ df -h')).toBe('df -h');
  expect(knownCommand('PS C:\\> git status')).toBe('git status');
  expect(knownCommand('Password: foo')).toBeUndefined();
  expect(knownCommand('$ ls -l /private')).toBeUndefined();
  expect(knownCommand('$ pwd; echo 1')).toBeUndefined();
});
