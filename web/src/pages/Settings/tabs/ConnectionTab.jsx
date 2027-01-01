import { useState } from 'preact/hooks';
import { safeSessionStorage } from '../../../utils/safeStorage.js';
import { machine } from '../../../services/ApiService.js';
import { SelfTestPanel } from '../../../components/SelfTestPanel.jsx';
import { PerfWizard } from '../../../components/PerfWizard.jsx';
import {
  activeMachine,
  addMachine,
  disconnectMachine,
  machines,
  normalizeHost,
  probeMachinePhone,
  removeMachine,
  selectMachine,
} from '../../../app/machines.js';

// Phone mode: this page (single-file HTML or preview) runs on the
// phone, data stays in this browser, and only the live connection
// points at the machine's LAN address. Firmware is never touched.
export function ConnectionTab() {
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(() => safeSessionStorage.getItem('gaggimate.phoneNotice'));
  const active = activeMachine.value;
  const connected = machine.value.connected;
  const saved = machines.value;
  // An https page (e.g. the hosted preview) may not open http/ws to the
  // LAN machine: browsers block it as mixed content. The single-file
  // HTML opened locally (file://) or an http page does not have this.
  const isHttps = window.location.protocol === 'https:';

  const connect = async event => {
    event.preventDefault();
    const host = normalizeHost(address);
    if (!host) {
      setError('请输入机器的局域网地址，如 192.168.1.20 或 gaggimate.local');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { settings, version, httpOk } = await probeMachinePhone(host);
      if (!httpOk) {
        // addMachine reloads the page; carry the warning across it.
        safeSessionStorage.setItem(
          'gaggimate.phoneNotice',
          '实时连接通了，但浏览器拦下了跨域 HTTP 读取：萃取控制可用，设置读取/文件下载可能失败（固件未发 CORS 头）。',
        );
      } else {
        safeSessionStorage.removeItem('gaggimate.phoneNotice');
      }
      await addMachine({ host, name: settings?.mdnsName || host, version });
    } catch (err) {
      setError(
        `连不上 ${host}：${err?.message || err}。确认机器开机、手机与机器在同一 Wi-Fi。`,
      );
      setBusy(false);
    }
  };

  return (
    <div className='flex max-w-xl flex-col gap-4'>
      <SelfTestPanel />
      <PerfWizard />
      <section className='card bg-base-100 p-5 shadow-sm'>
        <h2 className='text-base font-semibold'>手机端模式</h2>
        <p className='text-base-content/70 mt-1 text-sm'>
          页面和数据（豆仓、草稿、AI 设置）都存在这台手机的浏览器里，只把实时连接指向机器的局域网地址，机器固件不动。手机需与机器在同一
          Wi-Fi。
        </p>
        <p className='mt-3 text-sm' role='status'>
          当前：
          {active ? (
            <>
              <span className={connected ? 'text-success font-medium' : 'text-warning font-medium'}>
                {connected ? '已连接' : '未连接'}
              </span>{' '}
              {active.name}（{active.host}）
            </>
          ) : (
            <span className='text-base-content/70'>未设置机器地址，连的是本页面同源地址</span>
          )}
        </p>
        {active && (
          <div className='mt-3 flex gap-2'>
            <button
              type='button'
              className='btn btn-sm min-h-11'
              onClick={() => { safeSessionStorage.removeItem('gaggimate.phoneNotice'); disconnectMachine(); }}
            >
              断开并回到同源
            </button>
            <button
              type='button'
              className='btn btn-sm btn-ghost min-h-11'
              onClick={() => removeMachine(active.id)}
            >
              删除此地址
            </button>
          </div>
        )}
      </section>

      {isHttps && (
        <p role='alert' className='alert alert-warning text-sm'>
          当前页面是 https，浏览器会拦截它连接局域网机器（混合内容），下面大概率连不上。连机器请用单文件
          HTML 在手机本地打开，或在浏览器站点设置里允许本站的「不安全内容」后再试。
        </p>
      )}
      {error && (
        <p role='alert' className='alert alert-error text-sm'>
          {error}
        </p>
      )}
      {notice && (
        <p role='alert' className='alert alert-warning text-sm'>
          {notice}
        </p>
      )}

      <form className='card bg-base-100 flex flex-col gap-3 p-5 shadow-sm' onSubmit={connect}>
        <label className='flex flex-col gap-1.5'>
          <span className='text-sm font-medium'>机器局域网地址</span>
          <input
            type='text'
            className='input w-full'
            placeholder='192.168.1.20 或 gaggimate.local'
            autoCapitalize='none'
            autoCorrect='off'
            spellcheck={false}
            inputMode='url'
            value={address}
            onInput={e => setAddress(e.currentTarget.value)}
            disabled={busy}
            required
          />
        </label>
        <button type='submit' className='btn btn-primary min-h-11' disabled={busy}>
          {busy && <span className='loading loading-spinner loading-sm' />}
          {busy ? '连接中…' : '测试并连接'}
        </button>
      </form>

      {saved.length > 0 && (
        <section className='card bg-base-100 flex flex-col gap-2 p-5 shadow-sm'>
          <h3 className='text-sm font-semibold'>已保存的机器</h3>
          {saved.map(m => (
            <button
              key={m.id}
              type='button'
              className='btn btn-ghost min-h-11 justify-start'
              disabled={m.id === active?.id}
              onClick={() => selectMachine(m.id)}
            >
              {m.name}（{m.host}）{m.id === active?.id ? ' · 当前' : ''}
            </button>
          ))}
        </section>
      )}
    </div>
  );
}
