import messages from './ui-messages.json';
import { usePreferences } from './ui-store';

const english: Readonly<Record<string, string>> = messages;

export function ui(english: string, chinese: string): string {
  return usePreferences.getState().language === 'zh-CN' ? chinese : english;
}

export function t(message: string, ...values: unknown[]): string {
  const template =
    usePreferences.getState().language === 'zh-CN'
      ? message
      : (english[message] ?? message);
  return values.length
    ? template.replace(/\{(\d+)\}/g, (_, index) =>
        String(values[Number(index)] ?? ''),
      )
    : template;
}
