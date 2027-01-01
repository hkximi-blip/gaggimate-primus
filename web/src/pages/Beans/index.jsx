import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus';
import { faPen } from '@fortawesome/free-solid-svg-icons/faPen';
import { faTrash } from '@fortawesome/free-solid-svg-icons/faTrash';
import { faDownload } from '@fortawesome/free-solid-svg-icons/faDownload';
import { faUpload } from '@fortawesome/free-solid-svg-icons/faUpload';
import { faJar } from '@fortawesome/free-solid-svg-icons/faJar';
import { faMinus } from '@fortawesome/free-solid-svg-icons/faMinus';
import { faChevronRight } from '@fortawesome/free-solid-svg-icons/faChevronRight';
import { faChevronLeft } from '@fortawesome/free-solid-svg-icons/faChevronLeft';
import { faMugHot } from '@fortawesome/free-solid-svg-icons/faMugHot';
import { faCamera } from '@fortawesome/free-solid-svg-icons/faCamera';
import { faImage } from '@fortawesome/free-solid-svg-icons/faImage';
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark';
import { recognizeBeanImage, cancelBeanOcr, disposeBeanOcr } from './beanOcr.js';
import {
  aiBrewAdvice,
  aiConfigured,
  aiFallbackLabel,
  aiGateState,
  aiOrganizeBeanText,
  aiRecognizeBeanImage,
  aiVisionSupported,
  loadAiSettings,
} from '../../services/aiSettings.js';
import {
  loadBeansState,
  saveBeansState,
  sanitizeState,
  newBeanId,
  beanFreshness,
  beansBackupReminder,
  markBeansExported,
} from './beansStore.js';
import { localBrewAdvice } from './brewAdvice.js';
import { Markdown } from '../../components/Markdown.jsx';
import { ApiServiceContext, machine } from '../../services/ApiService.js';

// TODO: i18n entries for the Chinese labels on this page.
// Bean stock is stored in this browser only (no machine bean API).
// Three-pane layout after the HOYI reference: nav rail (app chrome) ->
// bean list column -> bean detail. Narrow screens collapse to list,
// then a full-width detail with a back button.

const LOW_STOCK_GRAMS = 100;

// Low-saturation pastel rotation for the BEAN number blocks; dark ink
// text keeps them legible on both themes.
const BEAN_BLOCK_COLORS = ['#b9cfe3', '#c3d4b8', '#e3d3b8', '#d8c6e0', '#e8c8c0'];

const ROAST_LEVELS = ['浅烘', '中浅烘', '中烘', '中深烘', '深烘'];
const PROCESSES = ['水洗', '日晒', '蜜处理', '厌氧', '湿刨', '其他'];

function freshnessPill(bean) {
  const fresh = beanFreshness(bean);
  if (!fresh.phase) return { label: fresh.label || '未知 · 缺烘焙日期', tone: 'muted' };
  if (fresh.phase === 'resting') return { label: fresh.label, tone: 'info' };
  if (fresh.phase === 'tasting') return { label: '赏味期', tone: 'signature' };
  return { label: '已过赏味', tone: 'warn' };
}

function StatusPill({ label, tone }) {
  if (tone === 'signature') return <span className='hoyi-pill hoyi-pill-signature'>{label}</span>;
  const toneClass =
    tone === 'warn'
      ? 'text-data-temp'
      : tone === 'info'
        ? 'text-data-flow'
        : 'text-base-content/70';
  return <span className={`hoyi-pill ${toneClass}`}>{label}</span>;
}

function BeanBlock({ index, small = false }) {
  return (
    <span
      aria-hidden='true'
      className={`flex shrink-0 flex-col items-center justify-center rounded-2xl ${
        small ? 'h-14 w-12' : 'h-16 w-14'
      }`}
      style={{
        backgroundColor: BEAN_BLOCK_COLORS[index % BEAN_BLOCK_COLORS.length],
        color: '#2b2b26',
      }}
    >
      <span className='text-[10px] font-semibold tracking-widest'>BEAN</span>
      <span className={`num-solid leading-none ${small ? 'text-xl' : 'text-2xl'}`}>
        {index + 1}
      </span>
    </span>
  );
}

function BeanRow({ bean, index, selected, isActive, onSelect }) {
  const pill = freshnessPill(bean);
  const meta = [bean.batch && `批次 ${bean.batch}`, bean.roaster, bean.roastLevel]
    .filter(Boolean)
    .join(' · ');
  return (
    <button
      type='button'
      onClick={() => onSelect(bean.id)}
      aria-current={selected ? 'true' : undefined}
      className={`flex w-full items-center gap-3 rounded-3xl p-4 text-left transition-colors ${
        selected ? 'bg-base-100' : 'hover:bg-base-100/60'
      }`}
    >
      <BeanBlock index={index} />
      <span className='min-w-0 flex-1'>
        <span className='line-clamp-2 font-semibold tracking-tight'>{bean.name}</span>
        {meta && <span className='text-base-content/70 mt-0.5 block truncate text-sm'>{meta}</span>}
        <span className='mt-1.5 flex flex-wrap items-center gap-1.5'>
          {isActive && <span className='hoyi-pill hoyi-pill-signature'>在用</span>}
          {pill && <StatusPill {...pill} />}
          {bean.totalGrams > 0 && bean.remainingGrams <= 0 && <StatusPill label='已用完' tone='muted' />}
          {bean.flavors && (
            <span className='text-base-content/70 truncate text-sm'>{bean.flavors}</span>
          )}
        </span>
      </span>
      <span className='flex shrink-0 items-center gap-1'>
        <span className='num-solid text-lg'>{Math.round(bean.remainingGrams)}</span>
        <span className='num-solid text-base-content/70 text-sm'>g</span>
        <FontAwesomeIcon icon={faChevronRight} className='text-base-content/70 h-3.5 w-3.5' />
      </span>
    </button>
  );
}

