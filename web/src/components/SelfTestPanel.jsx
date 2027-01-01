import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { ApiServiceContext } from '../services/ApiService.js';
import { SELF_TEST_STEPS, runSelfTest } from '../services/selfTest.js';

const STATE_META = {
  idle: { icon: '·', cls: 'text-base-content/40', label: '待测' },
  running: { icon: '…', cls: 'text-warning', label: '测试中' },
  pass: { icon: '✓', cls: 'text-success', label: '通过' },
  warn: { icon: '!', cls: 'text-warning', label: '警告' },
  fail: { icon: '✕', cls: 'text-error', label: '失败' },
  skip: { icon: '—', cls: 'text-base-content/50', label: '跳过' },
  na: { icon: '○', cls: 'text-base-content/40', label: '不适用' },
};

const TERMINAL = new Set(['pass', 'warn', 'fail', 'skip', 'na']);

// One-tap power-on self test panel. Read-only: no brewing/heating.
export function SelfTestPanel({ compact = false }) {
  const api = useContext(ApiServiceContext);
  const [states, setStates] = useState({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);
  const runIdRef = useRef(0);
  const abortRef = useRef(null);

  // Closing the dialog / leaving the page cancels the run; the runId
  // guard keeps a stale run's callbacks from painting a reopened panel.
  useEffect(
    () => () => {
      runIdRef.current += 1;
      abortRef.current?.abort();
    },
    [],
  );

  const start = async () => {
    if (running) return;
    const runId = ++runIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setError(null);
    setStates({});
    try {
      await runSelfTest(
        api,
        (id, result) => {
          if (runIdRef.current !== runId) return;
          setStates(prev => ({ ...prev, [id]: result }));
        },
        { signal: controller.signal },
      );
    } catch (err) {
      if (runIdRef.current !== runId) return;
      if (err?.name !== 'SelfTestCancelled') {
        setError(err?.message || String(err));
      }
    } finally {
      if (runIdRef.current === runId) setRunning(false);
    }
  };

  const counts = Object.values(states).reduce(
    (acc, r) => ({ ...acc, [r.state]: (acc[r.state] ?? 0) + 1 }),
    {},
  );
  // Conclusion only when all steps reached a terminal state and the
  // run did not throw — never "可以开萃" on a partial/aborted run.
  const finished =
    !running &&
    !error &&
    SELF_TEST_STEPS.every(step => TERMINAL.has(states[step.id]?.state));

  return (
    <div className={compact ? '' : 'card bg-base-100 p-5 shadow-sm'}>
      <div className='flex items-center justify-between gap-3'>
        <div>
          <h2 className='text-base font-semibold'>开机一键测试</h2>
          <p className='text-base-content/70 mt-0.5 text-sm'>
            依次测连接、状态帧、S1–S6（能力/零点/水箱/蒸汽/蓝牙称/秤延迟）、方案、设置、存储与 AI，只读不触发萃取加热。
          </p>
        </div>
        <button
          type='button'
          className='btn btn-primary min-h-11 shrink-0 rounded-full'
          onClick={start}
          disabled={running}
        >
          {running ? '测试中…' : finished || error ? '再测一次' : '开始测试'}
        </button>
      </div>
      <ul className='mt-3 flex flex-col gap-1.5' aria-live='polite'>
        {SELF_TEST_STEPS.map(step => {
          const result = states[step.id];
          const meta = STATE_META[result?.state ?? 'idle'];
          return (
            <li
              key={step.id}
              className='bg-base-200/60 flex items-baseline gap-2 rounded-xl px-3 py-2 text-sm'
            >
              <span className={`w-4 shrink-0 text-center font-semibold ${meta.cls}`} aria-hidden='true'>
                {meta.icon}
              </span>
              <span className='shrink-0 font-medium'>{step.label}</span>
              <span className={`shrink-0 ${meta.cls}`}>{meta.label}</span>
              {result?.detail && (
                <span className='text-base-content/70 min-w-0'>{result.detail}</span>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p className='text-error mt-3 text-sm' role='alert'>
          自检未完成：{error}。不能据此开萃，请重试。
        </p>
      )}
      {finished && (
        <p className='mt-3 text-sm' role='status'>
          测试完成：通过 {counts.pass ?? 0} · 警告 {counts.warn ?? 0} · 失败 {counts.fail ?? 0} · 跳过{' '}
          {counts.skip ?? 0} · 不适用 {counts.na ?? 0}
          {(counts.fail ?? 0) > 0
            ? '，先处理失败项。'
            : (counts.warn ?? 0) > 0
              ? '，有警告项，确认后再开萃。'
              : '，核心就绪，可以开萃（跳过为可选/受限项）。'}
        </p>
      )}
    </div>
  );
}
