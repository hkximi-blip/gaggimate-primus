import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { ApiServiceContext } from '../services/ApiService.js';
import { clearPerf, loadPerf, perfPressureCap, perfSummary, savePerf } from '../utils/perfStore.js';

// Performance-test wizard. P3 (open-path flow vs Bluetooth scale) and
// P2 (blind-basket max pressure / t90) actually run the pump via a
// temporary [性能测试] profile that is deleted afterwards; results
// stay on this device (perfStore) and cap curve pressure. P1/P4/P5
// remain guided manual steps. Adapted from Claude's phone v2 build.
const TEST_PROFILE_ID = 'kd360s-perftest';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const GROUPS = [
  {
    id: 'P1', title: 'P1 温度（手动调 PID，autotune 不可用）',
    steps: [
      ['P1a brew 温升', '设目标 88–96°C，盯冷机→目标', '爬升 60–120s 通过，>180s 警告；稳态 ±0.5°C', '硬上限 100°C'],
      ['P1b 蒸汽加热', '打奶模式盯蒸汽温度到 190', '不超 213，超 210 警告', '先人工确认蒸汽锅已充水；单次 ≤120s'],
      ['P1c 温度 PID 手动调', '10–20% 步进改参，等 3–5 分钟', '稳态 ±0.5、无振荡、超调 <1°C', '每次改参观察 ≥3 分钟'],
    ],
  },
  { id: 'P2', title: 'P2 盲碗：最高压力与建压时间', run: 'blind', steps: [] },
  { id: 'P3', title: 'P3 空手柄：低压流量（蓝牙秤）', run: 'flow', steps: [] },
  {
    id: 'P4', title: 'P4 秤',
    steps: [
      ['P4a 精度/线性', '已知砝码多点', '误差 <±0.5g 通过', '—'],
      ['P4b 延迟 τ', '滴水→读数稳定时间', '记录并写秤延迟设置', '—'],
      ['P4c 流量校核', '同 P3', '同 P3', '—'],
    ],
  },
  {
    id: 'P5', title: 'P5 flow-ff 标定',
    steps: [['P5a 前馈多项式', '诊断页 (Q,P) 回归拟合 a0–a3 后写回', '拟合后估算误差 <10%', '—']],
  },
];

