import { machine } from './ApiService.js';
import { activeMachine } from '../app/machines.js';
import { safeStorage, storagePersistent } from '../utils/safeStorage.js';
import { aiConfigured, loadAiSettings, AI_PROVIDERS } from './aiSettings.js';

// One-tap power-on self test. Read-only by design: it never starts
// brewing, heating, flushing or any actuator — it only listens to
// status frames and issues read requests (profiles list, settings).
const wait = ms => new Promise(r => setTimeout(r, ms));

function cancelledError() {
  const err = new Error('自检已取消');
  err.name = 'SelfTestCancelled';
  return err;
}
const throwIfCancelled = signal => {
  if (signal?.aborted) throw cancelledError();
};

function withTimeout(p, ms, label, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`${label}超时（${ms / 1000}s）`));
    }, ms);
    const onAbort = () => {
      cleanup();
      reject(cancelledError());
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(p).then(
      v => { cleanup(); resolve(v); },
      e => { cleanup(); reject(e); },
    );
  });
}

// Polls predicate; returns true/false, throws on cancel. `abortWhen`
// lets a WS disconnect end the wait immediately instead of timing out.
async function waitFor(predicate, ms, { signal, abortWhen, step = 150 } = {}) {
  const deadline = Date.now() + ms;
  for (;;) {
    throwIfCancelled(signal);
    if (predicate()) return true;
    if (abortWhen?.()) return false;
    if (Date.now() >= deadline) return predicate();
    await wait(step);
  }
}

// Rejects as soon as the WS connection drops, so a mid-request
// disconnect fails fast instead of waiting out the step timeout.
function raceDisconnect(promise, connected) {
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      if (!connected()) {
        clearInterval(timer);
        reject(new Error('连接已断开，读取中止'));
      }
    }, 150);
    Promise.resolve(promise).then(
      v => { clearInterval(timer); resolve(v); },
      e => { clearInterval(timer); reject(e); },
    );
  });
}

export const SELF_TEST_STEPS = [
  { id: 'connect', label: '机器连接' },
  { id: 'status', label: '状态帧（WebSocket）' },
  { id: 'capabilities', label: 'S1 能力位图' },
  { id: 'sensors', label: 'S2 温度 / 压力零点' },
  { id: 'tank', label: 'S3 水箱液位' },
  { id: 'steam', label: 'S4 蒸汽锅炉' },
  { id: 'profiles', label: '方案读取' },
  { id: 'settings', label: '设置读取' },
  { id: 'scale', label: 'S5 蓝牙称' },
  { id: 'scaleDelay', label: 'S6 秤延迟设置' },
  { id: 'storage', label: '本地存储' },
  { id: 'ai', label: 'AI 配置' },
];

// Module-level mutex: two panels (home dialog + settings tab) must not
// run concurrently and pollute each other's results.
let activeRun = null;

// onStep(id, {state:'running'|'pass'|'warn'|'fail'|'skip', detail})
// options.signal: AbortSignal to cancel (panel unmount / dialog close).
export function runSelfTest(api, onStep, options = {}) {
  if (activeRun) {
    const err = new Error('已有自检正在运行，请等它结束');
    err.name = 'SelfTestBusy';
    return Promise.reject(err);
  }
  const run = runSelfTestInner(api, onStep, options).finally(() => {
    if (activeRun === run) activeRun = null;
  });
  activeRun = run;
  return run;
}

