import { useEffect, useState } from 'react';
import { desktop, call } from '../src/lib/backend';
import { message } from './core';
export function useRelease() {
  const [available, set] = useState(''),
    [notes, detail] = useState(''),
    [busy, wait] = useState(false),
    [msg, say] = useState(''),
    [enabled, auto] = useState(localStorage.getItem('update-check') !== 'off');
  async function run(install = false, silent = false) {
    if (!desktop || busy) return;
    wait(true);
    say(install ? '正在下载并验证更新签名…' : '正在检查更新…');
    try {
      const v = await call<{ version: string; notes?: string } | null>(
        'app_update',
        { install: install ? available : null },
      );
      set(v?.version || '');
      detail(v?.notes || '');
      say(v ? '有新版本可用' : '当前已是最新版本');
    } catch (e) {
      say(silent ? '暂时无法检查更新，请稍后重试' : message(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!desktop || !enabled) return;
    const timer = setTimeout(() => void run(false, true), 4000);
    return () => clearTimeout(timer);
  }, [enabled]);
  return {
    available,
    notes,
    busy,
    msg,
    enabled,
    run,
    toggle() {
      localStorage.setItem('update-check', enabled ? 'off' : 'on');
      auto(!enabled);
    },
  };
}
