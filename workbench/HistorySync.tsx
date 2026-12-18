import { useState } from 'react';
import { call } from '../src/lib/backend';
import { request } from '../mobile/bridge';
import { phone, history, acceptHistory, message } from './core';
import { merge, seal, unseal } from './historyCrypto';
type BlobData = { body: string; revision: string };
export function HistorySync() {
  const [user, account] = useState(''),
    [password, pass] = useState(''),
    [phrase, key] = useState(''),
    [busy, wait] = useState(false),
    [status, say] = useState(''),
    [confirm, ask] = useState(false);
  async function sync(clear: boolean) {
    if (clear && !confirm) return ask(true);
    wait(true);
    say('');
    try {
      const transfer = (revision = '', payload?: string) =>
        phone
          ? request<BlobData>('historyBlob', {
              account: user,
              appPassword: password,
              revision,
              payload,
            })
          : call<BlobData>('history_blob', { revision, payload });
      const remote = await transfer();
      const old = await unseal(phrase, remote.body);
      const rows = clear ? [] : merge([...history(), ...old]);
      if (!clear && !rows.length) {
        say('暂无记录');
        return;
      }
      await transfer(remote.revision, await seal(phrase, rows));
      if (!clear) acceptHistory(rows);
      say(
        clear
          ? '已清空云端历史。其他设备仍可能保有本地副本。'
          : '已合并 ' + rows.length + ' 条命令',
      );
      key('');
      pass('');
    } catch (e) {
      say(message(e));
    } finally {
      wait(false);
      ask(false);
    }
  }
  return (
    <details>
      <summary>手动加密同步命令历史</summary>
      <p>
        先完成一次资料同步。仅在点「合并并上传」时同步最近 200
        条命令、会话名与时间。命令可能包含敏感参数，请先检查历史列表。加密口令仅用于命令历史。
      </p>
      <div className="stack">
        {phone && (
          <>
            <input
              placeholder="坚果云账号"
              value={user}
              onChange={(e) => account(e.target.value)}
            />
            <input
              type="password"
              autoComplete="off"
              placeholder="应用密码"
              value={password}
              onChange={(e) => pass(e.target.value)}
            />
          </>
        )}
        <input
          type="password"
          autoComplete="off"
          placeholder="历史加密口令 · 至少 12 位"
          value={phrase}
          onChange={(e) => key(e.target.value)}
        />
        <div className="row">
          <button
            disabled={busy || phrase.length < 12}
            className="pri"
            onClick={() => sync(false)}
          >
            合并并上传
          </button>
          <button
            className="warn"
            disabled={busy || phrase.length < 12}
            onClick={() => sync(true)}
          >
            {confirm ? '确认清空云端' : '清空云端历史'}
          </button>
        </div>
        <small>{busy ? '正在同步…' : status}</small>
      </div>
    </details>
  );
}
