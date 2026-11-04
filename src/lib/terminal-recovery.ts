import type { RuntimeStatus } from './terminal-runtime';
export function recoveryNotice(
  status: RuntimeStatus | undefined,
  retried: boolean,
) {
  if (!status) return null;
  if (status.status === 'connecting' && (retried || status.wasConnected))
    return {
      phase: 'reconnecting',
      label: '重连中',
      detail: '正在建立 SSH 连接并新建 Shell',
    };
  if (status.status === 'closed' || status.status === 'error')
    return {
      phase: status.status === 'error' && retried ? 'failed' : 'disconnected',
      label: status.status === 'error' && retried ? '重连失败' : '已断连',
      detail:
        status.status === 'error' && status.message
          ? status.message + ' · 重连将新建 Shell，原 PTY 不会恢复'
          : '重连将新建 Shell，原 PTY 不会恢复',
    };
  if (retried && ['connected', 'running'].includes(status.status))
    return {
      phase: 'recovered',
      label: '连接已恢复',
      detail: '已新建 Shell；原 PTY 未恢复',
    };
  return null;
}
