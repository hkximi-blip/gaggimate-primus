import PropTypes from 'prop-types';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faMugHot } from '@fortawesome/free-solid-svg-icons/faMugHot';
import {
  preinfusionSeconds,
  profileCurvePoints,
  profileTargetWeight,
} from './profileUtils.js';

// Standby left card: the selected profile's target curve as a dashed
// line (pressure blue, the data color), phase bands labelled 预浸/主萃.
// Pure display over existing profile phases; no invented data — with no
// profile loaded it shows an honest empty state.
// TODO: labels move to i18n catalogs.

const W = 640;
const H = 300;
const PAD = { left: 36, right: 16, top: 28, bottom: 30 };

const LEGEND = [
  { label: '压力 bar', color: 'var(--data-pressure)', dash: false },
  { label: '目标线', color: 'var(--data-pressure)', dash: true },
  { label: '泵流 ml/s', color: 'var(--data-flow)', dash: false },
  { label: '液重 g', color: 'var(--data-weight)', dash: false },
  { label: '温度 °C', color: 'var(--data-temp)', dash: false },
];

export function ProfilePreviewCard({ ds, profile }) {
  const { points, totalSeconds } = profileCurvePoints(profile, ds.targetPressure ?? 0);
  const hasCurve = points.length > 1 && totalSeconds > 0;
  const maxValue = Math.max(12, ...points.map(p => p.value));
  const x = t => PAD.left + (t / Math.max(totalSeconds, 1)) * (W - PAD.left - PAD.right);
  const y = v => H - PAD.bottom - (v / maxValue) * (H - PAD.top - PAD.bottom);
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.time).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');

  // Phase bands: merge consecutive points sharing a phase kind.
  const bands = [];
  for (const p of points) {
    const last = bands[bands.length - 1];
    if (last && last.phase === p.phase) last.end = p.time;
    else bands.push({ phase: p.phase, start: p.time, end: p.time });
  }

  const preSec = preinfusionSeconds(profile);
  const targetWeight = profileTargetWeight(profile);
  const footer = profile
    ? [
        profile.label,
        profile.temperature != null ? `${profile.temperature}°C` : null,
        targetWeight != null ? `目标 ${targetWeight}g` : null,
        preSec != null ? `预浸 ${Math.round(preSec)}s` : null,
        points.some(pt => pt.mode === 'power') ? '功率模式按比例示意（非目标压力）' : '萃取开始后自动叠绘实时曲线',
      ]
        .filter(Boolean)
        .join(' · ')
    : '未选择方案';

  return (
    <div className='card bg-base-100 flex h-full min-h-0 min-w-0 flex-col gap-3 rounded-3xl p-5 lg:p-6'>
      <div className='flex shrink-0 items-baseline justify-between gap-2'>
        <span className='text-lg font-semibold tracking-tight'>方案目标曲线</span>
        <span className='text-base-content/70 text-xs whitespace-nowrap'>
          {hasCurve ? `待机预览 · ${Math.round(totalSeconds)}s` : '待机预览'}
        </span>
      </div>

      <div className='relative min-h-0 flex-1'>
        {hasCurve ? (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className='h-full w-full'
            preserveAspectRatio='none'
            role='img'
            aria-label={`${profile.label} 目标曲线预览`}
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
                <text x={PAD.left - 6} y={y(v) + 4} textAnchor='end' fontSize='11' fill='currentColor' opacity='0.55'>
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
            <text x={PAD.left} y={H - 8} fontSize='11' fill='currentColor' opacity='0.55'>
              0s
            </text>
            <text x={W - PAD.right} y={H - 8} textAnchor='end' fontSize='11' fill='currentColor' opacity='0.55'>
              {Math.round(totalSeconds)}s
            </text>
            <text x={PAD.left} y={14} fontSize='11' fill='currentColor' opacity='0.55'>
              bar
            </text>
          </svg>
        ) : (
          <div className='v2-preview-grid text-base-content/70 relative flex h-full min-h-40 flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl text-center'>
            {/* Ghost target curve: an instrument awaiting connection,
                not a blank grid. Purely indicative, no data implied. */}
            <svg
              viewBox='0 0 640 300'
              className='absolute inset-0 h-full w-full opacity-25'
              preserveAspectRatio='none'
              aria-hidden='true'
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
            <FontAwesomeIcon icon={faMugHot} className='relative text-2xl opacity-60' />
            <span className='relative text-sm font-medium'>
              {ds.systemReady ? '选择方案后显示目标曲线预览' : '正在连接咖啡机…'}
            </span>
            <span className='relative text-xs opacity-80'>
              {ds.systemReady ? '目标曲线将以虚线显示在这里' : '连接后显示方案目标曲线'}
            </span>
          </div>
        )}
      </div>

      <div className='text-base-content/70 shrink-0 truncate text-xs'>{footer}</div>
      <div className='flex shrink-0 flex-wrap gap-1.5'>
        {LEGEND.filter(item => item.label !== '液重 g' || targetWeight != null).map(item => (
          <span key={item.label} className='hoyi-pill'>
            <span
              className='inline-block h-0 w-4 shrink-0 border-t-2'
              style={{
                borderColor: item.color,
                borderTopStyle: item.dash ? 'dashed' : 'solid',
              }}
            />
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

ProfilePreviewCard.propTypes = {
  ds: PropTypes.object.isRequired,
  profile: PropTypes.object,
};