async function runSelfTestInner(api, onStep, { signal } = {}) {
  const results = {};
  const report = (id, state, detail) => {
    results[id] = { state, detail };
    onStep?.(id, results[id]);
  };
  const connected = () => machine.value.connected;

  try {
    report('connect', 'running', '等待连接…');
    if (await waitFor(connected, 4000, { signal })) {
      const host = activeMachine.value?.host;
      report('connect', 'pass', host ? `已连接 ${host}` : '已连接（同源）');
    } else {
      report('connect', 'fail', '未连接：确认机器开机、同一 Wi-Fi，手机端在设置→手机连接填机器地址');
    }
    const online = results.connect.state === 'pass';
    // Snapshot captured at the moment a fresh status frame arrives;
    // sensors/scale judge from this snapshot, never from later reads.
    let frameSnapshot = null;

    report('status', 'running', '等待状态帧…');
    if (!online) {
      report('status', 'skip', '未连接，跳过');
    } else {
      let frame = null;
      const listenerId = api.on('evt:status', m => {
        if (frame) return;
        frame = m;
        frameSnapshot = {
          ...(machine.value.status ?? {}),
          ...(m?.ct !== undefined ? { currentTemperature: m.ct } : {}),
          ...(m?.pr !== undefined ? { currentPressure: m.pr } : {}),
          ...(m?.bc !== undefined ? { bluetoothConnected: m.bc } : {}),
          ...(m?.scaleSource !== undefined ? { activeScaleSource: m.scaleSource } : {}),
          ...(m?.sbat !== undefined ? { scaleBattery: m.sbat } : {}),
          ...(m?.cst !== undefined ? { currentSteamTemperature: m.cst } : {}),
          ...(m?.htl !== undefined ? { hasTankLevel: m.htl } : {}),
          ...(m?.tlo !== undefined ? { tankLevelOK: m.tlo } : {}),
          ...(m?.hsl !== undefined ? { hasSteamLevel: m.hsl } : {}),
          ...(m?.sbl !== undefined ? { steamBoilerLow: m.sbl } : {}),
          capabilities: { ...(machine.value.capabilities ?? {}) },
        };
      });
      let got;
      try {
        got = await waitFor(() => frame !== null, 4000, {
          signal,
          abortWhen: () => !connected(),
        });
      } finally {
        api.off('evt:status', listenerId);
      }
      if (!got) frameSnapshot = null;
      report(
        'status',
        got ? 'pass' : 'fail',
        got ? '状态帧正常推送' : connected() ? '4 秒内没收到状态帧' : '等待状态帧时连接断开',
      );
    }
    throwIfCancelled(signal);

    report('capabilities', 'running', '读能力位图…');
    if (!online || !frameSnapshot) {
      report('capabilities', online ? 'skip' : 'na', online ? '没收到新状态帧' : '未连接');
    } else {
      const caps = frameSnapshot.capabilities ?? {};
      const names = [['dualBoiler','双锅炉'],['pressure','压力传感器'],['hardwareScale','硬件称'],['gearpumpAddon','齿轮泵'],['ledControl','LED'],['tof','TOF'],['sdCard','SD卡'],['headless','无屏']];
      const on = names.filter(([k]) => caps[k]).map(([,n]) => n);
      report('capabilities', 'pass', on.length ? `具备：${on.join('、')}` : '未上报能力位（记录，不判失败）');
    }

    report('sensors', 'running', '读取读数…');
    if (!online || !frameSnapshot) {
      report('sensors', online ? 'skip' : 'na', online ? '没收到新状态帧，不用旧读数判定' : '未连接');
    } else {
      const temp = frameSnapshot.currentTemperature;
      const pressure = frameSnapshot.currentPressure;
      const hasPressure = frameSnapshot.capabilities?.pressure; // undefined = 未上报≠无传感器
      const tempOk = Number.isFinite(temp) && temp >= -5 && temp <= 120;
      if (!tempOk) {
        report('sensors', 'fail', `温度传感器异常：${temp ?? '—'}°C（应在 −5~120）`);
      } else if (hasPressure === false) {
        report('sensors', 'pass', `水温 ${temp.toFixed(1)}°C · 无压力传感器，零点不适用`);
      } else if (!Number.isFinite(pressure)) {
        report('sensors', 'fail', `水温 ${temp.toFixed(1)}°C · 压力读数缺失`);
      } else if (pressure <= -1 || pressure >= 20) {
        report('sensors', 'fail', `水温 ${temp.toFixed(1)}°C · 压力读数 ${pressure.toFixed(1)} bar 超出物理范围，传感器异常`);
      } else if (Math.abs(pressure) > 0.5) {
        report('sensors', 'warn', `水温 ${temp.toFixed(1)}°C · 压力零点偏移 ${pressure.toFixed(2)} bar（>0.5，静置时应接近 0）`);
      } else {
        report('sensors', 'pass', `水温 ${temp.toFixed(1)}°C · 压力零点 ${pressure.toFixed(2)} bar`);
      }
    }

    report('tank', 'running', '查水箱…');
    if (!online || !frameSnapshot) {
      report('tank', online ? 'skip' : 'na', online ? '没收到新状态帧' : '未连接');
    } else if (!frameSnapshot.hasTankLevel) {
      report('tank', 'na', '无水箱液位传感器，请人工确认水量');
    } else if (frameSnapshot.tankLevelOK === false) {
      report('tank', 'fail', '水箱空/液位低，阻塞萃取，先加水');
    } else if (frameSnapshot.tankLevelOK === true) {
      report('tank', 'pass', '水箱液位正常');
    } else {
      report('tank', 'warn', '液位状态未知，请人工确认水量');
    }

    report('steam', 'running', '查蒸汽锅炉…');
    if (!online || !frameSnapshot) {
      report('steam', online ? 'skip' : 'na', online ? '没收到新状态帧' : '未连接');
    } else if (frameSnapshot.capabilities?.dualBoiler === false) {
      report('steam', 'na', '非双锅炉，蒸汽锅炉不适用');
    } else {
      const cst = frameSnapshot.currentSteamTemperature;
      const low = frameSnapshot.hasSteamLevel && frameSnapshot.steamBoilerLow;
      if (!Number.isFinite(cst)) report('steam', 'warn', '未读到蒸汽温度，请人工确认蒸汽锅已充水');
      else if (cst > 213) report('steam', 'fail', `蒸汽温度 ${cst.toFixed(0)}°C 超硬上限 213，立即停机检查`);
      else if (cst >= 210) report('steam', 'warn', `蒸汽温度 ${cst.toFixed(0)}°C 接近上限 213`);
      else if (low) report('steam', 'warn', `蒸汽 ${cst.toFixed(0)}°C · 蒸汽锅液位低，先补水`);
      else if (cst < 100) report('steam', 'warn', `蒸汽温度 ${cst.toFixed(0)}°C 未到工作区（冷机正常）；无液位传感器时人工确认已充水`);
      else report('steam', 'pass', `蒸汽温度 ${cst.toFixed(0)}°C（100–213 内）`);
    }

    report('profiles', 'running', '读取方案列表…');
    if (!online) {
      report('profiles', 'skip', '未连接，跳过（本地草稿不受影响）');
    } else if (!connected()) {
      report('profiles', 'fail', '连接已断开，方案读取中止');
    } else {
      try {
        const res = await raceDisconnect(
          withTimeout(api.request({ tp: 'req:profiles:list', minimal: true }), 6000, '方案读取', signal),
          connected,
        );
        const list = res?.profiles ?? res?.list;
        if (!Array.isArray(list)) {
          report('profiles', 'warn', '响应缺少 profiles/list 字段，无法确认机器方案');
        } else if (list.length === 0) {
          report('profiles', 'warn', '机器里 0 个方案，需先同步/新建方案才能开萃');
        } else {
          report('profiles', 'pass', `读到 ${list.length} 个机器方案`);
        }
      } catch (err) {
        if (err?.name === 'SelfTestCancelled') throw err;
        report('profiles', 'fail', err?.message || String(err));
      }
    }
    throwIfCancelled(signal);

    let settingsData = null;
    report('settings', 'running', '读取机器设置…');
    if (!online) {
      report('settings', 'skip', '未连接，跳过');
    } else if (!connected()) {
      report('settings', 'fail', '连接已断开，设置读取中止');
    } else {
      const host = activeMachine.value?.host;
      const url = host ? `http://${host}/api/settings` : '/api/settings';
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 5000);
      const onCancel = () => controller.abort();
      signal?.addEventListener('abort', onCancel, { once: true });
      // Disconnect during the fetch aborts it and fails the step —
      // a dropped machine must never be misread as a CORS skip.
      let disconnected = false;
      const disconnectWatcher = setInterval(() => {
        if (!connected()) {
          disconnected = true;
          controller.abort();
        }
      }, 150);
      try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) {
          report('settings', 'fail', `机器返回 HTTP ${res.status}，设置读取失败`);
        } else {
          let data;
          try {
            data = await res.json();
          } catch (err) {
            if (signal?.aborted) throw cancelledError();
            report('settings', 'fail', `设置响应解析失败：${err?.message || String(err)}`);
            data = undefined;
          }
          if (data !== undefined) {
            const count = data && typeof data === 'object' ? Object.keys(data).length : 0;
            if (count === 0) {
              report('settings', 'warn', '设置响应为空，无法确认机器设置');
            } else {
              settingsData = data;
              report('settings', 'pass', `设置可读（${count} 项）`);
            }
          }
        }
      } catch (err) {
        if (signal?.aborted) throw cancelledError();
        if (disconnected || !connected()) {
          report('settings', 'fail', '连接已断开，设置读取中止');
        } else if (timedOut || err?.name === 'AbortError') {
          report('settings', 'fail', '读取超时（5s）');
        } else if (err instanceof TypeError) {
          // fetch TypeError = CORS block or network unreachable: an
          // environment limit on phone mode, not a machine fault.
          report(
            'settings',
            'skip',
            `跨域/网络被浏览器拦截（${err.message}），固件未发 CORS 头；萃取控制不受影响`,
          );
        } else {
          report('settings', 'fail', `读取失败：${err?.message || String(err)}`);
        }
      } finally {
        clearTimeout(timer);
        clearInterval(disconnectWatcher);
        signal?.removeEventListener('abort', onCancel);
      }
    }
    throwIfCancelled(signal);

    report('scale', 'running', '查蓝牙称…');
    if (!online || !frameSnapshot) {
      report('scale', online ? 'skip' : 'na', online ? '没收到新状态帧，不用旧状态判定' : '未连接');
    } else if (frameSnapshot.bluetoothConnected || frameSnapshot.activeScaleSource === 'bluetooth') {
      const battery = frameSnapshot.scaleBattery != null ? ` · 电量 ${frameSnapshot.scaleBattery}%` : '';
      report('scale', 'pass', `蓝牙称已连接${battery}（只读，未归零）`);
    } else {
      report('scale', 'warn', '蓝牙称未连接（流量校核/volumetric 靠它；不用称可忽略）');
    }

    report('scaleDelay', 'running', '读秤延迟设置…');
    if (!online) {
      report('scaleDelay', 'na', '未连接');
    } else if (!settingsData) {
      report('scaleDelay', 'skip', '设置未读到，无法确认延迟 τ');
    } else {
      // brewDelay = predictive delay seconds; delayAdjust = its toggle.
      const { brewDelay, delayAdjust } = settingsData;
      if (brewDelay === undefined && delayAdjust === undefined) {
        report('scaleDelay', 'warn', '设置中未找到秤延迟项，τ 待真机确认');
      } else {
        const parts = [];
        if (brewDelay !== undefined) parts.push(`萃取延迟 ${brewDelay}s`);
        if (delayAdjust !== undefined) parts.push(`预测延迟${delayAdjust ? '开' : '关'}`);
        report('scaleDelay', 'pass', `秤延迟设置：${parts.join(' · ')}（记录值）`);
      }
    }

    report('storage', 'running', '测试本地存储…');
    if (!storagePersistent()) {
      report('storage', 'skip', '存储受限：数据仅本次打开有效，刷新不保存');
    } else {
      // Unique probe key: concurrent runs/panels must not clobber it.
      const probeKey = `gaggimate.selftest.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
      try {
        const probe = `probe-${Date.now()}`;
        safeStorage.setItem(probeKey, probe);
        const back = safeStorage.getItem(probeKey);
        if (back !== probe) throw new Error('写入后读回不一致');
        report('storage', 'pass', '豆仓/草稿/AI 设置可持久保存');
      } catch (err) {
        if (err?.name === 'QuotaExceededError' || err?.name === 'SecurityError') {
          report('storage', 'skip', `存储受限（${err.name}），数据可能不持久`);
        } else {
          report('storage', 'fail', err?.message || String(err));
        }
      } finally {
        try { safeStorage.removeItem(probeKey); } catch { /* residue is harmless */ }
      }
    }

    report('ai', 'running', '查 AI 配置…');
    const ai = loadAiSettings();
    if (aiConfigured(ai)) {
      report('ai', 'pass', `已配置 ${AI_PROVIDERS[ai.provider]?.label ?? ai.provider} · ${ai.model}（未发请求，不耗额度）`);
    } else {
      report('ai', 'skip', '未配置 AI Key（本地规则兜底可用）');
    }

    // Final connectivity recheck: a drop during the last steps must
    // not leave an all-pass verdict on a disconnected machine.
    if (online && !connected()) {
      report('connect', 'fail', '自检期间连接已断开');
    }

    return results;
  } catch (err) {
    if (err?.name === 'SelfTestCancelled') throw err;
    // Unexpected throw: unfinished steps must not silently count as
    // zero failures — mark them failed, then rethrow for the panel.
    for (const step of SELF_TEST_STEPS) {
      if (!results[step.id] || results[step.id].state === 'running') {
        report(step.id, 'fail', `自检异常中断：${err?.message || String(err)}`);
      }
    }
    throw err;
  }
}
