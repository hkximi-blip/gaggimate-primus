import PropTypes from 'prop-types';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faMinus } from '@fortawesome/free-solid-svg-icons/faMinus';
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus';

// V2 dial: tick ring + solid center timer, four
// corner readings in solid tabular numerals at ~28px (Oliware tier),
// each in its fixed data color. Display only; reuses dashboard state.
// TODO: labels move to i18n catalogs.

const TICKS = 72;

function TickRing({ ratio }) {
  const lit = Math.round(Math.max(0, Math.min(1, ratio)) * TICKS);
  const ticks = [];
  for (let i = 0; i < TICKS; i++) {
    const angle = (i / TICKS) * Math.PI * 2 - Math.PI / 2;
    const major = i % 6 === 0;
    const r1 = major ? 88 : 92;
    const r2 = 100;
    ticks.push(
      <line
        key={i}
        x1={110 + r1 * Math.cos(angle)}
        y1={110 + r1 * Math.sin(angle)}
        x2={110 + r2 * Math.cos(angle)}
        y2={110 + r2 * Math.sin(angle)}
        strokeWidth={major ? 2.4 : 1.6}
        strokeLinecap='round'
        style={{
          // Signature anchor: the progress arc is the one sage-green
          // block on the standby screen (brand primary, both themes).
          stroke: i < lit ? 'var(--color-primary)' : 'rgba(128,128,128,0.28)',
        }}
      />,
    );
  }
  return (
    <svg viewBox='0 0 220 220' className='h-full w-full' aria-hidden='true'>
      {ticks}
    </svg>
  );
}

TickRing.propTypes = {
  ratio: PropTypes.number.isRequired,
};

function Corner({ label, value, unit, colorClass, className }) {
  return (
    <div className={`absolute flex flex-col ${className}`}>
      <span className='text-base-content/70 text-xs font-medium'>{label}</span>
      <span
        className={`num-solid text-[26px] leading-tight whitespace-nowrap tabular-nums ${colorClass}`}
      >
        {value}
        <span className='num-unit ml-0.5'>{unit}</span>
      </span>
    </div>
  );
}

Corner.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  unit: PropTypes.string.isRequired,
  colorClass: PropTypes.string.isRequired,
  className: PropTypes.string.isRequired,
};

function StepperCell({ label, value, unit, onDecrease, onIncrease, disabled, readOnly = false }) {
  return (
    <div className='bg-base-200/70 flex min-w-0 flex-col items-center gap-0.5 rounded-xl px-2 py-2'>
      <span className='text-base-content/70 text-xs font-medium whitespace-nowrap'>{label}</span>
      <span className='flex items-center gap-1'>
        {!readOnly && (
          <button
            type='button'
            className='btn btn-ghost h-11 w-9 rounded-lg p-0'
            onClick={onDecrease}
            disabled={disabled || !onDecrease}
            aria-label={`${label} -`}
          >
            <FontAwesomeIcon icon={faMinus} className='h-3.5 w-3.5' />
          </button>
        )}
        <span className='num-solid text-lg whitespace-nowrap tabular-nums'>
          {value}
          <span className='num-unit ml-0.5'>{unit}</span>
        </span>
        {!readOnly && (
          <button
            type='button'
            className='btn btn-ghost h-11 w-9 rounded-lg p-0'
            onClick={onIncrease}
            disabled={disabled || !onIncrease}
            aria-label={`${label} +`}
          >
            <FontAwesomeIcon icon={faPlus} className='h-3.5 w-3.5' />
          </button>
        )}
      </span>
    </div>
  );
}

StepperCell.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  unit: PropTypes.string.isRequired,
  onDecrease: PropTypes.func,
  onIncrease: PropTypes.func,
  disabled: PropTypes.bool,
  readOnly: PropTypes.bool,
};

