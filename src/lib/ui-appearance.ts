export const interfaceStyles = [
  {
    id: 'flat',
    name: 'Studio',
    chinese: '标准',
    detail: 'Balanced spacing',
    description: '均衡留白',
  },
  {
    id: 'compact',
    name: 'Dense',
    chinese: '紧凑',
    detail: 'Narrow rail and rows',
    description: '窄边栏与紧凑行距',
  },
  {
    id: 'soft',
    name: 'Soft',
    chinese: '舒展',
    detail: 'Roomy surfaces',
    description: '大圆角与宽行距',
  },
] as const;
export type InterfaceStyle = (typeof interfaceStyles)[number]['id'];
export function resolveInterfaceStyle(value: unknown): InterfaceStyle {
  if (value === 'tech') return 'compact';
  if (['glass', 'material', 'skeuomorphic'].includes(String(value)))
    return 'soft';
  return interfaceStyles.find((style) => style.id === value)?.id ?? 'flat';
}
