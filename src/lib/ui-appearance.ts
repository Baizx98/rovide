export const interfaceStyles = [
  {
    id: 'flat',
    name: 'Clean',
    chinese: '简约扁平',
    detail: 'Crisp borders, restrained surfaces',
    description: '清晰边界，轻量层次，专注工作',
  },
  {
    id: 'glass',
    name: 'Glass',
    chinese: '通透毛玻璃',
    detail: 'Translucent layers and soft light',
    description: '半透明浮层与柔和光感',
  },
  {
    id: 'material',
    name: 'Material',
    chinese: 'Material 设计',
    detail: 'Tonal surfaces and rounded controls',
    description: '色调表面、大圆角与清晰状态',
  },
  {
    id: 'skeuomorphic',
    name: 'Tactile',
    chinese: '立体拟物',
    detail: 'Raised controls and inset fields',
    description: '立体按钮、内凹输入与触感层次',
  },
  {
    id: 'tech',
    name: 'Circuit',
    chinese: '科技线框',
    detail: 'Precise geometry and accent lines',
    description: '精确几何、强调线与微光边缘',
  },
] as const;
export type InterfaceStyle = (typeof interfaceStyles)[number]['id'];
export function resolveInterfaceStyle(value: unknown): InterfaceStyle {
  return interfaceStyles.find((style) => style.id === value)?.id ?? 'flat';
}