export function DialCard({ ds, preinfusionSec = null, variant = 'standby' }) {
  const pressure = ds.currentPressure ?? 0;
  const flow = ds.currentFlow ?? 0;
  const temp = ds.currentTemperature ?? 0;
  const weightAvailable = !!ds.volumetricAvailable;
  const weight = ds.currentWeight ?? 0;
  const targetWeight = ds.brewTarget && ds.targetWeight != null ? ds.targetWeight : null;
  const weightAdjustDisabled =
    (ds.isBrewing && ds.isActive) || ds.mode === 0 || ds.mode >= 2 || !ds.targetWeight;
  const tempAdjustDisabled = (ds.isBrewing && ds.isActive) || ds.mode === 0;

  const p = ds.processInfo;
  const elapsedSec = (p?.e ?? 0) / 1000;
  const phaseRatio = p?.pt > 0 ? (p.pp ?? 0) / p.pt : null;
  const ratio = ds.isActive || ds.isFinished ? (phaseRatio ?? pressure / 16) : pressure / 16;
  const status = ds.isActive ? '萃取中' : ds.isFinished ? '已结束' : '待机';

  // Only what the four corners do not already show (steam temp,
  // target pressure, puck resistance/flow) — no repeated readings.
  const smallReadings = [
    {
      label: '蒸汽温度',
      value: (ds.currentSteamTemperature ?? 0).toFixed(0),
      unit: '°C',
      cls: 'text-data-temp',
    },
    {
      label: '目标压力',
      value: (ds.targetPressure ?? 0).toFixed(1),
      unit: 'bar',
      cls: 'text-data-pressure',
    },
    {
      label: '阻力 R',
      value: ds.isActive ? (ds.currentPuckResistance ?? 0).toFixed(2) : '—',
      unit: '',
      cls: '',
    },
    {
      label: '粉饼流量',
      value: (ds.currentPuckFlow ?? 0).toFixed(1),
      unit: 'ml/s',
      cls: 'text-data-flow',
    },
  ];

  const tempCell = (
    <StepperCell
      label='设定水温'
      value={(ds.targetTemperature ?? 0).toFixed(0)}
      unit='°C'
      onDecrease={ds.lowerTemp}
      onIncrease={ds.raiseTemp}
      disabled={tempAdjustDisabled}
    />
  );
  const weightCell = (
    <StepperCell
      label={variant === 'extraction' ? '本杯目标液重' : '目标液重'}
      value={targetWeight != null ? targetWeight.toFixed(0) : '—'}
      unit='g'
      onDecrease={ds.lowerTarget}
      onIncrease={ds.raiseTarget}
      disabled={weightAdjustDisabled}
    />
  );
  const preinfusionCell =
    preinfusionSec != null ? (
      <StepperCell label='预浸（方案）' value={String(Math.round(preinfusionSec))} unit='s' readOnly />
    ) : null;

  return (
    <div className='card bg-base-100 flex h-full min-h-0 min-w-0 flex-col gap-2 rounded-3xl p-5 lg:p-6'>
      <div className='flex shrink-0 items-center justify-between gap-2'>
        <span className='text-lg font-semibold tracking-tight'>实时读数</span>
        <span className='hoyi-pill hoyi-pill-signature'>
          {status}
        </span>
      </div>

      <div className='flex min-h-0 flex-1 items-center justify-center'>
        <div className={`relative aspect-square w-auto max-w-full shrink-0 ${variant === 'extraction' ? 'h-[min(260px,100%)] min-h-[210px]' : 'h-[min(348px,100%)] min-h-[248px]'}`}>
          <TickRing ratio={ratio} />
          <Corner
            label='压力'
            value={pressure.toFixed(1)}
            unit='bar'
            colorClass='text-data-pressure'
            className='top-[17%] left-[13%] items-start text-left'
          />
          <Corner
            label='液重'
            value={weightAvailable ? weight.toFixed(1) : '—'}
            unit='g'
            colorClass='text-data-weight'
            className='top-[17%] right-[13%] items-end text-right'
          />
          <Corner
            label='水温'
            value={temp.toFixed(0)}
            unit='°C'
            colorClass='text-data-temp'
            className='bottom-[17%] left-[13%] items-start text-left'
          />
          <Corner
            label='流速'
            value={flow.toFixed(1)}
            unit='ml/s'
            colorClass='text-data-flow'
            className='right-[13%] bottom-[17%] items-end text-right'
          />
          <div className='absolute inset-0 flex flex-col items-center justify-center'>
            <span
              className={`text-sm font-medium ${ds.isActive ? 'text-data-flow' : 'text-base-content/70'}`}
            >
              {status}
            </span>
            <span className={`num-display leading-none tabular-nums ${variant === 'extraction' ? 'text-[64px]' : 'text-[72px]'}`}>
              {elapsedSec.toFixed(1)}
              <span className='num-unit ml-1'>s</span>
            </span>
          </div>
        </div>
      </div>

      {variant === 'standby' && (
        <div className='grid shrink-0 grid-cols-4 gap-2'>
          {smallReadings.map(r => (
            <div key={r.label} className='flex min-w-0 flex-col items-center gap-0.5'>
              <span className='text-base-content/70 text-xs whitespace-nowrap'>{r.label}</span>
              <span className={`num-solid text-[15px] whitespace-nowrap tabular-nums ${r.cls}`}>
                {r.value}
                {r.unit && <span className='num-unit ml-0.5'>{r.unit}</span>}
              </span>
            </div>
          ))}
        </div>
      )}

      {variant === 'standby' ? (
        <div className={`grid shrink-0 gap-2 ${preinfusionCell ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {tempCell}
          {weightCell}
          {preinfusionCell}
        </div>
      ) : (
        <div className='flex shrink-0 flex-col gap-2'>
          <div className={`grid gap-2 ${preinfusionCell ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {tempCell}
            {preinfusionCell}
          </div>
          {weightCell}
        </div>
      )}
    </div>
  );
}

DialCard.propTypes = {
  ds: PropTypes.object.isRequired,
  preinfusionSec: PropTypes.number,
  variant: PropTypes.oneOf(['standby', 'extraction']),
};