function DetailRow({ label, value, className = '' }) {
  return (
    <div
      className={`border-base-content/10 flex items-baseline justify-between gap-4 border-b py-2 lg:py-2.5 ${className}`}
    >
      <dt className='text-base-content/70 shrink-0 text-sm'>{label}</dt>
      <dd className='text-right font-medium break-words'>{value || '—'}</dd>
    </div>
  );
}

function BeanDetail({
  bean,
  index,
  isActive,
  doseGrams,
  onBack,
  onAdd,
  onDeduct,
  onBrew,
  onEdit,
  onDelete,
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [advice, setAdvice] = useState({ phase: 'idle', source: '', text: '' });
  const [withProfile, setWithProfile] = useState(false);
  const [copied, setCopied] = useState(false);
  const adviceTokenRef = useRef(0);
  const adviceCardRef = useRef(null);
  const apiService = useContext(ApiServiceContext);
  useEffect(() => {
    adviceTokenRef.current += 1;
    setAdvice({ phase: 'idle', source: '', text: '' });
    setCopied(false);
  }, [bean.id]);
  const fresh = beanFreshness(bean);

  // Advice renders in place in this card. The click must never
  // bubble to any ancestor (preview webviews / list rows) or
  // submit a form — owner bug: tapping it jumped back home.
  const runAdvice = async event => {
    event?.preventDefault();
    event?.stopPropagation();
    adviceCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const token = ++adviceTokenRef.current;
    const settings = loadAiSettings();
    // Carrying profile parameters additionally requires the
    // profiles purpose; central gate in chatCompletion re-checks.
    const extraPurposes = withProfile ? ['useForProfiles'] : [];
    if (!aiGateState(settings, 'brew-advice', extraPurposes).ready) {
      setAdvice({
        phase: 'done',
        source: aiFallbackLabel('本地规则建议', settings, 'brew-advice', extraPurposes),
        text: localBrewAdvice(bean, fresh),
      });
      return;
    }
    setAdvice({ phase: 'running', source: '', text: '' });
    try {
      let profile = null;
      let profileNote = '';
      if (withProfile) {
        const status = machine.value;
        if (status.connected && status.status?.selectedProfileId && apiService) {
          try {
            const res = await apiService.request({
              tp: 'req:profiles:load',
              id: status.status.selectedProfileId,
            });
            profile = res.profile ?? null;
          } catch { profileNote = '（当前方案读取失败，未带方案参数）'; }
        } else {
          profileNote = '（机器未连接，未带方案参数）';
        }
      }
      const text = await aiBrewAdvice(bean, fresh, profile, settings);
      if (adviceTokenRef.current !== token) return;
      setAdvice({ phase: 'done', source: `云端 AI 建议${profileNote}`, text });
    } catch (error) {
      if (adviceTokenRef.current !== token) return;
      setAdvice({
        phase: 'done',
        source: '本地规则建议（云端失败）',
        text: `${localBrewAdvice(bean, fresh)}\n\n云端调用失败：${error?.message ?? '未知错误'}`,
      });
    }
  };

  const copyAdvice = async () => {
    try {
      await navigator.clipboard.writeText(advice.text);
      setCopied(true);
    } catch { setCopied(false); }
  };
  const percent =
    bean.totalGrams > 0
      ? Math.min(100, Math.max(0, (bean.remainingGrams / bean.totalGrams) * 100))
      : 0;
  const low = bean.remainingGrams > 0 && bean.remainingGrams < LOW_STOCK_GRAMS;
  const freshPercent =
    fresh.days === null ? 0 : Math.min(100, Math.max(0, (fresh.days / fresh.tasteDays) * 100));
  const freshLabel =
    fresh.phase === 'resting'
      ? `养豆中 · 还有 ${fresh.restDays - fresh.days} 天进赏味期`
      : fresh.phase === 'tasting'
        ? `赏味期 · 剩 ${fresh.tasteLeft} 天`
        : fresh.phase === 'past'
          ? '已过赏味'
          : '填写烘焙日期后自动算赏味期';

  return (
    <section
      aria-label={`${bean.name} 详情`}
      className='flex min-w-0 flex-col gap-3 lg:h-full lg:min-h-0 lg:gap-4'
    >
      <div className='flex flex-wrap items-center gap-2'>
        <button
          type='button'
          className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 lg:!hidden'
          onClick={onBack}
        >
          <FontAwesomeIcon icon={faChevronLeft} className='h-3.5 w-3.5' />
          豆单
        </button>
        <span className='flex-grow' />
        <button
          type='button'
          className='hoyi-pill-control v2-primary-btn min-h-11 px-5'
          onClick={onAdd}
        >
          <FontAwesomeIcon icon={faPlus} className='h-3.5 w-3.5' />
          添加一袋豆子
        </button>
        <button
          type='button'
          className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10'
          disabled={bean.remainingGrams <= 0}
          onClick={() => onDeduct(bean.id)}
        >
          <FontAwesomeIcon icon={faMinus} className='h-3 w-3' />
          一杯扣减 <span className='num-solid'>{doseGrams}</span>g
        </button>
      </div>

      <div className='flex flex-wrap items-center gap-3'>
        <BeanBlock index={index} small />
        <h2 className='min-w-0 text-3xl font-semibold tracking-tight break-words'>{bean.name}</h2>
        {bean.batch && <span className='hoyi-pill'>批次 {bean.batch}</span>}
        {isActive && <span className='hoyi-pill hoyi-pill-signature'>在用</span>}
        <button
          type='button'
          className='hoyi-pill-control text-base-content/70 hover:bg-base-content/10 hover:text-base-content'
          onClick={() => onEdit(bean)}
          aria-label={`编辑 ${bean.name}`}
          title='编辑'
        >
          <FontAwesomeIcon icon={faPen} className='h-3.5 w-3.5' />
        </button>
      </div>

      {bean.flavors && (
        <p className='flex flex-wrap items-baseline gap-x-3 gap-y-0.5'>
          <span className='text-base-content/70 text-xs font-medium'>风味描述</span>
          <span className='text-lg'>{bean.flavors}</span>
        </p>
      )}

      <div>
        <div className='flex flex-wrap items-end justify-between gap-3'>
          <div className='flex items-baseline gap-2'>
            <span className='num-solid text-6xl leading-none'>
              {Math.round(bean.remainingGrams)}
            </span>
            <span className='num-solid text-base-content/70 text-2xl'>g</span>
          </div>
          <div className='text-right text-sm'>
            <p className='text-base-content/70 flex items-center justify-end gap-2'>
              剩余重量
              {low && <StatusPill label='余量低' tone='warn' />}
            </p>
            {bean.totalGrams > 0 && (
              <p>
                初始库存：<span className='num-solid'>{Math.round(bean.totalGrams)}</span> g
                <span className='num-solid text-base-content/70'> · {Math.round(percent)}%</span>
              </p>
            )}
          </div>
        </div>
        {bean.totalGrams > 0 && (
          <div
            className='bg-base-content/10 mt-2 h-2 overflow-hidden rounded-full'
            role='progressbar'
            aria-valuenow={Math.round(percent)}
            aria-valuemin='0'
            aria-valuemax='100'
            aria-label='余量'
          >
            <div
              className={`h-full rounded-full ${low ? 'bg-data-temp' : 'bg-primary'}`}
              style={{ width: `${percent}%` }}
            />
          </div>
        )}
      </div>

      <div>
        <div className='flex items-center justify-between gap-3'>
          <span
            className={`hoyi-pill ${fresh.phase === 'tasting' ? 'hoyi-pill-signature' : fresh.phase === 'past' ? 'text-data-temp' : ''}`}
          >
            {freshLabel}
          </span>
          {fresh.days !== null && (
            <span className='text-base-content/70 text-sm'>
              第 <span className='num-solid'>{fresh.days}</span> 天
            </span>
          )}
        </div>
        <div className='bg-base-content/10 relative mt-2 h-1.5 rounded-full' aria-hidden='true'>
          <div className='bg-primary h-full rounded-full' style={{ width: `${freshPercent}%` }} />
          {fresh.days !== null && (
            <span
              className='bg-base-100 border-primary absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2'
              style={{ left: `${freshPercent}%` }}
            />
          )}
        </div>
        <div className='text-base-content/70 mt-1.5 flex justify-between text-sm'>
          <span>
            烘焙 <span className='num-solid'>{bean.roastDate || '—'}</span>
          </span>
          <span>
            养豆 <span className='num-solid'>{fresh.restDays}</span> 天 · 赏味{' '}
            <span className='num-solid'>{fresh.tasteDays}</span> 天
          </span>
        </div>
      </div>

      <dl className='card bg-base-100 grid grid-cols-3 gap-4 rounded-3xl p-4 lg:p-5'>
        <div>
          <dt className='text-base-content/70 text-sm'>购入日期</dt>
          <dd className='num-solid mt-0.5 text-sm whitespace-nowrap sm:text-base'>
            {bean.purchaseDate || '—'}
          </dd>
        </div>
        <div>
          <dt className='text-base-content/70 text-sm'>烘焙日期</dt>
          <dd className='num-solid mt-0.5 text-sm whitespace-nowrap sm:text-base'>
            {bean.roastDate || '—'}
          </dd>
        </div>
        <div>
          <dt className='text-base-content/70 text-sm'>开封日期</dt>
          <dd className='num-solid mt-0.5 text-sm whitespace-nowrap sm:text-base'>
            {bean.openedDate || '—'}
          </dd>
        </div>
      </dl>

      <div className='card bg-base-100 rounded-3xl p-4 lg:p-5'>
        <h3 className='text-lg font-semibold tracking-tight'>烘焙与定位</h3>
        <dl className='mt-1 grid gap-x-8 sm:grid-cols-2'>
          <DetailRow label='烘焙商' value={bean.roaster} />
          <DetailRow label='产地' value={bean.origin} />
          <DetailRow label='处理法' value={bean.process} />
          <DetailRow label='烘焙度' value={bean.roastLevel} />
          <DetailRow label='批次' value={bean.batch} className={bean.notes ? '' : 'sm:col-span-2'} />
          {bean.notes && <DetailRow label='备注' value={bean.notes} />}
        </dl>
      </div>

      <div ref={adviceCardRef} className='card bg-base-100 scroll-mt-4 rounded-3xl p-4 lg:p-5'>
        <div className='flex flex-wrap items-center gap-2'>
          <h3 className='text-lg font-semibold tracking-tight'>冲煮建议</h3>
          <span className='flex-grow' />
          <label className='flex min-h-11 cursor-pointer items-center gap-2 text-sm'>
            <input
              type='checkbox'
              className='checkbox checkbox-primary'
              checked={withProfile}
              onChange={e => setWithProfile(e.currentTarget.checked)}
            />
            带当前方案参数
          </label>
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
            disabled={advice.phase === 'running'}
            onClick={runAdvice}
          >
            {advice.phase === 'running' ? '生成中…' : 'AI 冲煮建议'}
          </button>
        </div>
        {advice.phase === 'done' ? (
          <div className='mt-2'>
            <div className='flex flex-wrap items-center gap-2'>
              <span className='hoyi-pill'>{advice.source}</span>
              <span className='flex-grow' />
              <button
                type='button'
                className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
                onClick={e => { e.preventDefault(); e.stopPropagation(); copyAdvice(); }}
              >
                {copied ? '已复制' : '复制建议'}
              </button>
            </div>
            <div className='mt-2 leading-relaxed'><Markdown text={advice.text} /></div>
          </div>
        ) : (
          <p className='text-base-content/70 mt-1 text-xs leading-relaxed'>
            按产地/处理/烘焙度/风味/养豆天数给粉量、水温、压力曲线思路、粉液比与研磨方向。配置 AI 且允许云端时用云端模型，否则给本地规则建议。只建议，不改方案、不下发机器。
          </p>
        )}
      </div>

      <div className='mt-auto flex flex-col gap-2 pt-1'>
        <div className='flex flex-wrap gap-2'>
          <button
            type='button'
            className='hoyi-pill-control v2-primary-btn min-h-12 flex-1 px-6 text-base'
            onClick={() => onBrew(bean.id)}
          >
            <FontAwesomeIcon icon={faMugHot} className='h-4 w-4' />
            以此豆去萃取
          </button>
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-12 px-5'
            onClick={() => onEdit(bean)}
          >
            <FontAwesomeIcon icon={faPen} className='h-3.5 w-3.5' />
            编辑
          </button>
          {confirmingDelete ? (
            <button
              type='button'
              className='hoyi-pill-control text-error hover:bg-base-content/10 min-h-12 px-5'
              onClick={() => onDelete(bean.id)}
            >
              确认删除
            </button>
          ) : (
            <button
              type='button'
              className='hoyi-pill-control text-base-content/70 hover:bg-base-content/10 hover:text-base-content min-h-12 px-5'
              onClick={() => setConfirmingDelete(true)}
            >
              <FontAwesomeIcon icon={faTrash} className='h-3.5 w-3.5' />
              删除
            </button>
          )}
        </div>
        <p className='text-base-content/70 text-xs'>
          「以此豆去萃取」设为在用并回首页；扣减用上方一杯扣减手动记账，不自动扣库。
        </p>
      </div>
    </section>
  );
}

const EMPTY_FORM = {
  name: '',
  batch: '',
  roaster: '',
  origin: '',
  roastDate: '',
  purchaseDate: '',
  openedDate: '',
  restDays: 5,
  tasteDays: 30,
  totalGrams: '',
  remainingGrams: '',
  roastLevel: '',
  process: '',
  flavors: '',
  notes: '',
};

function Field({ label, children, wide = false }) {
  return (
    <label className={`flex flex-col gap-1.5 ${wide ? 'sm:col-span-2' : ''}`}>
      <span className='text-base-content/70 text-xs font-medium'>{label}</span>
      {children}
    </label>
  );
}

const inputClass =
  'bg-base-content/5 border-base-content/10 min-h-11 w-full rounded-xl border px-3 text-base';

function BeanForm({ initial, onCancel, onSave }) {
  const [form, setForm] = useState(initial);
  // Any manual edit takes the field out of the auto-filled set, so
  // a later AI pass can never overwrite what the user corrected.
  const set = (key, value) => {
    autoFilledKeysRef.current.delete(key);
    setForm(prev => ({ ...prev, [key]: value }));
  };
  const nameMissing = !form.name.trim();
  const cameraRef = useRef(null);
  const uploadRef = useRef(null);
  const [ocr, setOcr] = useState({ phase: 'idle', progress: 0, message: '', raw: '' });
  // One token shared by OCR and AI: starting either invalidates
  // the other's in-flight response, so a stale result never writes.
  const taskTokenRef = useRef(0);
  const ocrRunningRef = useRef(false);
  const lastPhotoRef = useRef(null); // for optional AI vision re-read
  const autoFilledKeysRef = useRef(new Set()); // OCR/AI-filled, AI may overwrite
  const [aiBusy, setAiBusy] = useState(false);
  const aiSettings = loadAiSettings();
  const aiReady = aiSettings.useForBeans && aiSettings.allowCloud !== false && aiConfigured(aiSettings);
  const aiVisionReady = aiReady && aiSettings.allowImages !== false;
  const formRef = useRef(form);
  formRef.current = form;

  // Form closed: cancel in-flight OCR and free the engine.
  useEffect(
    () => () => {
      taskTokenRef.current += 1;
      void disposeBeanOcr();
    },
    [],
  );

  // Fill only empty fields (restDays default counts as empty);
  // AI may also overwrite fields OCR/AI filled earlier, never
  // values the user typed.
  const applyFields = (fields, { overwriteAuto = false } = {}) => {
    const snapshot = formRef.current;
    const fillable = (key, value) =>
      value &&
      (snapshot[key] === '' ||
        snapshot[key] == null ||
        (key === 'restDays' && snapshot[key] === 5) ||
        (overwriteAuto && autoFilledKeysRef.current.has(key)));
    const entries = Object.entries(fields).filter(([k, v]) => fillable(k, v));
    entries.forEach(([k]) => autoFilledKeysRef.current.add(k));
    setForm(prev => {
      const next = { ...prev };
      entries.forEach(([k, v]) => { next[k] = v; });
      return next;
    });
    return entries.length;
  };

  const runAi = async mode => {
    if (aiBusy) return;
    const token = ++taskTokenRef.current;
    const isCurrent = () => taskTokenRef.current === token;
    setAiBusy(true);
    setOcr(prev => ({ ...prev, phase: 'running', progress: 0, message: mode === 'vision' ? 'AI 正在识别豆袋照片…' : 'AI 正在整理识别原文…' }));
    try {
      const fields =
        mode === 'vision'
          ? await aiRecognizeBeanImage(lastPhotoRef.current, aiSettings)
          : await aiOrganizeBeanText(ocr.raw, aiSettings);
      if (!isCurrent()) return;
      const filled = applyFields(fields, { overwriteAuto: true });
      setOcr(prev => ({
        ...prev,
        phase: 'done',
        progress: 1,
        message: filled > 0 ? `AI 已填入/修正 ${filled} 项，请核对后再保存。` : 'AI 没给出可填字段，请手动填写。',
      }));
    } catch (error) {
      if (!isCurrent()) return;
      setOcr(prev => ({ ...prev, phase: 'error', message: error?.message ?? 'AI 调用失败。' }));
    } finally {
      // Unconditional: a token bump (OCR start/cancel) must not
      // leave aiBusy stuck true forever. No second AI run can be
      // in flight meanwhile because aiBusy guards entry.
      setAiBusy(false);
    }
  };

  const runOcr = async event => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    lastPhotoRef.current = file;
    // Kill any previous OCR task first so two recognitions never
    // share the worker / progress stream.
    setAiBusy(false); // OCR start invalidates any AI run
    if (ocrRunningRef.current) await cancelBeanOcr();
    const requestId = ++taskTokenRef.current;
    const isCurrent = () => taskTokenRef.current === requestId;
    ocrRunningRef.current = true;
    setOcr({ phase: 'running', progress: 0, message: '正在加载识别引擎…', raw: '' });
    try {
      const { text: raw, fields, warnings = [] } = await recognizeBeanImage(file, (status, progress) => {
        if (!isCurrent()) return;
        setOcr(prev =>
          prev.phase === 'running'
            ? {
                ...prev,
                progress,
                message: status.startsWith('recognizing text')
                  ? `正在识别豆袋文字（${status.replace('recognizing text ', '')} 通道）…`
                  : '正在加载识别引擎（首次需下载语言包）…',
              }
            : prev,
        );
      });
      if (!isCurrent()) return;
      const filled = applyFields(fields);
      setOcr({
        phase: 'done',
        progress: 1,
        message:
          (filled > 0
            ? `已识别填入 ${filled} 项，请核对后再保存。`
            : '没识别到可用信息，请手动填写。') +
          (warnings.length ? `（${warnings.join('；')}）` : ''),
        raw,
      });
    } catch (error) {
      if (!isCurrent() || error?.code === 'ocr-cancelled') return;
      const messages = {
        'ocr-too-large': '图片太大了（上限 15MB），请换一张小一点的，或手动填写。',
        'ocr-unsupported-format':
          '这张图片浏览器解码不了（多为 HEIC）。iPhone 可在「设置 → 相机 → 格式」选兼容性后重拍，或截图后上传截图，或转 JPG/PNG，或手动填写。',
        'ocr-empty-file': '没读到图片，请重新选择，或手动填写。',
      };
      setOcr({
        phase: 'error',
        progress: 0,
        message:
          messages[error?.code] ??
          '识别失败：首次使用需联网从 CDN 下载识别引擎，请检查网络后重试，或手动填写。',
        raw: '',
      });
    } finally {
      if (isCurrent()) ocrRunningRef.current = false;
    }
  };

  const cancelOcr = async () => {
    taskTokenRef.current += 1;
    setAiBusy(false);
    ocrRunningRef.current = false;
    setOcr({ phase: 'idle', progress: 0, message: '', raw: '' });
    await cancelBeanOcr();
  };

  const submit = event => {
    event.preventDefault();
    if (nameMissing) return;
    const total = Number(form.totalGrams) || 0;
    const remaining =
      form.remainingGrams === '' ? total : Math.max(0, Number(form.remainingGrams) || 0);
    const restDays = Math.max(1, Math.round(Number(form.restDays)) || 5);
    const tasteDays = Math.max(restDays + 1, Math.round(Number(form.tasteDays)) || 30);
    onSave({
      ...form,
      name: form.name.trim(),
      totalGrams: total,
      remainingGrams: remaining,
      restDays,
      tasteDays,
    });
  };

  const text = (key, placeholder) => (
    <input
      className={inputClass}
      value={form[key]}
      placeholder={placeholder}
      onInput={e => set(key, e.currentTarget.value)}
    />
  );
  const date = key => (
    <input
      type='date'
      className={inputClass}
      value={form[key]}
      onInput={e => set(key, e.currentTarget.value)}
    />
  );
  const number = (key, placeholder) => (
    <input
      type='number'
      min='0'
      inputMode='decimal'
      className={`${inputClass} num-solid`}
      value={form[key]}
      placeholder={placeholder}
      onInput={e => set(key, e.currentTarget.value)}
    />
  );

  return (
    <div
      className='fixed inset-0 z-9998 flex items-end justify-center backdrop-blur-sm backdrop-brightness-50 sm:items-center sm:p-4'
      onClick={onCancel}
    >
      <form
        className='card bg-base-100 max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl p-6 sm:rounded-3xl'
        onClick={event => event.stopPropagation()}
        onSubmit={submit}
      >
        <h3 className='text-lg font-semibold tracking-tight'>
          {initial.id ? '编辑豆子' : '添加一袋豆子'}
        </h3>
        <div className='border-base-content/10 bg-base-content/5 mt-4 rounded-2xl border p-3'>
          <div className='flex flex-wrap items-center gap-2'>
            <button
              type='button'
              className='hoyi-pill-control bg-base-100 hover:bg-base-content/10 min-h-11 px-4'
              disabled={ocr.phase === 'running'}
              onClick={() => cameraRef.current?.click()}
            >
              <FontAwesomeIcon icon={faCamera} className='h-4 w-4' />
              拍照识别
            </button>
            <button
              type='button'
              className='hoyi-pill-control bg-base-100 hover:bg-base-content/10 min-h-11 px-4'
              disabled={ocr.phase === 'running'}
              onClick={() => uploadRef.current?.click()}
            >
              <FontAwesomeIcon icon={faImage} className='h-4 w-4' />
              上传截图
            </button>
            {aiReady && ocr.raw && ocr.phase !== 'running' && (
              <button
                type='button'
                className='hoyi-pill-control bg-base-100 hover:bg-base-content/10 min-h-11 px-4'
                disabled={aiBusy}
                onClick={() => runAi('text')}
              >
                AI 整理字段
              </button>
            )}
            {aiVisionReady && aiVisionSupported(aiSettings) && lastPhotoRef.current && ocr.phase !== 'running' && (
              <button
                type='button'
                className='hoyi-pill-control bg-base-100 hover:bg-base-content/10 min-h-11 px-4'
                disabled={aiBusy}
                onClick={() => runAi('vision')}
              >
                AI 视觉识别
              </button>
            )}
            {ocr.raw && !aiReady && (
              <span className='text-base-content/70 text-xs'>
                {aiFallbackLabel('AI 整理不可用', aiSettings, 'beans-text')}（设置 → AI），本地 OCR 结果可用。
              </span>
            )}
            {aiReady && aiSettings.allowImages === false && lastPhotoRef.current && (
              <span className='text-base-content/70 text-xs'>AI 发送图片已关闭，视觉识别禁用。</span>
            )}
            {ocr.phase === 'running' && !aiBusy && (
              <button
                type='button'
                className='hoyi-pill-control text-base-content/70 hover:bg-base-content/10 min-h-11 px-4'
                onClick={cancelOcr}
              >
                <FontAwesomeIcon icon={faXmark} className='h-3.5 w-3.5' />
                取消识别
              </button>
            )}
            <input
              ref={cameraRef}
              type='file'
              accept='image/*'
              capture='environment'
              className='hidden'
              onChange={runOcr}
            />
            <input
              ref={uploadRef}
              type='file'
              accept='image/*'
              className='hidden'
              onChange={runOcr}
            />
          </div>
          <p className='text-base-content/70 mt-2 text-xs'>
            拍豆袋或上传截图，自动填豆名/烘焙商/日期/克数等，核对后再保存。图片只在浏览器本地识别，不上传；首次使用会从第三方 CDN 下载识别引擎（只下载引擎，图片不外发）。
          </p>
          {ocr.phase === 'running' && (
            <div className='mt-2'>
              <div
                className='bg-base-content/10 h-1.5 overflow-hidden rounded-full'
                role='progressbar'
                aria-valuenow={Math.round(ocr.progress * 100)}
                aria-valuemin='0'
                aria-valuemax='100'
                aria-label='识别进度'
              >
                <div
                  className='bg-primary h-full rounded-full transition-[width]'
                  style={{ width: `${Math.round(ocr.progress * 100)}%` }}
                />
              </div>
              <p className='text-base-content/70 mt-1 text-xs' role='status'>
                {ocr.message}
              </p>
            </div>
          )}
          {(ocr.phase === 'done' || ocr.phase === 'error') && (
            <p
              className={`mt-2 text-xs ${ocr.phase === 'error' ? 'text-error' : 'text-base-content/70'}`}
              role='status'
            >
              {ocr.message}
            </p>
          )}
          {ocr.raw && (
            <details className='mt-2'>
              <summary className='text-base-content/70 min-h-11 cursor-pointer py-2 text-xs'>
                查看识别原文
              </summary>
              <pre className='bg-base-100 max-h-40 overflow-y-auto rounded-xl p-3 text-xs whitespace-pre-wrap'>
                {ocr.raw}
              </pre>
            </details>
          )}
        </div>
        <div className='mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2'>
          <Field label='豆名（必填）' wide>
            <input
              className={inputClass}
              value={form.name}
              onInput={e => set('name', e.currentTarget.value)}
              placeholder='如：埃塞俄比亚 耶加雪菲 沃卡水洗'
              autoFocus
            />
          </Field>
          <Field label='批次'>{text('batch', '如：1')}</Field>
          <Field label='烘焙商'>{text('roaster')}</Field>
          <Field label='产地'>{text('origin', '如：埃塞俄比亚')}</Field>
          <Field label='烘焙度'>
            <select
              className={inputClass}
              value={form.roastLevel}
              onChange={e => set('roastLevel', e.currentTarget.value)}
            >
              <option value=''>未填写</option>
              {ROAST_LEVELS.map(level => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </Field>
          <Field label='处理法'>
            <select
              className={inputClass}
              value={form.process}
              onChange={e => set('process', e.currentTarget.value)}
            >
              <option value=''>未填写</option>
              {PROCESSES.map(process => (
                <option key={process} value={process}>
                  {process}
                </option>
              ))}
            </select>
          </Field>
          <Field label='烘焙日期'>{date('roastDate')}</Field>
          <Field label='购入日期'>{date('purchaseDate')}</Field>
          <Field label='开封日期'>{date('openedDate')}</Field>
          <Field label='养豆天数'>{number('restDays', '5')}</Field>
          <Field label='赏味天数（自烘焙起）'>{number('tasteDays', '30')}</Field>
          <Field label='总克数 (g)'>{number('totalGrams', '200')}</Field>
          <Field label='剩余克数 (g，留空等于总量）'>{number('remainingGrams')}</Field>
          <Field label='风味描述' wide>
            {text('flavors', '茉莉花 · 白桃 · 柑橘')}
          </Field>
          <Field label='备注' wide>
            <textarea
              className={`${inputClass} min-h-20 py-2`}
              value={form.notes}
              onInput={e => set('notes', e.currentTarget.value)}
            />
          </Field>
        </div>
        <div className='mt-6 flex justify-end gap-2'>
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 px-5'
            onClick={onCancel}
          >
            取消
          </button>
          <button
            type='submit'
            disabled={nameMissing}
            className='hoyi-pill-control v2-primary-btn px-5'
          >
            保存
          </button>
        </div>
      </form>
    </div>
  );
}

function EmptyState({ onAdd }) {
  return (
    <div className='card bg-base-100 flex flex-col items-center gap-4 rounded-3xl px-6 py-12 text-center'>
      <div className='border-base-content/20 flex h-20 w-20 items-center justify-center rounded-3xl border-2 border-dashed'>
        <FontAwesomeIcon icon={faJar} className='text-base-content/70 h-8 w-8' />
      </div>
      <div>
        <p className='text-lg font-semibold tracking-tight'>豆仓还是空的</p>
        <p className='text-base-content/70 mt-1 text-sm'>
          添加第一包豆，记录烘焙日期、余量和风味，养豆与赏味期会自动算。
        </p>
      </div>
      <div className='flex flex-wrap justify-center gap-1.5' aria-hidden='true'>
        {['豆名', '批次', '赏味期', '剩余克数'].map(label => (
          <span
            key={label}
            className='hoyi-pill text-base-content/70 border-base-content/20 border border-dashed bg-transparent'
          >
            {label}
          </span>
        ))}
      </div>
      <button
        type='button'
        className='hoyi-pill-control v2-primary-btn min-h-12 px-6 text-base'
        onClick={onAdd}
      >
        <FontAwesomeIcon icon={faPlus} className='h-4 w-4' />
        添加第一包豆
      </button>
    </div>
  );
}

export function Beans() {
  const loc = useLocation();
  const [state, setState] = useState(loadBeansState);
  const [editing, setEditing] = useState(null); // null | form values
  const [notice, setNotice] = useState('');
  const [, setBackupTick] = useState(0); // re-check backup reminder after export
  const [selectedId, setSelectedId] = useState(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const importRef = useRef(null);

  const firstSaveRef = useRef(true);
  useEffect(() => {
    const ok = saveBeansState(state);
    if (!ok && !firstSaveRef.current) {
      setNotice('保存到浏览器失败（存储已满或被禁用），本次修改刷新后会丢失，请先导出备份。');
    }
    firstSaveRef.current = false;
  }, [state]);

  const { beans, activeId, doseGrams } = state;
  const totalRemaining = beans.reduce((sum, bean) => sum + bean.remainingGrams, 0);
  const selectedIndex = Math.max(
    0,
    beans.findIndex(bean => bean.id === selectedId),
  );
  const selected = beans[selectedIndex];

  const update = patch => setState(prev => ({ ...prev, ...patch }));

  const saveBean = values => {
    if (values.id) {
      update({ beans: beans.map(bean => (bean.id === values.id ? values : bean)) });
      setSelectedId(values.id);
    } else {
      const bean = { ...values, id: newBeanId() };
      update({ beans: [bean, ...beans], activeId: activeId ?? bean.id });
      setSelectedId(bean.id);
      setMobileDetail(true);
    }
    setEditing(null);
  };

  const deleteBean = id => {
    update({
      beans: beans.filter(bean => bean.id !== id),
      activeId: activeId === id ? null : activeId,
    });
    setSelectedId(null);
    setMobileDetail(false);
  };

  const deduct = id =>
    update({
      beans: beans.map(bean =>
        bean.id === id
          ? { ...bean, remainingGrams: Math.max(0, bean.remainingGrams - doseGrams) }
          : bean,
      ),
    });

  const brewWith = id => {
    update({ activeId: id });
    loc.route('/');
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `gaggimate-beans-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    markBeansExported(state);
    setBackupTick(t => t + 1);
    setNotice('已导出豆仓备份 JSON，请存到安全的地方。');
  };

  const importJson = async event => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    try {
      const parsed = sanitizeState(JSON.parse(await file.text()));
      if (parsed.beans.length === 0) throw new Error('empty');
      setState(parsed);
      markBeansExported(parsed);
      setSelectedId(null);
      setMobileDetail(false);
      setNotice(`已导入 ${parsed.beans.length} 包豆，替换了原有豆仓。`);
    } catch {
      setNotice('导入失败：文件不是有效的豆仓 JSON。');
    }
  };

  const openAdd = () => setEditing({ ...EMPTY_FORM });
  const openEdit = bean =>
    setEditing({ ...bean, totalGrams: bean.totalGrams || '', remainingGrams: bean.remainingGrams });

  if (beans.length === 0) {
    return (
      <div className='flex flex-col gap-4 lg:gap-6'>
        <div className='flex flex-wrap items-baseline gap-3'>
          <h2 className='text-2xl font-semibold tracking-tight'>豆仓</h2>
          <p className='text-base-content/70 text-sm'>豆款 0 · 剩余 0 g</p>
        </div>
        {notice && (
          <p className='hoyi-pill self-start' role='status'>
            {notice}
          </p>
        )}
        <EmptyState onAdd={openAdd} />
        <div className='flex flex-wrap items-center gap-2'>
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 h-11 min-h-11'
            onClick={() => importRef.current?.click()}
          >
            <FontAwesomeIcon icon={faUpload} className='h-3.5 w-3.5' />
            导入备份
          </button>
          <input
            ref={importRef}
            type='file'
            accept='application/json,.json'
            className='hidden'
            onChange={importJson}
          />
          <p className='text-base-content/70 text-xs'>
            豆仓数据保存在当前浏览器本地，不与咖啡机同步。
          </p>
        </div>
        {editing && (
          <BeanForm initial={editing} onCancel={() => setEditing(null)} onSave={saveBean} />
        )}
      </div>
    );
  }

  return (
    <div className='grid grid-cols-1 items-start gap-4 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(300px,1fr)_2fr] lg:items-stretch lg:gap-6'>
      <section
        aria-label='豆单'
        className={`min-w-0 flex-col gap-3 lg:h-full lg:min-h-0 ${
          mobileDetail ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className='flex flex-wrap items-baseline gap-3 px-1'>
          <h2 className='text-2xl font-semibold tracking-tight'>豆仓</h2>
          <p className='text-base-content/70 text-sm'>
            豆款 <span className='num-solid'>{beans.length}</span> · 剩余{' '}
            <span className='num-solid'>{Math.round(totalRemaining)}</span> g
          </p>
          <span className='flex-grow' />
          <button
            type='button'
            className='hoyi-pill-control v2-primary-btn lg:!hidden'
            onClick={openAdd}
          >
            <FontAwesomeIcon icon={faPlus} className='h-3.5 w-3.5' />
            添加
          </button>
        </div>
        <h3 className='px-1 text-lg font-semibold tracking-tight'>在库咖啡豆</h3>
        {beansBackupReminder(state) && (
          <p
            role='alert'
            className='bg-warning/15 text-base-content flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2 text-sm'
          >
            <span className='min-w-0 flex-1'>{beansBackupReminder(state)}</span>
            <button
              type='button'
              className='hoyi-pill-control bg-base-100 min-h-11 px-3 font-semibold'
              onClick={exportJson}
            >
              立即导出备份
            </button>
          </p>
        )}
        {/* The list is the only scroll owner in this pane, and only
            when there are more beans than fit one screen. */}
        <div className='flex flex-col gap-1 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1'>
          {beans.map((bean, index) => (
            <BeanRow
              key={bean.id}
              bean={bean}
              index={index}
              selected={bean.id === selected.id}
              isActive={bean.id === activeId}
              onSelect={id => {
                setSelectedId(id);
                setMobileDetail(true);
              }}
            />
          ))}
        </div>
        <div className='flex flex-wrap items-center gap-2 px-1 pt-2'>
          <label className='hoyi-pill-control bg-base-content/5 h-11 min-h-11 gap-2'>
            每杯
            <input
              type='number'
              min='1'
              inputMode='decimal'
              aria-label='每杯粉量（克）'
              className='num-solid w-12 bg-transparent text-center outline-none'
              value={doseGrams}
              onInput={e => {
                const dose = Number(e.currentTarget.value);
                if (Number.isFinite(dose) && dose > 0) update({ doseGrams: dose });
              }}
            />
            g
          </label>
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 h-11 min-h-11'
            onClick={exportJson}
          >
            <FontAwesomeIcon icon={faDownload} className='h-3.5 w-3.5' />
            导出
          </button>
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 h-11 min-h-11'
            onClick={() => importRef.current?.click()}
          >
            <FontAwesomeIcon icon={faUpload} className='h-3.5 w-3.5' />
            导入
          </button>
          <input
            ref={importRef}
            type='file'
            accept='application/json,.json'
            className='hidden'
            onChange={importJson}
          />
        </div>
        {notice && (
          <p className='hoyi-pill self-start' role='status'>
            {notice}
          </p>
        )}
        <p className='text-base-content/70 px-1 text-xs'>
          豆仓数据保存在当前浏览器本地，不与咖啡机同步；换设备请用导出 / 导入 JSON 备份。
        </p>
      </section>

      <div className={`min-w-0 lg:h-full lg:min-h-0 ${mobileDetail ? 'block' : 'hidden lg:block'}`}>
        <BeanDetail
          key={selected.id}
          bean={selected}
          index={selectedIndex}
          isActive={selected.id === activeId}
          doseGrams={doseGrams}
          onBack={() => setMobileDetail(false)}
          onAdd={openAdd}
          onDeduct={deduct}
          onBrew={brewWith}
          onEdit={openEdit}
          onDelete={deleteBean}
        />
      </div>

      {editing && (
        <BeanForm initial={editing} onCancel={() => setEditing(null)} onSave={saveBean} />
      )}
    </div>
  );
}
