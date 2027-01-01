import Sortable, { MultiDrag } from 'sortablejs';
try {
  Sortable?.mount(new MultiDrag());
} catch {
  // to avoid error when vite is reloading the page in dev mode
}

import {
  CategoryScale,
  Chart,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  TimeScale,
} from 'chart.js';
import 'chartjs-adapter-dayjs-4/dist/chartjs-adapter-dayjs-4.esm';
import { ExtendedProfileChart } from '../../components/ExtendedProfileChart.jsx';
import { useConfirmAction } from '../../hooks/useConfirmAction.js';
import { ApiServiceContext, machine } from '../../services/ApiService.js';
import { computed } from '@preact/signals';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Spinner } from '../../components/Spinner.jsx';
import { ensureProfileType, parseProfile, profileImportIssues } from './utils.js';
import { Markdown } from '../../components/Markdown.jsx';
import { downloadJson } from '../../utils/download.js';
import { exportProfileImage, importProfileImage } from '../../utils/profileImage.js';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faStar } from '@fortawesome/free-solid-svg-icons/faStar';
import { faPen } from '@fortawesome/free-solid-svg-icons/faPen';
import { faFileExport } from '@fortawesome/free-solid-svg-icons/faFileExport';
import { faCopy } from '@fortawesome/free-solid-svg-icons/faCopy';
import { faTrashCan } from '@fortawesome/free-solid-svg-icons/faTrashCan';
import { faChevronRight } from '@fortawesome/free-solid-svg-icons/faChevronRight';
import { faChevronLeft } from '@fortawesome/free-solid-svg-icons/faChevronLeft';
import { faFileImport } from '@fortawesome/free-solid-svg-icons/faFileImport';
import { faChartSimple } from '@fortawesome/free-solid-svg-icons/faChartSimple';
import { faEllipsis } from '@fortawesome/free-solid-svg-icons/faEllipsis';
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { ConfirmButton } from '../../components/ConfirmButton.jsx';
import { Tooltip } from '../../components/Tooltip.jsx';
import { faSearch } from '@fortawesome/free-solid-svg-icons/faSearch';
import {
  faAnglesDown,
  faAnglesUp,
  faGripVertical,
  faLayerGroup,
  faRobot,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import {
  loadGroupsState,
  newGroupId,
  saveGroupsState,
  sanitizeGroupsState,
} from './groupsStore.js';
import { FEASIBILITY_RULES, validateProfileLocally } from './feasibility.js';
import {
  aiFallbackLabel,
  aiGateState,
  aiGenerateProfileSpec,
  aiReviewProfile,
  loadAiSettings,
} from '../../services/aiSettings.js';
import { localProfileSpec, specToProfile, validateProfileSpec } from './aiProfile.js';
import { validateProfile, validationSummary } from '../ProfileEdit/profileValidation.js';
import {
  prepareNewMachineProfileWrite,
  requestMachineProfileSave,
  requestMachineProfileSelect,
  syncDraftToMachineProfile,
} from '../../utils/profileWriteGate.js';
import { currentMachineKey } from '../../app/machines.js';
import {
  loadDrafts,
  loadLocalCurrentDraftId,
  removeDraft,
  setDraftSavedProfileId,
  setLocalCurrentDraft,
  stripMachineFields,
  upsertDraft,
} from './draftsStore.js';
import { storagePersistent } from '../../utils/safeStorage.js';
import { beanFreshness, loadBeansState } from '../Beans/beansStore.js';
import { buildStatisticsProfileHref } from '../Statistics/utils/statisticsRoute.js';
import { isSystemProfile } from '../../utils/systemProfiles.js';
import { useProfileList } from '../../services/hooks.js';
import {
  preinfusionSeconds,
  profileCurvePoints,
  profilePriorityLabel,
  profileTargetWeight,
} from '../Home/cards/profileUtils.js';

Chart.register(
  LineController,
  TimeScale,
  LinearScale,
  CategoryScale,
  PointElement,
  LineElement,
  Filler,
  Legend,
);

// TODO: i18n entries for the Chinese labels on this page.
// Three-pane layout matching the bean inventory: nav rail (app chrome)
// -> profile list column -> profile detail. All handlers, limits and
// machine requests are the pre-existing ones; only presentation changed.

const machineConnected = computed(() => machine.value.connected);

const BLOCK_COLORS = ['#b9cfe3', '#c3d4b8', '#e3d3b8', '#d8c6e0', '#e8c8c0'];

function useDelayedValue(value, delayMs) {
  const [delayed, setDelayed] = useState();
  useEffect(() => {
    if (!value) {
      setDelayed(undefined);
      return undefined;
    }
    const timer = setTimeout(() => setDelayed(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return value ? delayed : undefined;
}

const PENDING_VISUAL_DELAY_MS = 200;

function phasesOf(profile) {
  return Array.isArray(profile?.phases) ? profile.phases : [];
}

function totalDuration(profile) {
  return phasesOf(profile).reduce(
    (sum, p) => sum + (Number.isFinite(p?.duration) ? p.duration : 0),
    0,
  );
}

function typeLabel(profile) {
  return profile.type === 'pro' ? '专业' : '简易';
}

function phaseKindLabel(phase) {
  return phase.phase === 'preinfusion' ? '预浸' : '主萃';
}

// Display-only Chinese names for the stock English stage names, keyed
// by phase kind: a name only translates when it is a stock default for
// that kind (e.g. a brew phase the user renamed to "Bloom" stays
// "Bloom"). A user rename that coincides with the stock name for the
// same kind is indistinguishable from the default and still translates;
// the original name remains available in the title attribute.
const STAGE_NAME_ZH = {
  preinfusion: {
    'preinfusion low': '低压预浸',
    'preinfusion bloom': '预浸焖蒸',
    preinfusion: '预浸',
    'pre-infusion': '预浸',
    bloom: '焖蒸',
  },
  brew: {
    'ramp up': '升压',
    'ramp down': '降压',
    hold: '稳压保持',
    extraction: '主萃',
    decline: '衰减',
    finish: '收尾',
  },
};

function stageDisplayName(phase) {
  const name = (phase.name || '').trim();
  const byKind = STAGE_NAME_ZH[phase.phase] ?? {};
  return byKind[name.toLowerCase()] ?? (name || phaseKindLabel(phase));
}

function pumpLabel(phase) {
  const pump = phase.pump;
  if (typeof pump === 'number')
    return pump === 0 ? '停泵' : pump === 1 ? '泵开' : `泵功率 ${pump}%`;
  if (!pump || typeof pump !== 'object') return '—';
  if (pump.target === 'flow') {
    return pump.flow === -1 ? '保持流量' : `流量 ${pump.flow ?? 0} ml/s`;
  }
  return pump.pressure === -1 ? '保持压力' : `压力 ${pump.pressure ?? 0} bar`;
}

// HOYI curve reference: sage SEQ block, tiny label top-left, big stage
// count bottom-right.
function SeqBlock({ count, className = 'h-12 w-12' }) {
  return (
    <span
      aria-hidden='true'
      className={`relative shrink-0 overflow-hidden rounded-2xl ${className}`}
      style={{
        backgroundColor: 'color-mix(in srgb, #c9d8ba 38%, var(--color-base-100))',
        color: 'var(--color-base-content)',
      }}
    >
      <span className='absolute top-1.5 left-2 text-[10px] font-semibold tracking-widest opacity-70'>
        SEQ
      </span>
      <span className='num-solid absolute right-1.5 -bottom-1 text-3xl leading-none opacity-60'>
        {count}
      </span>
    </span>
  );
}

function ProfileRow({
  data,
  selected,
  pending,
  favoriteDisabled,
  unfavoriteDisabled,
  disabledDrag,
  groupName,
  onOpen,
  onSetFavorite,
}) {
  const visiblePending = useDelayedValue(pending, PENDING_VISUAL_DELAY_MS);
  const phases = phasesOf(data);
  const favoriteToggleDisabled = data.favorite ? unfavoriteDisabled : favoriteDisabled;
  const targetWeight = profileTargetWeight(data);
  const meta = [
    phases.length > 0 ? `${phases.length} 阶段` : typeLabel(data),
    totalDuration(data) > 0 ? `${Math.round(totalDuration(data))}s` : null,
    targetWeight != null
      ? `${targetWeight}g`
      : data.temperature != null
        ? `${data.temperature}°C`
        : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      role='listitem'
      className={`profile-card-container flex w-full items-center gap-1.5 rounded-3xl px-2.5 py-1.5 transition-colors ${
        selected ? 'bg-base-100 ring-primary ring-1' : 'hover:bg-base-100/60'
      } ${pending ? 'pointer-events-none' : ''} ${visiblePending ? 'opacity-50' : ''}`}
    >
      <span
        aria-hidden='true'
        title={disabledDrag ? '搜索/筛选/分组显示时不能拖拽排序' : '拖拽排序'}
        onClick={e => e.stopPropagation()}
        className={`drag-handle text-base-content/70 flex h-11 w-5 shrink-0 items-center justify-center ${
          disabledDrag ? 'cursor-not-allowed opacity-50' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        <FontAwesomeIcon icon={faGripVertical} className='h-4 w-4' />
      </span>
      <button
        type='button'
        onClick={() => onOpen(data.id)}
        aria-current={selected ? 'true' : undefined}
        className='flex min-w-0 flex-1 items-center gap-3 text-left'
      >
        <SeqBlock count={phases.length} />
        <span className='min-w-0 flex-1'>
          <span className='line-clamp-2 font-semibold tracking-tight'>{data.label}</span>
          <span className='text-base-content/70 mt-0.5 block truncate text-sm'>{meta}</span>
          {(data.selected || isSystemProfile(data.id) || data.utility || groupName) && (
            <span className='mt-1 flex flex-wrap items-center gap-1.5'>
              {data.selected && <span className='hoyi-pill hoyi-pill-signature'>当前</span>}
              {groupName && (
                <span className='hoyi-pill'>
                  <FontAwesomeIcon icon={faLayerGroup} className='h-3 w-3' />
                  {groupName}
                </span>
              )}
              {isSystemProfile(data.id) && <span className='hoyi-pill'>系统</span>}
              {data.utility && <span className='hoyi-pill'>功能</span>}
            </span>
          )}
        </span>
        {visiblePending ? (
          <Spinner size={4} />
        ) : (
          <FontAwesomeIcon
            icon={faChevronRight}
            className='text-base-content/70 h-3.5 w-3.5 shrink-0'
          />
        )}
      </button>
      <button
        type='button'
        disabled={favoriteToggleDisabled || Boolean(pending)}
        onClick={() => {
          if (!favoriteToggleDisabled) onSetFavorite(data.id, !data.favorite);
        }}
        aria-pressed={Boolean(data.favorite)}
        aria-label={data.favorite ? `取消收藏 ${data.label}` : `收藏 ${data.label}`}
        title={data.favorite ? '取消收藏' : '收藏'}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
          data.favorite ? 'bg-warning/15' : ''
        } ${favoriteToggleDisabled ? 'cursor-not-allowed opacity-50' : 'hover:bg-warning/20'}`}
      >
        {visiblePending === 'favorite' ? (
          <Spinner size={4} />
        ) : (
          <FontAwesomeIcon
            icon={faStar}
            className={`h-5 w-5 ${data.favorite ? 'text-warning' : 'text-base-content/70'}`}
          />
        )}
      </button>
    </div>
  );
}

function TargetCurve({ profile }) {
  const { points, totalSeconds } = profileCurvePoints(profile, 9);
  const W = 640;
  const H = 240;
  const PAD = { left: 36, right: 16, top: 28, bottom: 30 };
  const hasCurve = points.length > 1 && totalSeconds > 0;
  if (!hasCurve) {
    return (
      <div className='v2-preview-grid text-base-content/70 relative flex h-full min-h-40 flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl text-center'>
        <svg
          viewBox='0 0 640 240'
          className='absolute inset-0 h-full w-full opacity-25'
          preserveAspectRatio='none'
          aria-hidden='true'
        >
          <path
            d='M36,202 L150,194 L240,86 L360,58 L624,70'
            fill='none'
            stroke='var(--data-pressure)'
            strokeWidth='2.5'
            strokeDasharray='7 6'
            strokeLinejoin='round'
          />
        </svg>
        <span className='relative text-sm font-medium'>此方案暂无阶段曲线</span>
        <span className='relative text-xs'>在编辑页添加阶段后，目标曲线会显示在这里</span>
      </div>
    );
  }
  const maxValue = Math.max(12, ...points.map(p => p.value));
  const x = t => PAD.left + (t / Math.max(totalSeconds, 1)) * (W - PAD.left - PAD.right);
  const y = v => H - PAD.bottom - (v / maxValue) * (H - PAD.top - PAD.bottom);
  const path = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.time).toFixed(1)},${y(p.value).toFixed(1)}`)
    .join(' ');
  const bands = [];
  for (const p of points) {
    const last = bands[bands.length - 1];
    if (last && last.phase === p.phase) last.end = p.time;
    else bands.push({ phase: p.phase, start: p.time, end: p.time });
  }
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className='h-full w-full'
      preserveAspectRatio='none'
      role='img'
      aria-label={`${profile.label} 目标曲线`}
    >
      {[0, 3, 6, 9, 12].map(v => (
        <g key={v}>
          <line
            x1={PAD.left}
            x2={W - PAD.right}
            y1={y(v)}
            y2={y(v)}
            stroke='rgba(128,128,128,0.18)'
            strokeWidth='1'
          />
          <text
            x={PAD.left - 6}
            y={y(v) + 4}
            textAnchor='end'
            fontSize='11'
            fill='currentColor'
            opacity='0.7'
          >
            {v}
          </text>
        </g>
      ))}
      {bands.map((band, i) => (
        <g key={i}>
          {i > 0 && (
            <line
              x1={x(band.start)}
              x2={x(band.start)}
              y1={PAD.top - 8}
              y2={H - PAD.bottom}
              stroke='rgba(128,128,128,0.35)'
              strokeDasharray='3 4'
            />
          )}
          <text
            x={x(band.start) + 6}
            y={PAD.top - 12}
            fontSize='12'
            fontWeight='600'
            fill={band.phase === 'preinfusion' ? 'var(--data-flow)' : 'var(--data-pressure)'}
          >
            {band.phase === 'preinfusion' ? '预浸' : '主萃'}
          </text>
        </g>
      ))}
      <path
        d={path}
        fill='none'
        stroke='var(--data-pressure)'
        strokeWidth='2.5'
        strokeDasharray='7 5'
        strokeLinejoin='round'
      />
      <text x={PAD.left} y={H - 8} fontSize='11' fill='currentColor' opacity='0.7'>
        0s
      </text>
      <text
        x={W - PAD.right}
        y={H - 8}
        textAnchor='end'
        fontSize='11'
        fill='currentColor'
        opacity='0.7'
      >
        {Math.round(totalSeconds)}s
      </text>
      <text x={PAD.left} y={14} fontSize='11' fill='currentColor' opacity='0.7'>
        bar
      </text>
    </svg>
  );
}

// Simple one-line stage row: index, name, duration, pump target,
// temperature. Preinfusion gets a small capsule marker.
function PhaseRow({ phase, index, profileTemp }) {
  const temp = phase.temperature > 0 ? phase.temperature : profileTemp;
  return (
    <div className='border-base-content/10 flex items-center gap-3 border-b py-1.5 last:border-b-0'>
      <span className='num-solid text-base-content/70 w-6 shrink-0 text-center text-sm'>
        {index + 1}
      </span>
      <span className='flex min-w-0 flex-1 items-center gap-2'>
        <span className='truncate font-medium' title={phase.name || undefined}>
          {stageDisplayName(phase)}
        </span>
        {phase.phase === 'preinfusion' && <span className='hoyi-pill shrink-0'>预浸</span>}
      </span>
      <span className='text-base-content/70 shrink-0 text-sm'>{pumpLabel(phase)}</span>
      {temp != null && <span className='num-solid shrink-0 text-sm'>{temp}°C</span>}
      <span className='shrink-0 text-right'>
        <span className='num-solid text-lg'>{phase.duration ?? 0}</span>
        <span className='num-unit text-sm'> s</span>
      </span>
    </div>
  );
}

// Local-only group management: create / rename / delete groups.
// Assignments survive rename; deleting a group returns its profiles
// to 未分组. Nothing here is sent to the machine.
function GroupManagerModal({ groups, counts, onClose, onCreate, onRename, onDelete }) {
  const [draft, setDraft] = useState('');
  const [renames, setRenames] = useState({});
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  return (
    <div
      className='fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center'
      role='dialog'
      aria-modal='true'
      aria-label='分组管理'
      onClick={onClose}
    >
      <div
        className='card bg-base-100 max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-3xl p-5'
        onClick={e => e.stopPropagation()}
      >
        <div className='flex items-center justify-between gap-2'>
          <h3 className='text-lg font-semibold tracking-tight'>分组管理</h3>
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10'
            onClick={onClose}
            aria-label='关闭分组管理'
          >
            <FontAwesomeIcon icon={faXmark} className='h-4 w-4' />
          </button>
        </div>
        <p className='text-base-content/70 mt-1 text-sm'>
          分组只保存在本浏览器，不与咖啡机同步；换设备需重新分组。
        </p>
        <form
          className='mt-4 flex gap-2'
          onSubmit={e => {
            e.preventDefault();
            if (onCreate(draft)) setDraft('');
          }}
        >
          <input
            type='text'
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder='新分组名，如 日常 / 深烘 / 实验'
            maxLength={24}
            className='border-base-content/10 min-h-11 min-w-0 flex-1 rounded-full border bg-transparent px-4 text-base outline-none'
            aria-label='新分组名'
          />
          <button type='submit' className='hoyi-pill-control v2-primary-btn min-h-11 px-5'>
            <FontAwesomeIcon icon={faPlus} className='h-3.5 w-3.5' />
            新建
          </button>
        </form>
        {groups.length === 0 ? (
          <p className='text-base-content/70 mt-5 text-center text-sm'>
            还没有分组，先建一个，如「日常」「深烘」「浅烘」「实验」。
          </p>
        ) : (
          <ul className='mt-4 flex flex-col gap-2'>
            {groups.map(group => (
              <li key={group.id} className='flex items-center gap-2'>
                <input
                  type='text'
                  value={renames[group.id] ?? group.name}
                  maxLength={24}
                  onChange={e => setRenames(prev => ({ ...prev, [group.id]: e.target.value }))}
                  onBlur={() => {
                    const next = (renames[group.id] ?? group.name).trim();
                    if (next && next !== group.name) onRename(group.id, next);
                    setRenames(prev => {
                      const { [group.id]: _done, ...rest } = prev;
                      return rest;
                    });
                  }}
                  className='border-base-content/10 min-h-11 min-w-0 flex-1 rounded-full border bg-transparent px-4 text-base outline-none'
                  aria-label={`分组 ${group.name} 名称`}
                />
                <span className='hoyi-pill shrink-0'>
                  <span className='num-solid'>{counts[group.id] ?? 0}</span> 个
                </span>
                <button
                  type='button'
                  onClick={() => {
                    if (confirmDeleteId === group.id) {
                      setConfirmDeleteId(null);
                      onDelete(group.id);
                    } else {
                      setConfirmDeleteId(group.id);
                    }
                  }}
                  className={`hoyi-pill-control min-h-11 shrink-0 px-4 ${
                    confirmDeleteId === group.id
                      ? 'bg-error text-error-content font-semibold'
                      : 'text-base-content/70 hover:bg-base-content/10 bg-base-content/5'
                  }`}
                  aria-label={
                    confirmDeleteId === group.id
                      ? `确认删除分组 ${group.name}`
                      : `删除分组 ${group.name}`
                  }
                >
                  {confirmDeleteId === group.id ? '确认删除' : '删除'}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className='text-base-content/70 mt-4 text-xs'>
          改名后失焦保存；删除分组后，组内方案回到「未分组」，方案本身不受影响。
        </p>
      </div>
    </div>
  );
}

const LEVEL_STYLE = {
  ok: { label: '合理', className: 'bg-primary/15 text-base-content' },
  warn: { label: '需注意', className: 'bg-warning/20 text-base-content' },
  risk: { label: '风险', className: 'bg-error/15 text-error' },
  info: { label: '提示', className: 'bg-base-content/5' },
};

// Feasibility panel: local rule engine by default; optional cloud
// second opinion only when the user configured AI in Settings and
// taps the button (profile parameters then go to that provider).
function FeasibilityPanel({ profile, result, onClose }) {
  const [cloud, setCloud] = useState({ phase: 'idle', text: '' });
  const cloudTokenRef = useRef(0);
  // Fingerprint covers same-id parameter edits too: a review of the
  // old parameters must not stay attached to the edited profile.
  const profileFingerprint = JSON.stringify({
    id: profile.id,
    label: profile.label,
    temperature: profile.temperature,
    phases: profile.phases,
  });
  useEffect(() => {
    cloudTokenRef.current += 1;
    setCloud({ phase: 'idle', text: '' });
    return () => { cloudTokenRef.current += 1; };
  }, [profileFingerprint]);
  const aiSettings = loadAiSettings();
  const cloudReady = aiGateState(aiSettings, 'profile-review').ready;
  const runCloud = async () => {
    const token = ++cloudTokenRef.current;
    const fingerprint = profileFingerprint;
    setCloud({ phase: 'running', text: '' });
    try {
      const text = await aiReviewProfile(profile, result, aiSettings);
      if (cloudTokenRef.current !== token || profileFingerprint !== fingerprint) return;
      setCloud({ phase: 'done', text });
    } catch (error) {
      if (cloudTokenRef.current !== token) return;
      setCloud({ phase: 'error', text: error?.message ?? '云端复核失败。' });
    }
  };
  const metrics = result.metrics ?? {};
  const metricCells = [
    ['水温', metrics.temperature != null ? `${metrics.temperature} °C` : '—'],
    ['预浸', metrics.preSeconds ? `${metrics.preSeconds} s` : '无'],
    ['主萃峰值', metrics.peakPressure != null ? `${metrics.peakPressure} bar` : '机器决定'],
    ['总时长', metrics.totalSeconds ? `${metrics.totalSeconds} s` : '—'],
    ['目标液重', metrics.targetWeight != null ? `${metrics.targetWeight} g` : '无'],
    ['阶段数', metrics.stageCount != null ? `${metrics.stageCount}` : '—'],
  ];
  return (
    <div
      className='fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center'
      role='dialog'
      aria-modal='true'
      aria-label={`${profile.label} AI 验证结果`}
      onClick={onClose}
    >
      <div
        className='card bg-base-100 max-h-[88dvh] w-full max-w-2xl overflow-y-auto rounded-3xl p-5 lg:p-6'
        onClick={e => e.stopPropagation()}
      >
        <div className='flex flex-wrap items-center gap-2'>
          <h3 className='flex items-center gap-2 text-lg font-semibold tracking-tight'>
            <FontAwesomeIcon icon={faRobot} className='h-4 w-4' />
            AI 验证 · {profile.label}
          </h3>
          <span className='hoyi-pill'>本地规则验证</span>
          <span className='flex-grow' />
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10'
            onClick={onClose}
            aria-label='关闭 AI 验证'
          >
            <FontAwesomeIcon icon={faXmark} className='h-4 w-4' />
          </button>
        </div>
        <p className='text-base-content/70 mt-1 text-sm'>
          本结果由本地萃取规则引擎计算；液重比例按 18g 粉估算。
          {cloudReady
            ? '可点下方按钮请求云端模型复核（方案参数会发送给所选服务商）。'
            : `${aiFallbackLabel('云端复核不可用', aiSettings, 'profile-review')}，请到设置 → AI 检查。`}
        </p>

        <div className='mt-4 flex flex-wrap items-center gap-4'>
          <p className='flex items-baseline gap-1'>
            <span className='num-solid text-6xl leading-none'>{result.score ?? '—'}</span>
            <span className='text-base-content/70 text-sm'>/ 100</span>
          </p>
          <span
            className={`hoyi-pill px-4 py-2 text-base font-semibold ${LEVEL_STYLE[result.verdictLevel]?.className ?? ''}`}
          >
            {result.verdict}
          </span>
          <span className='text-base-content/70 text-sm'>
            {result.issues.filter(i => i.level === 'risk').length} 项风险 ·{' '}
            {result.issues.filter(i => i.level === 'warn').length} 项需注意 ·{' '}
            {result.issues.filter(i => i.level === 'ok').length} 项合理
          </span>
        </div>

        <div className='bg-base-content/5 mt-4 grid grid-cols-3 gap-2 rounded-3xl px-2 py-3 lg:grid-cols-6'>
          {metricCells.map(([label, value]) => (
            <div key={label} className='min-w-0 px-1 text-center'>
              <p className='text-base-content/70 truncate text-xs'>{label}</p>
              <p className='num-solid mt-0.5 truncate text-base'>{value}</p>
            </div>
          ))}
        </div>

        <ul className='mt-4 flex flex-col gap-2'>
          {result.issues.map((issue, i) => (
            <li key={i} className='border-base-content/10 rounded-3xl border p-3.5'>
              <p className='flex flex-wrap items-center gap-2'>
                <span className={`hoyi-pill ${LEVEL_STYLE[issue.level]?.className ?? ''}`}>
                  {LEVEL_STYLE[issue.level]?.label ?? issue.level}
                </span>
                <span className='font-semibold tracking-tight'>{issue.title}</span>
              </p>
              <p className='text-base-content/70 mt-1 text-sm'>{issue.detail}</p>
              <p className='mt-1 text-sm'>
                <span className='font-medium'>建议：</span>
                {issue.suggestion}
              </p>
            </li>
          ))}
        </ul>

        {cloudReady && (
          <div className='mt-4'>
            <button
              type='button'
              className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
              disabled={cloud.phase === 'running'}
              onClick={runCloud}
            >
              {cloud.phase === 'running' ? '云端复核中…' : '云端 AI 复核'}
            </button>
            {cloud.text && (
              <div
                role='status'
                className={`mt-2 rounded-3xl p-3.5 text-sm ${cloud.phase === 'error' ? 'text-error bg-error/10' : 'bg-base-content/5'}`}
              >
                <Markdown text={cloud.text} />
              </div>
            )}
          </div>
        )}

        <details className='mt-4'>
          <summary className='cursor-pointer text-sm font-medium'>验证规则依据</summary>
          <ul className='text-base-content/70 mt-2 list-disc space-y-1 pl-5 text-sm'>
            {FEASIBILITY_RULES.map(rule => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  );
}

function ProfileDetail({
  data,
  pending,
  favoriteDisabled,
  unfavoriteDisabled,
  isFirst,
  isLast,
  groups,
  groupId,
  onBack,
  onSelect,
  onSetFavorite,
  onDuplicate,
  onDelete,
  onMoveTop,
  onMoveBottom,
  onAssignGroup,
}) {
  const { armed: confirmDelete, armOrRun: confirmOrDelete } = useConfirmAction(4000);
  const [aiOpen, setAiOpen] = useState(
    () => typeof window !== 'undefined' && window.location.hash === '#ai-check',
  );
  const feasibility = useMemo(() => validateProfileLocally(data), [data]);
  const visiblePending = useDelayedValue(pending, PENDING_VISUAL_DELAY_MS);
  const busy = Boolean(pending);
  const phases = phasesOf(data);
  const isSystem = isSystemProfile(data.id);
  const favoriteToggleDisabled = data.favorite ? unfavoriteDisabled : favoriteDisabled;
  const deleteDisabled = data.selected;
  const targetWeight = profileTargetWeight(data);
  const preSec = preinfusionSeconds(data);
  const priority = profilePriorityLabel(data);
  const statsHref = buildStatisticsProfileHref({ source: 'gaggimate', profileName: data.label });

  const headerPills = [
    data.selected ? '当前方案' : null,
    isSystem ? '系统方案' : null,
    data.utility ? '功能方案' : null,
    preSec != null ? `预浸 ${Math.round(preSec)} s` : null,
    priority,
  ].filter(Boolean);

  const paramCells = [
    ['设定温度', data.temperature != null ? `${data.temperature} °C` : '—'],
    ['目标液重', targetWeight != null ? `${targetWeight} g` : '—'],
    ['阶段数', phases.length > 0 ? `${phases.length}` : '—'],
    ['方案类型', data.utility ? '功能' : typeLabel(data)],
  ];

  const secondaryBtn = 'hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4';

  return (
    <section
      aria-label={`${data.label} 详情`}
      className='flex min-w-0 flex-col gap-3 lg:h-full lg:min-h-0'
    >
      <div className='flex flex-wrap items-center gap-2'>
        <button
          type='button'
          className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 lg:!hidden'
          onClick={onBack}
        >
          <FontAwesomeIcon icon={faChevronLeft} className='h-3.5 w-3.5' />
          方案单
        </button>
        <span className='flex-grow' />
        <a href='/profiles/new' className='hoyi-pill-control v2-primary-btn min-h-11 px-5'>
          <FontAwesomeIcon icon={faPlus} className='h-3.5 w-3.5' />
          新增方案
        </a>
        <Tooltip content='移到最前'>
          <button
            type='button'
            disabled={isFirst || busy}
            onClick={() => onMoveTop(data.id)}
            aria-label={`把 ${data.label} 移到最前`}
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 disabled:opacity-50'
          >
            <FontAwesomeIcon icon={faAnglesUp} className='h-3.5 w-3.5' />
          </button>
        </Tooltip>
        <Tooltip content='移到最后'>
          <button
            type='button'
            disabled={isLast || busy}
            onClick={() => onMoveBottom(data.id)}
            aria-label={`把 ${data.label} 移到最后`}
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 disabled:opacity-50'
          >
            <FontAwesomeIcon icon={faAnglesDown} className='h-3.5 w-3.5' />
          </button>
        </Tooltip>
      </div>

      {/* White header card, sage only in the stage-count watermark;
          signature green stays on the current pill + main button. */}
      <div className='bg-base-100 relative overflow-hidden rounded-3xl px-5 py-4 lg:px-6'>
        <span
          aria-hidden='true'
          className='num-solid text-primary pointer-events-none absolute -right-1 -bottom-7 text-[7.5rem] leading-none opacity-25 select-none'
        >
          {phases.length}
        </span>
        <div className='relative flex items-start justify-between gap-3'>
          <span className='text-xs font-semibold tracking-widest opacity-70'>SEQ</span>
          <span className='text-xs font-semibold tracking-widest opacity-50'>STAGES</span>
        </div>
        <h2 className='relative mt-1 max-w-[85%] text-3xl font-semibold tracking-tight break-words'>
          {data.label}
        </h2>
        <p className='relative mt-1 text-sm opacity-80'>
          {[
            data.utility ? '功能方案' : `${typeLabel(data)}萃取`,
            phases.length > 0 ? `${phases.length} 阶段` : null,
            totalDuration(data) > 0 ? `${Math.round(totalDuration(data))}s` : null,
            targetWeight != null ? `${targetWeight} g` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {headerPills.length > 0 && (
          <div className='relative mt-2.5 flex flex-wrap gap-1.5'>
            {headerPills.map(pill => (
              <span
                key={pill}
                className={`hoyi-pill ${pill === '当前方案' ? 'hoyi-pill-signature' : 'bg-base-content/5'}`}
              >
                {pill}
              </span>
            ))}
          </div>
        )}
      </div>

      {data.description && (
        <p className='text-base-content/70 line-clamp-1 px-1 text-sm'>{data.description}</p>
      )}

      {/* Four-cell parameter strip. */}
      <div className='card bg-base-100 grid shrink-0 grid-cols-4 rounded-3xl px-2 py-3 lg:px-4'>
        {paramCells.map(([label, value]) => (
          <div key={label} className='min-w-0 px-2 text-center'>
            <p className='text-base-content/70 truncate text-xs'>{label}</p>
            <p className='num-solid mt-0.5 truncate text-lg lg:text-xl'>{value}</p>
          </div>
        ))}
      </div>

      {/* Target curve is the main view; stages are a simple list
          under it. The stage list scrolls inside its area when
          there are many stages, so desktop stays one screen. */}
      <div className='card bg-base-100 flex min-h-0 flex-1 flex-col gap-3 rounded-3xl p-4 lg:p-5'>
        <div className='flex shrink-0 flex-wrap items-center justify-between gap-2'>
          <h3 className='text-lg font-semibold tracking-tight'>目标曲线</h3>
          <span className='text-base-content/70 flex flex-wrap gap-1.5 text-xs'>
            <span className='hoyi-pill'>
              <span
                className='inline-block h-0 w-4 border-t-2 border-dashed'
                style={{ borderColor: 'var(--data-pressure)' }}
              />
              压力 bar
            </span>
            <span className='hoyi-pill'>
              <span
                className='inline-block h-0 w-4 border-t-2'
                style={{ borderColor: 'var(--data-flow)' }}
              />
              流量 ml/s
            </span>
          </span>
        </div>
        <div className='flex h-52 shrink-0 flex-col lg:h-auto lg:min-h-28 lg:flex-1'>
          {data.type === 'pro' && phases.length > 0 ? (
            <ExtendedProfileChart
              data={{ ...data, phases }}
              className='h-full w-full'
              showPhaseLabels={false}
              showLegend={false}
            />
          ) : (
            <TargetCurve profile={data} />
          )}
        </div>
        <div className='border-base-content/10 flex shrink-0 flex-col border-t pt-1 lg:min-h-0 lg:shrink'>
          <h4 className='pt-1 text-sm font-semibold tracking-tight'>
            阶段
            {phases.length > 0 && (
              <span className='text-base-content/70 num-solid ml-2 text-sm font-normal'>
                {phases.length}
              </span>
            )}
          </h4>
          {phases.length === 0 ? (
            <p className='text-base-content/70 py-2 text-sm'>暂无阶段，在编辑页添加。</p>
          ) : (
            <div className='lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1'>
              {phases.map((phase, i) => (
                <PhaseRow key={i} phase={phase} index={i} profileTemp={data.temperature} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Secondary actions: only favorite + AI stay visible; group
          move / stats / duplicate / delete live in the overflow menu.
          Group management itself lives only in the list column. */}
      <div className='flex flex-wrap items-center gap-2'>
        <button
          type='button'
          disabled={favoriteToggleDisabled || busy}
          onClick={() => {
            if (!favoriteToggleDisabled) onSetFavorite(data.id, !data.favorite);
          }}
          aria-pressed={Boolean(data.favorite)}
          aria-label={data.favorite ? `取消收藏 ${data.label}` : `收藏 ${data.label}`}
          className={`${secondaryBtn} ${data.favorite ? '!bg-warning/15 font-semibold' : ''} ${favoriteToggleDisabled ? 'cursor-not-allowed opacity-50' : ''}`}
        >
          {visiblePending === 'favorite' ? (
            <Spinner size={4} />
          ) : (
            <FontAwesomeIcon
              icon={faStar}
              className={`h-4 w-4 ${data.favorite ? 'text-warning' : 'text-base-content/70'}`}
            />
          )}
          {data.favorite ? '已收藏' : '收藏'}
        </button>
        <button
          type='button'
          onClick={() => setAiOpen(true)}
          className={`${secondaryBtn} font-semibold`}
          aria-label={`AI 验证 ${data.label} 可行性`}
        >
          <FontAwesomeIcon icon={faRobot} className='h-4 w-4' />
          AI 验证
          {feasibility.score != null && (
            <span className={`hoyi-pill ${LEVEL_STYLE[feasibility.verdictLevel]?.className ?? ''}`}>
              <span className='num-solid'>{feasibility.score}</span> · {feasibility.verdict}
            </span>
          )}
        </button>
        <span className='flex-grow' />
        <details className='group relative'>
          <summary
            aria-label={`${data.label} 更多操作`}
            className={`${secondaryBtn} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
          >
            <FontAwesomeIcon icon={faEllipsis} className='h-4 w-4' />
            更多
          </summary>
          <div className='bg-base-100 border-base-content/10 absolute right-0 bottom-full z-20 mb-2 flex w-56 flex-col gap-1 rounded-3xl border p-2 shadow-lg'>
            <label className='hover:bg-base-content/5 flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl px-3 text-sm'>
              <FontAwesomeIcon icon={faLayerGroup} className='h-3.5 w-3.5 shrink-0' />
              <span className='shrink-0'>移动到分组</span>
              <select
                value={groupId ?? ''}
                onChange={e => onAssignGroup(data.id, e.target.value || null)}
                className='min-w-0 flex-1 cursor-pointer bg-transparent text-right outline-none'
                aria-label={`把 ${data.label} 移动到分组`}
              >
                <option value=''>未分组</option>
                {groups.map(group => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
            </label>
            <a
              href={statsHref}
              className='hover:bg-base-content/5 flex min-h-11 items-center gap-2 rounded-2xl px-3 text-sm'
              aria-label={`查看 ${data.label} 的统计`}
            >
              <FontAwesomeIcon icon={faChartSimple} className='h-3.5 w-3.5' />
              统计
            </a>
            <button
              type='button'
              disabled={busy}
              onClick={() => onDuplicate(data.id)}
              className='hover:bg-base-content/5 flex min-h-11 items-center gap-2 rounded-2xl px-3 text-left text-sm'
              aria-label={`复制 ${data.label}`}
            >
              {visiblePending === 'duplicate' ? (
                <Spinner size={4} />
              ) : (
                <FontAwesomeIcon icon={faCopy} className='h-3.5 w-3.5' />
              )}
              复制
            </button>
            {!isSystem ? (
              <button
                type='button'
                disabled={deleteDisabled || busy}
                onClick={() => confirmOrDelete(() => onDelete(data.id))}
                title={
                  deleteDisabled ? '当前方案不能删除' : confirmDelete ? '再点一次确认删除' : '删除'
                }
                aria-label={confirmDelete ? `确认删除 ${data.label}` : `删除 ${data.label}`}
                className={`flex min-h-11 items-center gap-2 rounded-2xl px-3 text-left text-sm ${
                  confirmDelete
                    ? 'bg-error text-error-content font-semibold'
                    : 'text-error hover:bg-base-content/5'
                } ${deleteDisabled ? 'cursor-not-allowed opacity-50' : ''}`}
              >
                {visiblePending === 'delete' ? (
                  <Spinner size={4} />
                ) : (
                  <FontAwesomeIcon icon={faTrashCan} className='h-3.5 w-3.5' />
                )}
                {confirmDelete ? '确认删除' : '删除'}
              </button>
            ) : (
              <span className='text-base-content/70 px-3 py-2 text-xs'>
                系统方案可以编辑，但不能删除。
              </span>
            )}
          </div>
        </details>
      </div>

      {/* HOYI dual bottom buttons: edit + use this curve. */}
      <div className='mt-auto flex gap-2 pt-1'>
        <a
          href={`/profiles/${data.id}`}
          className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-14 flex-1 px-5 text-base'
          aria-label={`编辑 ${data.label}`}
        >
          <FontAwesomeIcon icon={faPen} className='h-3.5 w-3.5' />
          编辑方案
          <FontAwesomeIcon icon={faChevronRight} className='h-3.5 w-3.5' />
        </a>
        <button
          type='button'
          disabled={data.selected || busy}
          onClick={() => onSelect(data.id, data.selected)}
          className={`hoyi-pill-control min-h-14 flex-1 px-6 text-base ${
            data.selected
              ? 'bg-primary/15 text-primary ring-primary/40 cursor-default ring-1'
              : 'v2-primary-btn'
          }`}
        >
          {visiblePending === 'select' ? (
            <Spinner size={4} />
          ) : data.selected ? (
            <FontAwesomeIcon icon={faCheck} className='h-4 w-4' />
          ) : null}
          {data.selected ? '当前方案' : '使用此方案 →'}
        </button>
      </div>
      {aiOpen && (
        <FeasibilityPanel profile={data} result={feasibility} onClose={() => setAiOpen(false)} />
      )}
    </section>
  );
}

// Profile images only exist with an SD card; without one the export carries no "image" field.
async function withExportedImage(profile) {
  const copy = { ...profile };
  delete copy.image;
  if (machine.value.capabilities.sdCard) {
    const image = await exportProfileImage(profile.id).catch(() => null);
    if (image) copy.image = image;
  }
  return copy;
}

function EmptyState({ onImport, onAiCurve }) {
  return (
    <div className='card bg-base-100 flex flex-col items-center gap-4 rounded-3xl px-6 py-12 text-center'>
      <div className='border-base-content/20 flex h-20 w-24 items-center justify-center rounded-3xl border-2 border-dashed'>
        <svg viewBox='0 0 64 48' className='h-12 w-16 opacity-60' aria-hidden='true'>
          <path
            d='M4,40 L22,38 L36,16 L60,20'
            fill='none'
            stroke='var(--data-pressure)'
            strokeWidth='2.5'
            strokeDasharray='5 4'
            strokeLinejoin='round'
          />
        </svg>
      </div>
      <div>
        <p className='text-lg font-semibold tracking-tight'>还没有萃取方案</p>
        <p className='text-base-content/70 mt-1 text-sm'>
          连接咖啡机后，机器里的方案会显示在这里；也可以导入方案文件，或新建一个。
        </p>
      </div>
      <div className='flex flex-wrap justify-center gap-1.5' aria-hidden='true'>
        {['预浸', '主萃', '目标液重', '目标曲线'].map(label => (
          <span
            key={label}
            className='hoyi-pill text-base-content/70 border-base-content/20 border border-dashed bg-transparent'
          >
            {label}
          </span>
        ))}
      </div>
      <div className='flex flex-wrap justify-center gap-2'>
        <a
          href='/profiles/new'
          className='hoyi-pill-control v2-primary-btn min-h-12 px-6 text-base'
        >
          <FontAwesomeIcon icon={faPlus} className='h-4 w-4' />
          新增方案
        </a>
        {onAiCurve && (
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-12 px-6'
            onClick={onAiCurve}
          >
            <FontAwesomeIcon icon={faRobot} className='h-4 w-4' />
            AI 推荐方案
          </button>
        )}
        {onImport && (
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-12 px-5'
            onClick={onImport}
          >
            <FontAwesomeIcon icon={faFileImport} className='h-3.5 w-3.5' />
            导入方案
          </button>
        )}
      </div>
    </div>
  );
}

function LoadingSkeleton({ onAiCurve }) {
  return (
    <div
      className='grid grid-cols-1 gap-4 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(300px,1fr)_2fr] lg:gap-6'
      role='status'
      aria-live='polite'
      aria-label='正在加载方案'
    >
      <section className='flex min-w-0 flex-col gap-3'>
        <div className='flex items-baseline gap-3 px-1'>
          <h2 className='text-2xl font-semibold tracking-tight'>萃取方案</h2>
          <p className='text-base-content/70 text-sm'>正在连接咖啡机…</p>
          <span className='flex-grow' />
          {onAiCurve && (
            <button
              type='button'
              className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
              onClick={onAiCurve}
            >
              <FontAwesomeIcon icon={faRobot} className='h-3.5 w-3.5' />
              AI 推荐方案
            </button>
          )}
        </div>
        {[0, 1, 2].map(i => (
          <div
            key={i}
            className='border-base-content/20 flex items-center gap-3 rounded-3xl border-2 border-dashed p-3'
          >
            <span
              className='flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl'
              style={{ backgroundColor: BLOCK_COLORS[i % BLOCK_COLORS.length] }}
            >
              <svg viewBox='0 0 64 48' className='h-12 w-14 opacity-50'>
                <path
                  d='M4,40 L22,38 L36,16 L60,20'
                  fill='none'
                  stroke='var(--data-pressure)'
                  strokeWidth='2.5'
                  strokeDasharray='5 4'
                  strokeLinejoin='round'
                />
              </svg>
            </span>
            <span className='min-w-0 flex-1'>
              <span className='bg-base-content/10 block h-4 w-2/3 rounded-full' />
              <span className='bg-base-content/10 mt-2 block h-3 w-1/2 rounded-full' />
              <span className='hoyi-pill text-base-content/70 border-base-content/20 mt-2 border border-dashed bg-transparent'>
                连接后显示方案
              </span>
            </span>
          </div>
        ))}
      </section>
      <section className='hidden min-w-0 flex-col gap-4 lg:flex' aria-hidden='true'>
        <div className='v2-preview-grid relative flex min-h-64 flex-1 items-center justify-center overflow-hidden rounded-3xl'>
          <svg
            viewBox='0 0 640 300'
            className='absolute inset-0 h-full w-full opacity-25'
            preserveAspectRatio='none'
          >
            <path
              d='M36,252 L150,244 L240,110 L360,74 L624,88'
              fill='none'
              stroke='var(--data-pressure)'
              strokeWidth='2.5'
              strokeDasharray='7 6'
              strokeLinejoin='round'
            />
          </svg>
          <p className='text-base-content/70 relative text-sm font-medium'>
            正在连接咖啡机，方案目标曲线将显示在这里
          </p>
        </div>
      </section>
    </div>
  );
}


// Local drafts: editing/generating curves never waits for the
// machine. Drafts live in localStorage; sync sends one to the
// machine as a new profile and removes the draft on success.
function DraftsSection({
  drafts,
  connected,
  syncingId,
  message,
  currentDraftId,
  onSetCurrent,
  onSync,
  onDelete,
  onExport,
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  return (
    <section id='profile-drafts' aria-label='本地草稿' className='flex min-w-0 scroll-mt-4 flex-col gap-2'>
      <div className='flex flex-wrap items-baseline gap-2 px-1'>
        <h3 className='text-lg font-semibold tracking-tight'>本地草稿</h3>
        <span className='text-base-content/70 text-sm'>
          <span className='num-solid'>{drafts.length}</span> 条 · 存本浏览器，未同步到咖啡机
        </span>
      </div>
      {message && (
        <p
          className={`${message.type === 'success' ? 'text-base-content/80' : 'text-error'} px-1 text-sm`}
          role={message.type === 'success' ? 'status' : 'alert'}
        >
          {message.text}
        </p>
      )}
      {drafts.length === 0 ? (
        <div className='border-base-content/20 flex items-center gap-3 rounded-3xl border-2 border-dashed p-3'>
          <span
            className='flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl'
            style={{ backgroundColor: BLOCK_COLORS[1] }}
          >
            <svg viewBox='0 0 64 48' className='h-12 w-14 opacity-50' aria-hidden='true'>
              <path
                d='M4,40 L22,38 L36,16 L60,20'
                fill='none'
                stroke='var(--data-pressure)'
                strokeWidth='2.5'
                strokeDasharray='5 4'
                strokeLinejoin='round'
              />
            </svg>
          </span>
          <span className='min-w-0 flex-1'>
            <span className='block font-semibold tracking-tight'>还没有草稿</span>
            <span className='text-base-content/70 mt-0.5 block text-sm'>
              未连接咖啡机也能新建、编辑或用 AI 生成方案，先存这里，连机后再同步。
            </span>
            <span className='hoyi-pill text-base-content/70 border-base-content/20 mt-2 border border-dashed bg-transparent'>
              离线可用
            </span>
          </span>
        </div>
      ) : (
        drafts.map((draft, i) => (
          <article
            key={draft.draftId}
            className='card bg-base-100 flex flex-col gap-3 rounded-3xl p-3'
          >
            <div className='flex items-center gap-3'>
              <span
                className='flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl'
                style={{ backgroundColor: BLOCK_COLORS[i % BLOCK_COLORS.length] }}
              >
                <svg viewBox='0 0 64 48' className='h-12 w-14 opacity-60' aria-hidden='true'>
                  <path
                    d='M4,40 L22,38 L36,16 L60,20'
                    fill='none'
                    stroke='var(--data-pressure)'
                    strokeWidth='2.5'
                    strokeDasharray='5 4'
                    strokeLinejoin='round'
                  />
                </svg>
              </span>
              <span className='min-w-0 flex-1'>
                <span className='block truncate font-semibold tracking-tight'>{draft.profile.label}</span>
                <span className='mt-1.5 flex flex-wrap gap-1.5'>
                  <span className='hoyi-pill hoyi-pill-signature'>本地草稿</span>
                  {currentDraftId === draft.draftId && (
                    <span className='hoyi-pill bg-primary/15 text-primary ring-primary/40 ring-1'>
                      本地当前 · 未同步
                    </span>
                  )}
                  {draft.profile.temperature != null && (
                    <span className='hoyi-pill bg-base-content/5'>
                      <span className='num-solid'>{draft.profile.temperature}°C</span>
                    </span>
                  )}
                  <span className='hoyi-pill bg-base-content/5'>
                    <span className='num-solid'>{draft.profile.phases?.length ?? 0}</span> 阶段
                  </span>
                </span>
              </span>
            </div>
            <div className='flex flex-wrap gap-2'>
              <button
                type='button'
                disabled={currentDraftId === draft.draftId}
                aria-pressed={currentDraftId === draft.draftId}
                title={
                  currentDraftId === draft.draftId
                    ? '已是本地当前方案，首页仪表盘显示中；同步到机器后才能萃取'
                    : '设为本地当前方案，首页仪表盘显示；未同步到机器前不能萃取'
                }
                className={`hoyi-pill-control min-h-11 px-4 ${
                  currentDraftId === draft.draftId
                    ? 'bg-primary/15 text-primary ring-primary/40 cursor-default ring-1'
                    : 'v2-primary-btn'
                }`}
                onClick={() => onSetCurrent(draft)}
              >
                {currentDraftId === draft.draftId ? '✓ 本地当前方案' : '设为当前'}
              </button>
              <a
                href={`/profiles/${draft.draftId}`}
                className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
              >
                编辑
              </a>
              <button
                type='button'
                className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
                onClick={() => onExport(draft)}
              >
                <FontAwesomeIcon icon={faFileExport} className='h-3.5 w-3.5' />
                导出 JSON
              </button>
              <button
                type='button'
                className={`hoyi-pill-control min-h-11 px-4 ${connected ? 'v2-primary-btn' : 'bg-base-content/5 text-base-content/50 cursor-not-allowed'}`}
                disabled={!connected || syncingId === draft.draftId}
                title={connected ? '保存为机器上的新方案' : '未连接咖啡机，连接后可同步'}
                onClick={() => onSync(draft)}
              >
                {syncingId === draft.draftId
                  ? '同步中…'
                  : connected
                    ? '同步到机器'
                    : '未连接，连接后同步'}
              </button>
              <button
                type='button'
                className={`hoyi-pill-control min-h-11 px-4 ${confirmDeleteId === draft.draftId ? 'bg-error/10 text-error' : 'bg-base-content/5 hover:bg-base-content/10'}`}
                onClick={() =>
                  confirmDeleteId === draft.draftId
                    ? (setConfirmDeleteId(null), onDelete(draft.draftId))
                    : setConfirmDeleteId(draft.draftId)
                }
              >
                {confirmDeleteId === draft.draftId ? '再点一次确认删除' : '删除草稿'}
              </button>
            </div>
          </article>
        ))
      )}
    </section>
  );
}

export function ProfileList() {
  const apiService = useContext(ApiServiceContext);
  const {
    profiles,
    loading,
    invalidate: invalidateProfiles,
    setLoading,
    setProfiles,
  } = useProfileList();
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState('extraction');
  const [favOnly, setFavOnly] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [detailId, setDetailId] = useState(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  // Groups are local-only (see groupsStore.js): id -> group id map in
  // this browser's localStorage, never sent to the machine.
  const [groupState, setGroupState] = useState(loadGroupsState);
  const [groupFilter, setGroupFilter] = useState('all'); // 'all' | 'ungrouped' | group id
  const [manageGroupsOpen, setManageGroupsOpen] = useState(false);
  const [aiCurveOpen, setAiCurveOpen] = useState(false);
  const [drafts, setDrafts] = useState(loadDrafts);
  const [draftMessage, setDraftMessage] = useState(null); // {type:'success'|'error', text}
  const [listMessage, setListMessage] = useState(null); // copy/list action error (string)
  const [syncingDraftId, setSyncingDraftId] = useState(null);
  const [currentDraftId, setCurrentDraftId] = useState(loadLocalCurrentDraftId);
  const connected = machineConnected.value;
  const [groupSaveError, setGroupSaveError] = useState(false);
  const groupStateRef = useRef(groupState);
  groupStateRef.current = groupState;
  const updateGroupState = useCallback(updater => {
    // Side effects (persist + error flag) stay out of the state
    // updater, which may run twice or be discarded.
    const next = sanitizeGroupsState(updater(groupStateRef.current));
    groupStateRef.current = next;
    setGroupState(next);
    setGroupSaveError(!saveGroupsState(next));
  }, []);
  const groupNameOf = useCallback(
    profileId => {
      const groupId = groupState.assignments[profileId];
      return groupState.groups.find(g => g.id === groupId)?.name ?? null;
    },
    [groupState],
  );
  const createGroup = useCallback(
    rawName => {
      const name = rawName.trim().slice(0, 24);
      if (!name || groupState.groups.some(g => g.name === name)) return false;
      updateGroupState(prev => ({
        ...prev,
        groups: [...prev.groups, { id: newGroupId(), name }],
      }));
      return true;
    },
    [groupState.groups, updateGroupState],
  );
  const renameGroup = useCallback(
    (id, rawName) => {
      const name = rawName.trim().slice(0, 24);
      if (!name) return;
      updateGroupState(prev => ({
        ...prev,
        groups: prev.groups.map(g => (g.id === id ? { ...g, name } : g)),
      }));
    },
    [updateGroupState],
  );
  const deleteGroup = useCallback(
    id => {
      updateGroupState(prev => ({
        groups: prev.groups.filter(g => g.id !== id),
        assignments: Object.fromEntries(
          Object.entries(prev.assignments).filter(([, groupId]) => groupId !== id),
        ),
      }));
      setGroupFilter(prev => (prev === id ? 'all' : prev));
    },
    [updateGroupState],
  );
  const assignGroup = useCallback(
    (profileId, groupId) => {
      updateGroupState(prev => {
        const assignments = { ...prev.assignments };
        if (groupId) assignments[profileId] = groupId;
        else delete assignments[profileId];
        return { ...prev, assignments };
      });
    },
    [updateGroupState],
  );
  const groupCounts = useMemo(() => {
    const counts = {};
    for (const profile of profiles) {
      const groupId = groupState.assignments[profile.id];
      if (groupId) counts[groupId] = (counts[groupId] ?? 0) + 1;
    }
    return counts;
  }, [profiles, groupState]);
  const containerRef = useRef(null);
  const importRef = useRef(null);
  const favoriteCount = profiles.map(p => (p.favorite ? 1 : 0)).reduce((a, b) => a + b, 0);
  const unfavoriteDisabled = favoriteCount <= 1;
  const favoriteDisabled = favoriteCount >= 10;
  const hasUtilityProfiles = useMemo(() => profiles.some(p => p.utility), [profiles]);

  useEffect(() => {
    if (!hasUtilityProfiles) {
      setActiveTab('extraction');
    }
  }, [hasUtilityProfiles]);

  // Debounced persistence of profile order (300ms)
  const orderDebounceRef = useRef(null);
  const pendingOrderRef = useRef(null);
  const persistProfileOrder = useCallback(
    orderedProfiles => {
      pendingOrderRef.current = orderedProfiles.map(p => p.id);
      if (orderDebounceRef.current) {
        clearTimeout(orderDebounceRef.current);
      }
      orderDebounceRef.current = setTimeout(async () => {
        const orderedIds = pendingOrderRef.current;
        if (!orderedIds) return;
        try {
          await apiService.request({ tp: 'req:profiles:reorder', order: orderedIds });
        } catch {
          // optional: log or surface error
        }
      }, 300);
    },
    [apiService],
  );

  // Cleanup: flush pending order on unmount
  useEffect(() => {
    return () => {
      if (orderDebounceRef.current) {
        clearTimeout(orderDebounceRef.current);
        if (pendingOrderRef.current) {
          // fire and forget; no await during unmount
          apiService
            .request({ tp: 'req:profiles:reorder', order: pendingOrderRef.current })
            .catch(() => {});
        }
      }
    };
  }, [apiService]);

  // Filtered profiles
  const profilesToShow = useMemo(() => {
    if (searchTerm.trim()) {
      const search = searchTerm.toLowerCase().trim();
      return profiles.filter(
        profile =>
          profile.label?.toLowerCase().includes(search) ||
          profile.description?.toLowerCase().includes(search),
      );
    }
    return profiles;
  }, [profiles, searchTerm]);

  const visibleProfiles = useMemo(
    () =>
      profilesToShow.filter(
        p =>
          (activeTab === 'utility' ? p.utility : !p.utility) &&
          (!favOnly || p.favorite) &&
          (groupFilter === 'all' ||
            (groupFilter === 'ungrouped'
              ? !groupState.assignments[p.id]
              : groupState.assignments[p.id] === groupFilter)),
      ),
    [profilesToShow, activeTab, favOnly, groupFilter, groupState],
  );

  // Segmented display: groups in creation order, 未分组 last. With no
  // groups at all the list stays flat (no headers) as before.
  const profileSections = useMemo(() => {
    if (groupState.groups.length === 0) {
      return [{ id: 'all', name: null, profiles: visibleProfiles }];
    }
    const sections = groupState.groups
      .map(group => ({
        id: group.id,
        name: group.name,
        profiles: visibleProfiles.filter(p => groupState.assignments[p.id] === group.id),
      }))
      .filter(section => section.profiles.length > 0);
    const ungrouped = visibleProfiles.filter(p => !groupState.assignments[p.id]);
    if (ungrouped.length > 0) {
      sections.push({ id: 'ungrouped', name: '未分组', profiles: ungrouped });
    }
    return sections;
  }, [visibleProfiles, groupState]);
  const groupedDisplay = groupState.groups.length > 0;

  const detailIndex = Math.max(
    0,
    visibleProfiles.findIndex(p => p.id === detailId),
  );
  const detail =
    visibleProfiles.find(p => p.id === detailId) ??
    visibleProfiles.find(p => p.selected) ??
    visibleProfiles[0];
  const detailVisibleIndex = detail
    ? visibleProfiles.findIndex(p => p.id === detail.id)
    : detailIndex;

  const clearDropHighlights = useCallback(() => {
    if (!containerRef.current) return;
    const highlighted = containerRef.current.querySelectorAll('.drop-highlight');
    highlighted.forEach(el => {
      el.classList.remove('drop-highlight');
    });
  }, []);

  const moveProfileTop = useCallback(
    id => {
      setProfiles(prev => {
        const idx = prev.findIndex(p => p.id === id);
        if (idx <= 0) return prev;

        const item = prev[idx];
        const reordered = [item, ...prev.slice(0, idx), ...prev.slice(idx + 1)];

        const normalized = [
          ...reordered.filter(p => !p.utility),
          ...reordered.filter(p => p.utility),
        ];

        persistProfileOrder(normalized);
        return normalized;
      });
    },
    [persistProfileOrder, setProfiles],
  );

  const moveProfileBottom = useCallback(
    id => {
      setProfiles(prev => {
        const idx = prev.findIndex(p => p.id === id);
        if (idx === -1 || idx === prev.length - 1) {
          return prev;
        }

        const item = prev[idx];
        const reordered = [...prev.slice(0, idx), ...prev.slice(idx + 1), item];

        const normalized = [
          ...reordered.filter(p => !p.utility),
          ...reordered.filter(p => p.utility),
        ];

        persistProfileOrder(normalized);
        return normalized;
      });
    },
    [persistProfileOrder, setProfiles],
  );

  const onDragStart = useCallback(() => {
    setIsDragging(true);
    if (!containerRef.current) return;
    clearDropHighlights();
  }, [clearDropHighlights]);

  const onDragChange = useCallback(
    evt => {
      const { newIndex, oldIndex } = evt;
      if (newIndex == null || oldIndex == null) return;
      const container = containerRef.current;
      if (!container) return;

      clearDropHighlights();

      const cards = container.querySelectorAll('.profile-card-container');
      const targetElement = cards && cards[newIndex];
      if (!targetElement) return;
      targetElement.classList.add('drop-highlight');
    },
    [clearDropHighlights],
  );

  const onDragEnd = useCallback(
    evt => {
      setIsDragging(false);
      clearDropHighlights();

      const { oldIndex, newIndex, oldIndicies } = evt;
      if (oldIndex === newIndex) return;

      setProfiles(prev => {
        const displayedProfiles = prev.filter(p =>
          activeTab === 'utility' ? p.utility : !p.utility,
        );

        const movedItems = (
          oldIndicies && oldIndicies.length > 0 ? oldIndicies : [{ index: oldIndex }]
        )
          .map(({ index }) => displayedProfiles[index])
          .filter(Boolean);

        if (movedItems.length === 0) return prev;

        const movedIds = new Set(movedItems.map(p => p.id));
        const remainingVisible = displayedProfiles.filter(p => !movedIds.has(p.id));

        const insertAt = Math.min(newIndex, remainingVisible.length);
        const reorderedVisible = [
          ...remainingVisible.slice(0, insertAt),
          ...movedItems,
          ...remainingVisible.slice(insertAt),
        ];

        const next =
          activeTab === 'utility'
            ? [...prev.filter(p => !p.utility), ...reorderedVisible]
            : [...reorderedVisible, ...prev.filter(p => p.utility)];

        persistProfileOrder(next);
        return next;
      });
    },
    [activeTab, clearDropHighlights, persistProfileOrder, setProfiles],
  );

  // Sorting via SortableJS
  useEffect(() => {
    if (loading || !containerRef.current) return;

    // Drag reorder maps DOM indices onto the flat profile order, so it
    // pauses whenever the list is filtered or segmented by group.
    const isFiltered = !!searchTerm.trim() || favOnly || groupFilter !== 'all' || groupedDisplay;

    const sortable = Sortable.create(containerRef.current, {
      multiDrag: true,
      selectedClass: 'profile-list-drag-selected-item',
      animation: 150,
      handle: '.drag-handle',
      disabled: isFiltered,
      onStart: onDragStart,
      onChange: onDragChange,
      onEnd: onDragEnd,
    });

    return () => {
      sortable.destroy();
    };
  }, [
    loading,
    searchTerm,
    favOnly,
    groupFilter,
    groupedDisplay,
    onDragStart,
    onDragChange,
    onDragEnd,
    visibleProfiles.length,
  ]);

  const [pendingById, setPendingById] = useState({});
  const withPending = useCallback(async (id, kind, task) => {
    setPendingById(prev => ({ ...prev, [id]: kind }));
    try {
      await task();
    } finally {
      setPendingById(prev => {
        const { [id]: _done, ...rest } = prev;
        return rest;
      });
    }
  }, []);

  const onDelete = useCallback(
    id =>
      withPending(id, 'delete', async () => {
        try {
          const response = await apiService.request({ tp: 'req:profiles:delete', id });
          if (response?.error) {
            await invalidateProfiles();
            return;
          }
          setProfiles(prev => prev.filter(p => p.id !== id));
        } catch {
          await invalidateProfiles();
        }
      }),
    [apiService, setProfiles, invalidateProfiles, withPending],
  );

  // onSelect will exit early if the requested id is the same as the pending id
  // or if there is no pending selection and the requested id is already selected
  const pendingSelectionRef = useRef(null);
  const onSelect = useCallback(
    async (id, alreadySelected) => {
      if (pendingSelectionRef.current === id) return;
      if (alreadySelected && pendingSelectionRef.current === null) return;
      pendingSelectionRef.current = id;
      return withPending(id, 'select', async () => {
        try {
          const selected = await requestMachineProfileSelect({
            id,
            request: (...args) => apiService.request(...args),
          });
          if (!selected.ok) {
            // Firmware reports refusals in response.error: resync instead of
            // leaving the list looking like the switch succeeded.
            await invalidateProfiles();
            setListMessage(`切换方案失败：${selected.error}`);
          }
        } finally {
          if (pendingSelectionRef.current === id) pendingSelectionRef.current = null;
        }
      });
    },
    [apiService, withPending, invalidateProfiles, setListMessage],
  );

  const setFavorite = useCallback(
    (id, favorite) => {
      const apply = value =>
        setProfiles(prev => prev.map(p => (p.id === id ? { ...p, favorite: value } : p)));
      apply(favorite);
      return withPending(id, 'favorite', async () => {
        try {
          const response = await apiService.request({
            tp: favorite ? 'req:profiles:favorite' : 'req:profiles:unfavorite',
            id,
          });
          if (response?.error) {
            await invalidateProfiles();
            return;
          }
          apply(favorite);
        } catch {
          // A thrown request has an unknown outcome (the machine may have applied it), so resync
          // from the machine instead of guessing a rollback.
          await invalidateProfiles();
        }
      });
    },
    [apiService, setProfiles, invalidateProfiles, withPending],
  );

  // Read through a ref so onDuplicate keeps its identity when the list changes
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;

  // The machine assigns the new id and may favorite the copy on its own, so the list is reloaded
  // quietly (no page spinner) once the copy is saved, while the source card shows a spinner.
  const onDuplicate = useCallback(
    id =>
      withPending(id, 'duplicate', async () => {
        setListMessage(null);
        const original = profilesRef.current.find(p => p.id === id);
        if (original) {
          // Legacy machine profiles may lack `type`; default it like imports
          // (pro when phases exist) so a copy doesn't hard-fail on that.
          const copy = { ...ensureProfileType({ ...original }) };
          delete copy.id;
          delete copy.selected;
          delete copy.favorite;
          copy.label = `${original.label} Copy`;
          // Same hard gate + request helper as every other machine write:
          // copy is a new profile (no id), and failures are surfaced instead
          // of being silently swallowed.
          const result = await requestMachineProfileSave({
            profile: copy,
            capabilities: machine.value.capabilities,
            connected: machine.value.connected,
            request: (...args) => apiService.request(...args),
            mode: 'new',
          });
          if (!result.ok) {
            setListMessage(
              `复制「${original.label}」失败：${result.error}${result.blocked ? '' : '，请重试。'}`,
            );
          }
        }
        await invalidateProfiles();
      }),
    [apiService, invalidateProfiles, withPending],
  );

  const onExport = useCallback(async () => {
    const exportedProfiles = [];
    for (const p of profiles) {
      const ep = await withExportedImage(p);
      delete ep.id;
      delete ep.selected;
      delete ep.favorite;
      exportedProfiles.push(ep);
    }

    downloadJson(exportedProfiles, 'profiles.json');
  }, [profiles]);

  const refreshDrafts = useCallback(() => setDrafts(loadDrafts()), []);
  const saveDraft = useCallback(profile => {
    const { drafts: next, ok } = upsertDraft(profile);
    setDrafts(next);
    setDraftMessage(
      ok
        ? { type: 'success', text: `已存本地草稿「${profile.label}」，共 ${next.length} 条。连机后可同步到机器。${storagePersistent() ? '' : '注意：浏览器存储受限/已满，草稿仅本次打开有效，刷新会丢，请导出 JSON 备份。'}` }
        : { type: 'error', text: '草稿保存到浏览器失败（存储已满或被禁用），请导出 JSON 备份。' },
    );
    if (ok) {
      requestAnimationFrame(() =>
        document.getElementById('profile-drafts')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      );
    }
    return ok;
  }, []);
  const deleteDraft = useCallback(draftId => {
    setDrafts(removeDraft(draftId).drafts);
    setCurrentDraftId(loadLocalCurrentDraftId());
  }, []);
  const setCurrentDraft = useCallback(draft => {
    if (setLocalCurrentDraft(draft.draftId)) {
      setCurrentDraftId(draft.draftId);
      setDraftMessage({
        type: 'success',
        text: `已设「${draft.profile.label}」为本地当前方案，留在本页；首页萃取方案区 A 位显示它。未同步到咖啡机前不能萃取，连机同步后自动设为机器当前。${storagePersistent() ? '' : '注意：浏览器存储受限，刷新后此选择会丢。'}`,
      });
    } else {
      setDraftMessage({ type: 'error', text: '设为当前失败：浏览器存储不可用（已满或被禁用）。' });
    }
  }, []);
  const exportDraft = useCallback(draft => {
    downloadJson([stripMachineFields(draft.profile)], `${draft.profile.label || 'profile'}.json`);
  }, []);
  const syncDraft = useCallback(
    async draft => {
      if (!machineConnected.value) {
        setDraftMessage({ type: 'error', text: '未连接咖啡机，草稿先留在本地，连接后再同步。' });
        return;
      }
      setSyncingDraftId(draft.draftId);
      setDraftMessage(null);
      try {
        // Capture BEFORE the helper: removing the draft also clears the
        // local-current pointer, so reading it afterwards lost the "local
        // current draft becomes machine current" semantics.
        const wasLocalCurrent = loadLocalCurrentDraftId() === draft.draftId;
        const machineKey = currentMachineKey();
        const connectionToken =
          typeof apiService.connectionToken === 'function' ? apiService.connectionToken() : null;
        // Machine + link generation captured at sync start; the helper and the
        // select step both re-check it so a machine switch or reconnect while a
        // request is in flight can never clean/select on the new target.
        const isSameTarget = () =>
          currentMachineKey() === machineKey &&
          (typeof apiService.connectionToken === 'function'
            ? apiService.connectionToken() === connectionToken
            : true);
        // Shared gate + request helper: validates with the live connection and
        // capabilities at send time, sends the stripped payload, and removes
        // the draft ONLY after a confirmed save (failure keeps it and never
        // says success). Taste feasibility stays advice and never blocks sync.
        const result = await syncDraftToMachineProfile({
          draft,
          connected: machineConnected.value,
          capabilities: machine.value.capabilities,
          request: (...args) => apiService.request(...args),
          removeDraft: draftId => removeDraft(draftId),
          markSynced: (draftId, profileId, key) =>
            setDraftSavedProfileId(draftId, profileId, key),
          machineKey,
          isSameTarget,
          // A saved marker is only trusted when this machine still has that
          // profile (list is read on the live connection; ids are per machine).
          verifySavedProfile: async profileId => {
            const response = await apiService.request({ tp: 'req:profiles:list', minimal: true });
            if (response?.error) throw new Error(response.error);
            return (
              Array.isArray(response?.profiles) &&
              response.profiles.some(p => p?.id === profileId)
            );
          },
        });
        const label = draft.profile?.label || '未命名';
        if (!result.ok) {
          setDraftMessage({
            type: 'error',
            text: result.needsReview
              ? `「${label}」${result.error}`
              : result.blocked
                ? `「${label}」不能同步到机器：${result.error}。草稿保留，编辑改好后再同步。`
                : `同步失败：${result.error}草稿保留，可重试。`,
          });
          return;
        }
        const response = result.response;
        setDrafts(loadDrafts());
        setCurrentDraftId(loadLocalCurrentDraftId());
        const marked = result.alreadySynced || result.markedSynced || Boolean(draft.savedProfileId);
        const cleanupNote = !result.cleanupFailed
          ? ''
          : marked
            ? ' 本地草稿清理失败，草稿仍在本地并已标记；再次同步只会重试清理，不会重复保存。'
            : ' 本地草稿清理失败，请手动删除该草稿；不要再点同步，以免在机器上重复保存。';
        // A locally-current draft becomes the machine's real current profile
        // right after its confirmed save.
        if (wasLocalCurrent && response?.profile?.id) {
          // Final guard right before select: re-check the machine/link captured
          // at sync start, otherwise do not send select to the new machine.
          if (!isSameTarget()) {
            setDraftMessage({
              type: 'error',
              text: `「${label}」已同步到机器，但同步期间切换了机器或连接已变化，未设为当前方案。请在原机器的方案详情确认当前方案。${cleanupNote}`,
            });
          } else {
            const selected = await requestMachineProfileSelect({
              id: response.profile.id,
              request: (...args) => apiService.request(...args),
            });
            if (selected.ok) {
              setDraftMessage({
                type: result.cleanupFailed ? 'error' : 'success',
                text: `「${label}」已同步并设为机器当前方案，首页仪表盘已切换。${cleanupNote}`,
              });
            } else {
              setDraftMessage({
                type: 'error',
                text: `「${label}」已同步到机器，但${selected.error}，请在方案详情点「使用此方案」。${cleanupNote}`,
              });
            }
          }
        } else if (wasLocalCurrent) {
          setDraftMessage({
            type: 'error',
            text: `「${label}」已同步到机器，但机器没返回方案编号，请在方案详情点「使用此方案」设为当前。${cleanupNote}`,
          });
        } else {
          setDraftMessage({
            type: result.cleanupFailed ? 'error' : 'success',
            text: result.cleanupFailed
              ? `「${label}」已同步到机器。${cleanupNote}`
              : `「${label}」已同步到机器。`,
          });
        }
        await invalidateProfiles();
      } catch (error) {
        setDraftMessage({ type: 'error', text: `同步失败：${error?.message ?? '机器未连接或拒绝。'}草稿保留，可重试。` });
      } finally {
        setSyncingDraftId(null);
      }
    },
    [apiService, invalidateProfiles],
  );

  const onUpload = function (evt) {
    if (evt.target.files.length) {
      const file = evt.target.files[0];
      const reader = new FileReader();
      reader.onerror = () => setDraftMessage({ type: 'error', text: '导入失败：文件读取失败，请重新选择文件。' });
      reader.onload = async e => {
        const result = e.target.result;
        if (typeof result !== 'string') return;
        // Every import path runs the same whole-profile validation
        // as the editor: out-of-range temperature/duration/pressure
        // or a shape like {"a":1} must never reach the machine or
        // become an empty draft.
        const parsed = parseProfile(result);
        if (parsed.length === 0) {
          setDraftMessage({ type: 'error', text: `导入失败：${profileImportIssues(result)}。` });
          return;
        }
        const valid = [];
        const rejected = [];
        parsed.forEach((profile, i) => {
          // Screening only. Offline import stores a draft, so only hard
          // structure/range checks apply (capability is re-checked at sync
          // time). Online import re-validates each item right before its own
          // request below (connection/capabilities can change mid-batch).
          const checked = machineConnected.value
            ? prepareNewMachineProfileWrite(profile, machine.value.capabilities)
            : validateProfile(profile);
          if (checked.ok) valid.push({ ...checked.profile, image: profile?.image });
          else rejected.push(`第 ${i + 1} 条「${profile?.label || '未命名'}」：${validationSummary(checked.errors)}`);
        });
        if (valid.length === 0) {
          setDraftMessage({ type: 'error', text: `导入失败，参数校验未通过：${rejected.join('；')}。` });
          return;
        }
        const rejectNote = rejected.length ? `另有 ${rejected.length} 条参数校验未通过已拒绝：${rejected.join('；')}。` : '';
        if (!machineConnected.value) {
          const imported = valid.filter(p => stripMachineFields(p));
          const failed = imported.filter(p => !upsertDraft(p).ok).length;
          refreshDrafts();
          setDraftMessage(
            failed
              ? { type: 'error', text: `导入 ${imported.length} 条，其中 ${failed} 条保存到浏览器失败（存储已满或被禁用）。${rejectNote}` }
              : { type: rejected.length ? 'error' : 'success', text: `已导入 ${imported.length} 条本地草稿。连机后可同步到机器。${rejectNote}` },
          );
          return;
        }
        setLoading(true);
        let saved = 0;
        const saveErrors = [];
        for (const { image, ...raw } of valid) {
          let labelForError = raw?.label || '未命名';
          try {
            // Re-validate with the LIVE connection and capabilities right
            // before this item's own request, and send the re-validated,
            // stripped payload (never rely on the batch pre-screen alone).
            const result = await requestMachineProfileSave({
              profile: raw,
              capabilities: machine.value.capabilities,
              connected: machine.value.connected,
              request: (...args) => apiService.request(...args),
              mode: 'new',
            });
            if (!result.ok) throw new Error(result.error);
            saved++;
            const id = result.response?.profile?.id;
            if (image && id && machine.value.capabilities.sdCard) {
              await importProfileImage(id, image).catch(() => {});
            }
          } catch (error) {
            saveErrors.push(`「${labelForError}」${error?.message ?? '保存失败'}`);
          }
        }
        await invalidateProfiles();
        setDraftMessage(
          saveErrors.length || rejected.length
            ? { type: 'error', text: `已导入 ${saved} 条到机器。${saveErrors.length ? `保存失败：${saveErrors.join('；')}。` : ''}${rejectNote}` }
            : { type: 'success', text: `已导入 ${saved} 条方案到机器。` },
        );
      };
      reader.readAsText(file);
    }
    evt.target.value = '';
  };

  const onClear = useCallback(async () => {
    setLoading(true);
    for (const p of profiles) {
      if (!p.selected && !isSystemProfile(p.id)) {
        await apiService.request({ tp: 'req:profiles:delete', id: p.id });
      }
    }
    await invalidateProfiles();
  }, [profiles, apiService, setLoading, invalidateProfiles]);

  const importInput = (
    <input
      ref={importRef}
      onChange={onUpload}
      className='hidden'
      id='profileImport'
      type='file'
      accept='.json,application/json,.tcl'
      aria-label='选择要导入的方案 JSON 文件'
    />
  );

  const aiModal = aiCurveOpen ? (
    <AiCurveModal
      connected={connected}
      onClose={() => setAiCurveOpen(false)}
      onSaveDraft={profile => {
        if (!saveDraft(profile)) throw new Error('草稿保存到浏览器失败（存储已满或被禁用）。');
      }}
      onSave={async profile => {
        // Same shared gate + request helper; new profile only (no id), and the
        // user has already explicitly clicked save (manual confirmation).
        const result = await requestMachineProfileSave({
          profile,
          capabilities: machine.value.capabilities,
          connected: machine.value.connected,
          request: (...args) => apiService.request(...args),
          mode: 'new',
        });
        if (!result.ok) throw new Error(result.error || '机器未连接或拒绝。');
        await invalidateProfiles();
      }}
    />
  ) : null;
  const draftsSection = (
    <DraftsSection
      drafts={drafts}
      connected={connected}
      syncingId={syncingDraftId}
      message={draftMessage}
      currentDraftId={currentDraftId}
      onSetCurrent={setCurrentDraft}
      onSync={syncDraft}
      onDelete={deleteDraft}
      onExport={exportDraft}
    />
  );

  if (loading && !connected) {
    // Offline: curve editing/generating does not wait for the
    // machine. Show local drafts and offline actions, not a skeleton.
    return (
      <div className='flex flex-col gap-3 lg:gap-6'>
        <div className='flex flex-wrap items-baseline gap-3 px-1'>
          <h2 className='text-2xl font-semibold tracking-tight'>萃取方案</h2>
          <p className='text-base-content/70 text-sm'>
            本地草稿 <span className='num-solid'>{drafts.length}</span>
          </p>
          <span className='hoyi-pill text-base-content/70 border-base-content/20 border border-dashed bg-transparent'>
            未连接咖啡机
          </span>
        </div>
        <div className='flex flex-wrap items-center gap-2 px-1'>
          <a href='/profiles/new' className='hoyi-pill-control v2-primary-btn min-h-11 px-5'>
            <FontAwesomeIcon icon={faPlus} className='h-3.5 w-3.5' />
            新增方案
          </a>
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
            onClick={() => setAiCurveOpen(true)}
          >
            <FontAwesomeIcon icon={faRobot} className='h-3.5 w-3.5' />
            AI 推荐方案
          </button>
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
            onClick={() => importRef.current?.click()}
          >
            <FontAwesomeIcon icon={faFileImport} className='h-3.5 w-3.5' />
            导入 JSON 存草稿
          </button>
          {importInput}
        </div>
        {draftsSection}
        {aiModal}
      </div>
    );
  }

  if (loading) {
    return (
      <>
        <LoadingSkeleton onAiCurve={() => setAiCurveOpen(true)} />
        {aiModal}
      </>
    );
  }

  if (profiles.length === 0) {
    return (
      <div className='flex flex-col gap-4 lg:gap-6'>
        <div className='flex flex-wrap items-baseline gap-3 px-1'>
          <h2 className='text-2xl font-semibold tracking-tight'>萃取方案</h2>
          <p className='text-base-content/70 text-sm'>方案 0 · 收藏 0</p>
        </div>
        <EmptyState onImport={() => importRef.current?.click()} onAiCurve={() => setAiCurveOpen(true)} />
        {drafts.length > 0 && draftsSection}
        {draftMessage && drafts.length === 0 && (
          <div role='alert' className={`rounded-2xl px-4 py-3 text-sm ${draftMessage.type === 'error' ? 'bg-error/10 text-error' : 'bg-success/10 text-success'}`}>
            {draftMessage.text}
          </div>
        )}
        {aiModal}
        {importInput}
      </div>
    );
  }

  return (
    <div className='flex flex-col gap-4 lg:h-full lg:min-h-0'>
      {drafts.length > 0 && draftsSection}
      {draftMessage && drafts.length === 0 && (
        <div role='alert' className={`rounded-2xl px-4 py-3 text-sm ${draftMessage.type === 'error' ? 'bg-error/10 text-error' : 'bg-success/10 text-success'}`}>
          {draftMessage.text}
        </div>
      )}

    <div className='grid grid-cols-1 items-start gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(300px,1fr)_2fr] lg:items-stretch lg:gap-6'>
      <section
        aria-label='方案单'
        className={`min-w-0 flex-col gap-3 lg:h-full lg:min-h-0 ${
          mobileDetail ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className='flex flex-wrap items-baseline gap-3 px-1'>
          <h2 className='text-2xl font-semibold tracking-tight'>萃取方案</h2>
          <p className='text-base-content/70 text-sm'>
            方案 <span className='num-solid'>{profiles.length}</span> · 收藏{' '}
            <span className='num-solid'>{favoriteCount}</span> · 分组{' '}
            <span className='num-solid'>{groupState.groups.length}</span>
          </p>
          <span className='flex-grow' />
          <a href='/profiles/new' className='hoyi-pill-control v2-primary-btn lg:!hidden'>
            <FontAwesomeIcon icon={faPlus} className='h-3.5 w-3.5' />
            新增
          </a>
        </div>

        <label className='bg-base-100 border-base-content/10 flex min-h-12 items-center gap-2.5 rounded-full border px-5'>
          <FontAwesomeIcon icon={faSearch} className='text-base-content/70 h-3.5 w-3.5' />
          <input
            type='text'
            placeholder='搜索方案…'
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className='min-w-0 flex-1 bg-transparent text-base outline-none'
            aria-label='搜索方案'
          />
        </label>

        {/* Filter capsules backed by real data only: all / favorites /
            utility (when utility profiles exist), then local groups.
            No fake filters. */}
        <div
          role='tablist'
          aria-label='方案筛选'
          className='fade-x-right flex [scrollbar-width:none] flex-nowrap gap-2 overflow-x-auto px-1 pr-10 pb-1 [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden'
        >
          {[
            ['all', '全部'],
            ['favorite', `收藏 ${favoriteCount}`],
            ...(hasUtilityProfiles ? [['utility', '功能']] : []),
          ].map(([key, label]) => {
            const active =
              key === 'utility'
                ? activeTab === 'utility'
                : activeTab === 'extraction' && (key === 'favorite') === favOnly;
            return (
              <button
                key={key}
                role='tab'
                aria-selected={active}
                className={`hoyi-pill-control shrink-0 ${
                  active
                    ? 'bg-base-content text-base-100 font-semibold'
                    : 'bg-base-content/5 hover:bg-base-content/10'
                }`}
                onClick={() => {
                  setActiveTab(key === 'utility' ? 'utility' : 'extraction');
                  setFavOnly(key === 'favorite');
                  setDetailId(null);
                  setMobileDetail(false);
                }}
              >
                {key === 'favorite' && (
                  <FontAwesomeIcon icon={faStar} className='text-warning h-3.5 w-3.5' />
                )}
                {label}
              </button>
            );
          })}
          <span className='border-base-content/10 mx-0.5 border-l' aria-hidden='true' />
          {[
            ['all', '全部分组'],
            ...groupState.groups.map(g => [g.id, `${g.name} ${groupCounts[g.id] ?? 0}`]),
            ...(groupState.groups.length > 0 ? [['ungrouped', '未分组']] : []),
          ].map(([key, label]) => (
            <button
              key={key}
              type='button'
              aria-pressed={groupFilter === key}
              className={`hoyi-pill-control shrink-0 ${
                groupFilter === key
                  ? 'bg-base-content text-base-100 font-semibold'
                  : 'bg-base-content/5 hover:bg-base-content/10'
              }`}
              onClick={() => {
                setGroupFilter(key);
                setDetailId(null);
                setMobileDetail(false);
              }}
            >
              <FontAwesomeIcon icon={faLayerGroup} className='h-3 w-3' />
              {label}
            </button>
          ))}
        </div>

        <div className='flex items-center gap-2 px-1'>
          <h3 className='text-lg font-semibold tracking-tight'>
            {activeTab === 'utility' ? '功能方案' : '在机方案'}
          </h3>
          <span className='flex-grow' />
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
            onClick={() => setAiCurveOpen(true)}
          >
            <FontAwesomeIcon icon={faRobot} className='h-3.5 w-3.5' />
            AI 推荐方案
          </button>
          <button
            type='button'
            onClick={() => setManageGroupsOpen(true)}
            aria-label='分组管理'
            title='分组管理'
            className='hover:bg-base-content/10 flex h-11 w-11 items-center justify-center rounded-full'
          >
            <FontAwesomeIcon icon={faLayerGroup} className='h-4 w-4' />
          </button>
        </div>

        {/* The list is the only scroll owner in this pane, and only
            when there are more profiles than fit one screen. */}
        <div
          className='flex flex-col gap-1 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1'
          role='list'
          aria-label='方案列表'
          ref={containerRef}
        >
          {visibleProfiles.length === 0 ? (
            <div className='border-base-content/20 rounded-3xl border-2 border-dashed px-4 py-8 text-center'>
              <p className='font-semibold tracking-tight'>没有匹配的方案</p>
              <p className='text-base-content/70 mt-1 text-sm'>换个关键词，或清空搜索与筛选。</p>
              <button
                type='button'
                className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 mt-3'
                onClick={() => {
                  setSearchTerm('');
                  setFavOnly(false);
                  setGroupFilter('all');
                }}
              >
                清空搜索
              </button>
            </div>
          ) : (
            profileSections.map(section => (
              <div key={section.id} className='flex flex-col gap-1'>
                {section.name && (
                  <h4 className='text-base-content/70 flex items-baseline gap-2 px-1 pt-1.5 text-sm font-semibold tracking-tight'>
                    <FontAwesomeIcon icon={faLayerGroup} className='h-3 w-3 self-center' />
                    {section.name}
                    <span className='num-solid text-xs font-normal'>{section.profiles.length}</span>
                  </h4>
                )}
                {section.profiles.map(data => (
                  <ProfileRow
                    key={data.id}
                    data={data}
                    selected={detail?.id === data.id}
                    pending={pendingById[data.id]}
                    favoriteDisabled={favoriteDisabled}
                    unfavoriteDisabled={unfavoriteDisabled}
                    disabledDrag={!!searchTerm.trim() || favOnly || groupedDisplay || isDragging}
                    groupName={groupNameOf(data.id)}
                    onOpen={id => {
                      setDetailId(id);
                      setMobileDetail(true);
                    }}
                    onSetFavorite={setFavorite}
                  />
                ))}
              </div>
            ))
          )}
        </div>

        <div className='flex flex-wrap items-center gap-2 px-1 pt-2'>
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10'
            onClick={onExport}
            aria-label='导出全部方案'
          >
            <FontAwesomeIcon icon={faFileExport} className='h-3.5 w-3.5' />
            导出全部
          </button>
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10'
            onClick={() => importRef.current?.click()}
            aria-label='导入方案'
          >
            <FontAwesomeIcon icon={faFileImport} className='h-3.5 w-3.5' />
            导入
          </button>
          {importInput}
          <span className='flex-grow' />
          <span className='border-base-content/10 border-l pl-2' aria-hidden='true' />
          <ConfirmButton
            onAction={onClear}
            icon={faTrashCan}
            tooltip='删除全部方案（保留当前与系统方案）'
            confirmTooltip='再点一次确认清空'
          />
        </div>
        <p
          className='text-base-content/70 truncate px-1 text-xs'
          title='拖拽把手排序，搜索/筛选/分组显示时排序暂停；收藏最多 10 个、至少保留 1 个；分组只存本浏览器，不与机器同步。'
        >
          拖拽排序 · 收藏 1–10 个 · 分组只存本浏览器
        </p>
      </section>

      <div
        className={`min-w-0 lg:h-full lg:min-h-0 ${mobileDetail && detail ? 'block' : 'hidden lg:block'}`}
      >
        {detail ? (
          <ProfileDetail
            key={detail.id}
            data={detail}
            pending={pendingById[detail.id]}
            favoriteDisabled={favoriteDisabled}
            unfavoriteDisabled={unfavoriteDisabled}
            isFirst={detailVisibleIndex === 0}
            isLast={detailVisibleIndex === visibleProfiles.length - 1}
            groups={groupState.groups}
            groupId={groupState.assignments[detail.id] ?? null}
            onBack={() => setMobileDetail(false)}
            onSelect={onSelect}
            onSetFavorite={setFavorite}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
            onMoveTop={moveProfileTop}
            onMoveBottom={moveProfileBottom}
            onAssignGroup={assignGroup}
          />
        ) : (
          <EmptyState />
        )}
      </div>
      {groupSaveError && (
        <p className='text-error px-1 text-sm' role='alert'>
          分组保存到浏览器失败（存储已满或被禁用），刷新后会丢失。
        </p>
      )}
      {listMessage && (
        <p className='text-error px-1 text-sm' role='alert'>
          {listMessage}
        </p>
      )}
      {aiModal}
      {manageGroupsOpen && (
        <GroupManagerModal
          groups={groupState.groups}
          counts={groupCounts}
          onClose={() => setManageGroupsOpen(false)}
          onCreate={createGroup}
          onRename={renameGroup}
          onDelete={deleteGroup}
        />
      )}
    </div>
    </div>
  );
}

// AI recommended curve: pick a bean (or manual roast/process),
// generate a spec, strict-validate + local feasibility score,
// preview, and only save on explicit confirm via the existing
// req:profiles:save path (no id = new profile, no auto-select).
function AiCurveModal({ onClose, onSave, onSaveDraft, connected }) {
  const beans = loadBeansState().beans;
  const [beanId, setBeanId] = useState(beans[0]?.id ?? 'manual');
  const [manual, setManual] = useState({ roastLevel: '中烘', process: '水洗' });
  const [state, setState] = useState({ phase: 'idle', source: '', spec: null, message: '' });
  const bean = beans.find(b => b.id === beanId) ?? null;
  // Switching bean/manual input (or unmounting) invalidates any
  // in-flight generation and clears the preview, so a curve made
  // for one bean can never be saved under another.
  const genTokenRef = useRef(0);
  useEffect(() => () => { genTokenRef.current += 1; }, []);
  const invalidate = () => {
    genTokenRef.current += 1;
    setState({ phase: 'idle', source: '', spec: null, message: '' });
  };

  const generate = async () => {
    const token = ++genTokenRef.current;
    const info = bean
      ? {
          name: bean.name, origin: bean.origin, process: bean.process,
          roastLevel: bean.roastLevel, flavors: bean.flavors,
          daysSinceRoast: beanFreshness(bean).days ?? undefined,
        }
      : { name: '手动', ...manual };
    const settings = loadAiSettings();
    if (!aiGateState(settings, 'profile-generate').ready) {
      setState({
        phase: 'done',
        source: aiFallbackLabel('本地规则模板', settings, 'profile-generate'),
        spec: localProfileSpec(info),
        message: '',
      });
      return;
    }
    setState({ phase: 'running', source: '', spec: null, message: '' });
    try {
      const raw = await aiGenerateProfileSpec(info, settings);
      if (genTokenRef.current !== token) return;
      const spec = validateProfileSpec(raw);
      setState({ phase: 'done', source: '云端 AI 推荐', spec, message: '' });
    } catch (error) {
      if (genTokenRef.current !== token) return;
      setState({
        phase: 'done',
        source: '本地规则模板（云端失败/被拦截）',
        spec: localProfileSpec(info),
        message: `云端生成失败，已改用本地模板：${error?.message ?? '未知错误'}`,
      });
    }
  };

  const profile = state.spec ? specToProfile(state.spec) : null;
  const feasibility = profile ? validateProfileLocally(profile) : null;

  // Hard safety gate (structure / numeric ranges / measured pressure cap;
  // machine capability is checked on save when connected). Taste feasibility
  // "risk" is shown as advice only and never blocks saving a hard-safe curve.
  const hardCheck = profile ? validateProfile(profile) : null;
  const hardBlocked = !!hardCheck && !hardCheck.ok;
  const feasibilityRisk = feasibility?.verdictLevel === 'risk';
  const saveDraftLocal = () => {
    if (!profile) return;
    if (hardBlocked) {
      setState(prev => ({
        ...prev,
        phase: 'done',
        message: `参数未通过硬性安全校验，已拦截：${validationSummary(hardCheck.errors)}`,
      }));
      return;
    }
    try {
      onSaveDraft(profile);
      onClose();
    } catch (error) {
      setState(prev => ({ ...prev, phase: 'done', message: error?.message ?? '草稿保存失败。' }));
    }
  };
  const exportJson = () => {
    if (!profile) return;
    downloadJson([stripMachineFields(profile)], `${profile.label || 'ai-profile'}.json`);
  };
  const save = async () => {
    if (hardBlocked || !connected) return;
    setState(prev => ({ ...prev, phase: 'saving', message: '' }));
    try {
      await onSave(profile);
      onClose();
    } catch (error) {
      setState(prev => ({
        ...prev,
        phase: 'done',
        message: `保存失败：${error?.message ?? '机器未连接或拒绝。'}预览保留，可重试。`,
      }));
    }
  };

  return (
    <div
      className='fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center'
      role='dialog'
      aria-modal='true'
      aria-label='AI 推荐方案'
      onClick={e => {
        // Only a direct backdrop tap closes, and never mid-generation:
        // a stray tap must not silently discard a running result.
        if (e.target === e.currentTarget && state.phase !== 'running' && state.phase !== 'saving') onClose();
      }}
    >
      <div
        className='card bg-base-100 max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-3xl p-5 lg:p-6'
        onClick={e => e.stopPropagation()}
      >
        <div className='flex flex-wrap items-center gap-2'>
          <h3 className='flex items-center gap-2 text-lg font-semibold tracking-tight'>
            <FontAwesomeIcon icon={faRobot} className='h-4 w-4' />
            AI 推荐方案
          </h3>
          <span className='flex-grow' />
          <button
            type='button'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10'
            onClick={onClose}
            disabled={state.phase === 'running' || state.phase === 'saving'}
            aria-label='关闭 AI 推荐方案'
          >
            <FontAwesomeIcon icon={faXmark} className='h-4 w-4' />
          </button>
        </div>
        <div className='mt-4 grid gap-3 sm:grid-cols-3'>
          <label className='flex flex-col gap-1.5 sm:col-span-3'>
            <span className='text-sm font-medium'>豆子</span>
            <select
              className='select select-bordered min-h-11 w-full'
              value={beanId}
              onChange={e => { invalidate(); setBeanId(e.currentTarget.value); }}
            >
              {beans.map(b => (
                <option key={b.id} value={b.id}>
                  {b.name}{b.roastLevel ? ` · ${b.roastLevel}` : ''}{b.process ? ` · ${b.process}` : ''}
                </option>
              ))}
              <option value='manual'>手动填烘焙度/处理法</option>
            </select>
          </label>
          {beanId === 'manual' && (
            <>
              <label className='flex flex-col gap-1.5'>
                <span className='text-sm font-medium'>烘焙度</span>
                <select
                  className='select select-bordered min-h-11 w-full'
                  value={manual.roastLevel}
                  onChange={e => { invalidate(); setManual(m => ({ ...m, roastLevel: e.currentTarget.value })); }}
                >
                  {['浅烘', '中浅烘', '中烘', '中深烘', '深烘'].map(v => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label className='flex flex-col gap-1.5'>
                <span className='text-sm font-medium'>处理法</span>
                <select
                  className='select select-bordered min-h-11 w-full'
                  value={manual.process}
                  onChange={e => { invalidate(); setManual(m => ({ ...m, process: e.currentTarget.value })); }}
                >
                  {['水洗', '日晒', '蜜处理', '厌氧', '湿刨', '其他'].map(v => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
            </>
          )}
          <button
            type='button'
            className='hoyi-pill-control v2-primary-btn min-h-11 self-end px-5'
            disabled={state.phase === 'running' || state.phase === 'saving'}
            onClick={generate}
          >
            {state.phase === 'running' ? '生成中…' : '生成推荐方案'}
          </button>
        </div>
        {state.message && (
          <p className='text-error mt-3 text-sm' role='alert'>{state.message}</p>
        )}
        {profile && (
          <div className='mt-4'>
            <div className='flex flex-wrap items-center gap-2'>
              <span className='hoyi-pill'>{state.source}</span>
              <span className='font-semibold tracking-tight'>{profile.label}</span>
              {feasibility?.score != null && (
                <span className='hoyi-pill'>
                  本地可行性 <span className='num-solid'>{feasibility.score}</span> · {feasibility.verdict}
                </span>
              )}
            </div>
            <div className='mt-2 h-52'>
              <TargetCurve profile={profile} />
            </div>
            <p className='text-base-content/80 mt-2 text-sm'>
              水温 <span className='num-solid'>{state.spec.temperature}°C</span> · 建议粉量{' '}
              <span className='num-solid'>{state.spec.doseGrams}g</span>（仅建议，方案无粉量字段、不随方案保存）· 目标液重{' '}
              <span className='num-solid'>{state.spec.targetWeight}g</span>
              {state.spec.rationale ? ` · ${state.spec.rationale}` : ''}
            </p>
            <ul className='mt-2 flex flex-col gap-1 text-sm'>
              {state.spec.phases.map((phase, i) => (
                <li key={i} className='border-base-content/10 flex flex-wrap gap-x-3 border-b py-1.5 last:border-b-0'>
                  <span className='font-medium'>{phase.name}</span>
                  <span className='text-base-content/70'>{phase.phase === 'preinfusion' ? '预浸' : '主萃'}</span>
                  <span className='num-solid'>{phase.duration}s</span>
                  <span className='num-solid'>{phase.pressure} bar</span>
                  {phase.flow > 0 && <span className='num-solid'>流量≤{phase.flow} ml/s</span>}
                </li>
              ))}
            </ul>
            {hardBlocked && (
              <p className='text-error mt-3 text-sm' role='alert'>
                参数未通过硬性安全校验，不能保存：{validationSummary(hardCheck.errors)}。
              </p>
            )}
            {feasibilityRisk && (
              <p className='text-warning mt-3 text-sm' role='note'>
                本地可行性提示（口味/萃取建议，不阻止保存）：
                {feasibility.issues.filter(i => i.level === 'risk').map(i => i.title).join('；')}
                。可按建议调整，也可保存后实测验证。
              </p>
            )}
            <div className='bg-base-100 sticky bottom-0 -mx-5 mt-4 flex flex-wrap gap-2 px-5 pt-3 pb-1 lg:-mx-6 lg:px-6'>
              <button
                type='button'
                className='hoyi-pill-control v2-primary-btn min-h-12 flex-1 px-6 whitespace-nowrap'
                disabled={state.phase === 'saving' || hardBlocked}
                onClick={saveDraftLocal}
              >
                存本地草稿
              </button>
              <button
                type='button'
                className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-12 px-5'
                disabled={state.phase === 'saving' || hardBlocked || !connected}
                title={connected ? '保存为机器上的新方案' : '未连接咖啡机，连接后可保存到机器'}
                onClick={save}
              >
                {state.phase === 'saving'
                  ? '保存中…'
                  : connected
                    ? '保存到机器'
                    : '未连接，连接后存机器'}
              </button>
              <button
                type='button'
                className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-12 px-5'
                onClick={exportJson}
              >
                导出 JSON
              </button>
              <button type='button' className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-12 px-5' onClick={onClose}>
                不保存
              </button>
            </div>
            <p className='text-base-content/70 mt-2 text-xs'>
              生成与预览不需要连接咖啡机。草稿存本浏览器，连机后在方案页同步到机器；保存为新方案，不覆盖现有方案，不自动选中、不下发萃取。危险参数（压力&gt;12 bar、水温&gt;100°C 等）在预览前已被拦截。
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