function PerfRunner({ kind }) {
  const api = useContext(ApiServiceContext);
  const stateRef = useRef({ s: {}, at: 0, running: false });
  const abortRef = useRef('');
  const restUntilRef = useRef(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [perf, setPerf] = useState(loadPerf);
  const [gate, setGate] = useState(false);

  useEffect(() => {
    if (!api) return undefined;
    const stop = reason => {
      if (!abortRef.current) abortRef.current = reason;
      try { api.send({ tp: 'req:process:deactivate' }); } catch { /* already gone */ }
    };
    const listenerId = api.on('evt:status', frame => {
      Object.assign(stateRef.current.s, frame);
      if ('pr' in frame) stateRef.current.at = Date.now();
    });
    const onVis = () => { if (document.hidden && stateRef.current.running) stop('页面切到后台'); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (stateRef.current.running) stop('已离开页面');
      api.off('evt:status', listenerId);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [api]);

  const stop = reason => {
    if (!abortRef.current) abortRef.current = reason;
    try { api.send({ tp: 'req:process:deactivate' }); } catch { /* ignore */ }
  };
  const send = msgObj => { try { api.send(msgObj); } catch { /* surfaced by waiters */ } };
  const waitFor = async (cond, timeoutMs, failMsg) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (abortRef.current) throw new Error(abortRef.current);
      if (cond()) return;
      if (Date.now() > deadline) throw new Error(failMsg);
      await sleep(100);
    }
  };
  const request = async data => {
    const res = await api.request(data);
    if (res?.error) throw new Error(res.error);
    return res;
  };

  const run = async flowTarget => {
    const blind = kind === 'blind';
    const s = stateRef.current.s;
    if (stateRef.current.running || !api) return;
    // Slow state (puid/mode/scale) arrives at most every 10 s; wait
    // for a complete, fresh snapshot before touching the pump.
    const ready = () =>
      Date.now() - stateRef.current.at < 1500 &&
      s.puid !== undefined && s.m !== undefined && s.bc !== undefined;
    if (!ready()) {
      stateRef.current.running = true;
      setBusy(true);
      setMsg('正在读取机器状态…');
      abortRef.current = '';
      for (let i = 0; i < 120 && !ready() && !abortRef.current; i += 1) await sleep(100);
      stateRef.current.running = false;
      setBusy(false);
      if (!ready() || abortRef.current) { setMsg('没有实时数据，请先连接机器'); return; }
      setMsg('');
    }
    if (s.process?.a) { setMsg('机器正在运行'); return; }
    if (blind && (loadPerf().blindCount || 0) >= 3) { setMsg('盲碗测试已达 3 次上限，清除记录后可再测'); return; }
    restUntilRef.current = Math.max(restUntilRef.current, loadPerf().restUntil || 0);
    if (blind && Date.now() < restUntilRef.current) {
      setMsg(`泵在休息，还有 ${Math.ceil((restUntilRef.current - Date.now()) / 1000)} 秒`);
      return;
    }
    if (!blind && !s.bc) { setMsg('蓝牙秤未连接'); return; }
    if (!window.confirm(blind ? '确认已装盲碗并锁紧？人在机器旁？' : '确认已取下盲碗和粉碗，大杯在秤上？')) return;

    stateRef.current.running = true;
    abortRef.current = '';
    setBusy(true);
    setMsg('准备中…');
    const prevProfileId = s.puid;
    const prevMode = s.m;
    const duration = blind ? 10 : 7;
    const samples = [];
    let timer = null;
    let activated = false;
    let error = '';
    try {
      await request({
        tp: 'req:profiles:save',
        profile: {
          id: TEST_PROFILE_ID, label: '[性能测试]', type: 'pro', temperature: 30,
          phases: [{
            name: 'test', phase: 'brew', valve: 1, duration, temperature: 0,
            transition: { type: 'instant', duration: 0, adaptive: false },
            pump: blind
              ? { target: 'pressure', pressure: 11, flow: 0 }
              : { target: 'flow', flow: flowTarget, pressure: 3 },
          }],
        },
      });
      await request({ tp: 'req:profiles:select', id: TEST_PROFILE_ID });
      await waitFor(() => s.puid === TEST_PROFILE_ID, 4000, '测试方案未选中，已取消');
      send({ tp: 'req:change-mode', mode: 1 });
      await waitFor(() => s.m === 1, 4000, '未进入冲煮模式');
      if (!blind) {
        send({ tp: 'req:scale:tare' });
        await sleep(2000);
        if (abortRef.current) throw new Error(abortRef.current);
      }
      const startedAt = Date.now();
      let lastFrameAt = 0;
      activated = true;
      send({ tp: 'req:process:activate' });
      setMsg('运行中…');
      timer = setInterval(() => {
        const frameAt = stateRef.current.at;
        if (Date.now() - frameAt > 1000) { stop('状态中断'); return; }
        if (frameAt === lastFrameAt) return;
        lastFrameAt = frameAt;
        const sample = { t: (Date.now() - startedAt) / 1000, p: s.pr, f: s.fl, w: s.bw };
        samples.push(sample);
        if (sample.p >= 12) stop('压力超过 12 bar');
        if (!blind && sample.p >= 5) stop('空手柄压力异常，检查是否装了盲碗');
        const recent = samples.filter(x => x.t > sample.t - 2).map(x => x.p);
        if (blind && sample.t > 4 && sample.p > 6 && recent.length > 4 &&
            Math.max(...recent) - Math.min(...recent) < 0.15) stop('stable');
      }, 100);
      await waitFor(() => s.process?.a, 3000, '机器没有启动');
      await waitFor(() => !s.process?.a, (duration + 3) * 1000, '超时未结束');
    } catch (e) {
      if (e.message !== 'stable') error = e.message;
    }
    clearInterval(timer);
    if (activated) {
      send({ tp: 'req:process:deactivate' });
      await sleep(1000);
      send({ tp: 'req:process:clear' });
    }
    let result = error ? `中止：${error}` : '数据不足，未记录';
    if (!error && blind && samples.length > 4) {
      const maxBar = Math.max(...samples.map(x => x.p));
      const t90 = samples.find(x => x.p >= maxBar * 0.9).t;
      setPerf(savePerf({ maxBar, t90 }));
      result = `最高 ${maxBar.toFixed(2)} bar，到 90% 约 ${t90.toFixed(1)} s${maxBar < 8.5 ? '；偏低，先查漏，不用来限制曲线' : ''}`;
    }
    const windowSamples = samples.filter(x => x.t >= 3 && x.t <= 7);
    if (!error && !blind && windowSamples.length > 4) {
      const first = windowSamples[0];
      const last = windowSamples[windowSamples.length - 1];
      const actual = (last.w - first.w) / (last.t - first.t);
      if (actual > 0) {
        const est = windowSamples.reduce((sum, x) => sum + x.f, 0) / windowSamples.length;
        setPerf(savePerf({ flows: { ...loadPerf().flows, [flowTarget]: { actual, est } } }));
        result = `称重 ${actual.toFixed(2)}，估算 ${est.toFixed(2)} ml/s`;
      }
    }
    if (blind && activated) { restUntilRef.current = Date.now() + 60000; savePerf({ restUntil: restUntilRef.current, blindCount: (loadPerf().blindCount || 0) + 1 }); }
    try {
      await request({ tp: 'req:profiles:select', id: prevProfileId });
      await request({ tp: 'req:profiles:delete', id: TEST_PROFILE_ID });
      send({ tp: 'req:change-mode', mode: prevMode });
    } catch {
      result += '。请手动选回原方案并删除“[性能测试]”';
    }
    setMsg(`${result}。${(s.pr || 0) <= 0.5 ? '压力已归零。' : '压力未归零，先不要卸手柄。'}`);
    stateRef.current.running = false;
    setBusy(false);
  };

  const hasFlow = Object.keys(perf.flows || {}).length > 0;
  const cap = perfPressureCap(perf);
  return (
    <div className='bg-base-100 rounded-lg px-3 py-2 text-sm'>
      {kind === 'blind' ? (
        <>
          <ol className='list-decimal pl-5'>
            <li>装盲碗锁紧，移开秤和杯子。</li>
            <li>最长 10 秒；异响、漏水先按机器开关。</li>
            <li>显示“压力已归零”后再卸手柄。休息 60 秒，最多 3 次。</li>
          </ol>
          <label className='mt-2 flex items-start gap-2'>
            <input
              type='checkbox' className='checkbox checkbox-sm' checked={gate}
              onChange={e => setGate(e.currentTarget.checked)}
            />
            <span>真机自检已通过，低压流量测试的开始和停止正常</span>
          </label>
          <button
            type='button' className='btn btn-sm mt-2 rounded-full'
            disabled={busy || !gate || !hasFlow} onClick={() => run()}
          >
            开始盲碗测试{hasFlow ? '' : '（先做 P3 流量）'}
          </button>
        </>
      ) : (
        <>
          <ol className='list-decimal pl-5'>
            <li>水箱加满，手柄不装粉碗或盲碗。</li>
            <li>大杯放蓝牙秤上，一次点一档，不滴水后再做下一档。</li>
          </ol>
          {[1.5, 3, 5].map(target => (
            <button
              key={target} type='button' className='btn btn-sm mt-2 mr-2 rounded-full'
              disabled={busy} onClick={() => run(target)}
            >
              {target} ml/s
            </button>
          ))}
        </>
      )}
      {busy && (
        <button
          type='button' className='btn btn-error fixed inset-x-3 bottom-3 z-50'
          onClick={() => stop('手动停止')}
        >
          停止
        </button>
      )}
      <p className='mt-2 font-medium' aria-live='polite'>{msg}</p>
      {perfSummary(perf) && (
        <p className='text-base-content/70 mt-1'>
          已存本机：{perfSummary(perf)}{cap ? `；曲线压力上限 ${cap} bar` : ''}{' '}
          <button
            type='button' className='link' disabled={busy}
            onClick={() => { clearPerf(); setPerf(loadPerf()); }}
          >
            清除
          </button>
        </p>
      )}
    </div>
  );
}

export function PerfWizard() {
  const [open, setOpen] = useState(null);
  return (
    <div className='card bg-base-100 p-5 shadow-sm'>
      <h2 className='text-base font-semibold'>性能测试向导</h2>
      <p className='text-base-content/70 mt-0.5 text-sm'>
        先做 P3，再做 P2；这两项会启动泵。结果只存这台手机。其余项目暂为说明。
      </p>
      <div className='mt-3 flex flex-col gap-2'>
        {GROUPS.map(group => (
          <div key={group.id} className='bg-base-200/60 rounded-xl px-3 py-2'>
            <button
              type='button'
              className='flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm font-medium'
              onClick={() => setOpen(open === group.id ? null : group.id)}
              aria-expanded={open === group.id}
            >
              <span>{group.title}</span>
              <span className='badge badge-outline shrink-0'>{group.run ? '可测' : '说明'}</span>
            </button>
            {open === group.id && group.run && <PerfRunner kind={group.run} />}
            {open === group.id && !group.run && (
              <ul className='flex flex-col gap-2 pb-2'>
                {group.steps.map(([name, how, criteria, safety]) => (
                  <li key={name} className='bg-base-100 rounded-lg px-3 py-2 text-sm'>
                    <div className='font-medium'>{name}</div>
                    <div className='text-base-content/70'>做法：{how}</div>
                    <div className='text-base-content/70'>判据：{criteria}</div>
                    <div className='text-base-content/70'>安全：{safety}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <p className='text-base-content/70 mt-3 text-sm'>
        统一安全中止：水箱空停泵、brew ≤100°C、蒸汽 ≤213°C、压力 &gt;12.5 停、超时中止；测蒸汽前人工确认已充水。
      </p>
    </div>
  );
}
