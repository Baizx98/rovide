import { expect, it } from 'vitest';
import { interfaceStyles, resolveInterfaceStyle } from './ui-appearance';
it('restores a usable interface style for old and incompatible preferences', () => {
  expect(resolveInterfaceStyle(undefined)).toBe('flat');
  expect(resolveInterfaceStyle('unknown-future-style')).toBe('flat');
  for (const style of interfaceStyles)
    expect(resolveInterfaceStyle(style.id)).toBe(style.id);
});

it('preserves the closest layout for saved legacy styles', () => {
  expect(resolveInterfaceStyle('tech')).toBe('compact');
  for (const legacy of ['glass', 'material', 'skeuomorphic'])
    expect(resolveInterfaceStyle(legacy)).toBe('soft');
});
