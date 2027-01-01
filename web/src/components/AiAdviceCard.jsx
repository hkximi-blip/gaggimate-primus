import { useRef, useState } from 'preact/hooks';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faRobot } from '@fortawesome/free-solid-svg-icons/faRobot';
import { aiFallbackLabel, aiGateState, aiTextAdvice, loadAiSettings } from '../services/aiSettings.js';
import { Markdown } from './Markdown.jsx';

// Shared AI advice card: cloud when configured+allowed, local
// rules otherwise (labeled), copyable, advice only.
export function AiAdviceCard({ title, buttonLabel, feature, system, buildUser, localText, hint, compact = false, guard = null }) {
  const [state, setState] = useState({ phase: 'idle', source: '', text: '' });
  const [copied, setCopied] = useState(false);
  const tokenRef = useRef(0);

  const run = async () => {
    const token = ++tokenRef.current;
    setCopied(false);
    // Guard (e.g. no active bean): show guidance, never call cloud.
    const blocked = guard?.();
    if (blocked) {
      setState({ phase: 'done', source: '本地提示', text: blocked });
      return;
    }
    const settings = loadAiSettings();
    if (!aiGateState(settings, feature).ready) {
      setState({
        phase: 'done',
        source: aiFallbackLabel('本地规则', settings, feature),
        text: localText(),
      });
      return;
    }
    setState({ phase: 'running', source: '', text: '' });
    try {
      const text = await aiTextAdvice(feature, system, buildUser(), settings);
      if (tokenRef.current !== token) return;
      setState({ phase: 'done', source: '云端 AI', text });
    } catch (error) {
      if (tokenRef.current !== token) return;
      setState({
        phase: 'done',
        source: '本地规则（云端失败）',
        text: `${localText()}\n\n云端调用失败：${error?.message ?? '未知错误'}`,
      });
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(state.text);
      setCopied(true);
    } catch { setCopied(false); }
  };

  return (
    <div className={`card bg-base-100 rounded-3xl ${compact ? 'p-3' : 'p-4 lg:p-5'}`}>
      <div className='flex flex-wrap items-center gap-2'>
        <h3 className={`flex items-center gap-2 font-semibold tracking-tight ${compact ? 'text-sm' : 'text-lg'}`}>
          <FontAwesomeIcon icon={faRobot} className='h-4 w-4' />
          {title}
        </h3>
        <span className='flex-grow' />
        <button
          type='button'
          className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
          disabled={state.phase === 'running'}
          onClick={run}
        >
          {state.phase === 'running' ? '生成中…' : buttonLabel}
        </button>
      </div>
      {state.phase === 'done' ? (
        <div className='mt-2'>
          <div className='flex flex-wrap items-center gap-2'>
            <span className='hoyi-pill'>{state.source}</span>
            <span className='flex-grow' />
            <button
              type='button'
              className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
              onClick={copy}
            >
              {copied ? '已复制' : '复制'}
            </button>
          </div>
          <div className='mt-2 leading-relaxed'><Markdown text={state.text} /></div>
        </div>
      ) : (
        hint && <p className='text-base-content/70 mt-1 text-xs leading-relaxed'>{hint}</p>
      )}
    </div>
  );
}
