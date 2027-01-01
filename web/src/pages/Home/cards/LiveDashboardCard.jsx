import PropTypes from 'prop-types';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faMinus } from '@fortawesome/free-solid-svg-icons/faMinus';
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus';
import { OverviewChart } from '../../../components/OverviewChart.jsx';

// Dial-style live dashboard (user reference): tick ring around a big
// extraction timer, four corner readings — pressure / weight / water
// temp / flow — each in its fixed data color, matching the chart lines
// in the narrow strip below. Display only: values and handlers reuse
// the existing dashboard state; the timer is processInfo.e (elapsed ms,
// same source as ProfileCard's fmtElapsed).
// TODO: labels move to i18n catalogs.

const TICKS = 72;

function TickRing({ ratio, active }) {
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
          stroke:
            i < lit
              ? active
                ? 'var(--data-flow)'
                : 'var(--data-pressure)'
              : 'rgba(128,128,128,0.28)',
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
  active: PropTypes.bool.isRequired,
};

function Corner({ label, value, unit, colorClass, className }) {
  return (
    <div className={`absolute flex flex-col ${className}`}>
      <span className='text-base-content/70 text-xs font-medium'>{label}</span>
      <span className={`num-display text-2xl leading-tight font-bold whitespace-nowrap tabular-nums ${colorClass}`}>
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

export function LiveDashboardCard({ ds }) {
  const pressure = ds.currentPressure ?? 0;
  const flow = ds.currentFlow ?? 0;
  const temp = ds.currentTemperature ?? 0;
  const weightAvailable = !!ds.volumetricAvailable;
  const weight = ds.currentWeight ?? 0;
  const targetWeight = ds.brewTarget && ds.targetWeight != null ? ds.targetWeight : null;
  const weightAdjustDisabled =
    (ds.isBrewing && ds.isActive) || ds.mode === 0 || ds.mode >= 2 || !ds.targetWeight;

  const p = ds.processInfo;
  const elapsedSec = (p?.e ?? 0) / 1000;
  // Ring progress: phase progress while a process runs, else pressure.
  const phaseRatio = p?.pt > 0 ? (p.pp ?? 0) / p.pt : null;
  const ratio = ds.isActive || ds.isFinished ? (phaseRatio ?? pressure / 16) : pressure / 16;
  const status = ds.isActive ? '萃取中' : ds.isFinished ? '已结束' : '待机';

  return (
    <div className='card bg-base-100 flex h-full min-h-0 min-w-0 flex-col gap-4 rounded-3xl p-6'>
      <div className='flex shrink-0 items-center justify-between gap-2'>
        <span className='text-lg font-semibold tracking-tight'>实时读数</span>
        <span
          className={`hoyi-pill ${
            ds.isActive ? 'bg-data-flow text-[#12241b]' : 'bg-base-content/8 text-base-content/70'
          }`}
        >
          {status}
        </span>
      </div>

      {/* Dial: tick ring + center timer + four corner readings. */}
      <div className='flex min-h-0 flex-1 items-center justify-center'>
        <div className='relative aspect-square h-full max-h-[320px] min-h-[240px] w-auto max-w-full'>
          <TickRing ratio={ratio} active={ds.isActive} />
          <Corner
            label='压力'
            value={pressure.toFixed(1)}
            unit='bar'
            colorClass='text-data-pressure'
            className='top-[21%] left-[19%] items-start text-left'
          />
          <Corner
            label='液重'
            value={weightAvailable ? weight.toFixed(1) : '—'}
            unit='g'
            colorClass='text-data-weight'
            className='top-[21%] right-[19%] items-end text-right'
          />
          <Corner
            label='水温'
            value={temp.toFixed(0)}
            unit='°C'
            colorClass='text-data-temp'
            className='bottom-[21%] left-[19%] items-start text-left'
          />
          <Corner
            label='流速'
            value={flow.toFixed(1)}
            unit='ml/s'
            colorClass='text-data-flow'
            className='right-[19%] bottom-[21%] items-end text-right'
          />
          <div className='absolute inset-0 flex flex-col items-center justify-center'>
            <span
              className={`text-sm font-medium ${ds.isActive ? 'text-data-flow' : 'text-base-content/70'}`}
            >
              {status}
            </span>
            <span className='num-display text-6xl leading-none font-bold tabular-nums'>
              {elapsedSec.toFixed(1)}
              <span className='num-unit ml-1'>s</span>
            </span>
          </div>
        </div>
      </div>

      {/* Target weight adjust (existing handler) + target readouts. */}
      <div className='text-base-content/70 flex min-h-11 shrink-0 items-center justify-between gap-2 text-xs'>
        <span>
          目标压力 <span className='num-display'>{(ds.targetPressure ?? 0).toFixed(1)}</span> bar
          {' · '}目标水温 <span className='num-display'>{(ds.targetTemperature ?? 0).toFixed(0)}</span> °C
        </span>
        {weightAvailable && (
          <span className='flex items-center gap-2'>
            <span>
              目标液重{' '}
              <span className='num-display'>{targetWeight != null ? targetWeight.toFixed(0) : '—'}</span> g
            </span>
            <button
              type='button'
              className='btn btn-ghost h-11 w-11 rounded-xl p-0'
              onClick={ds.lowerTarget}
              disabled={weightAdjustDisabled}
              aria-label='-'
            >
              <FontAwesomeIcon icon={faMinus} className='h-3.5 w-3.5' />
            </button>
            <button
              type='button'
              className='btn btn-ghost h-11 w-11 rounded-xl p-0'
              onClick={ds.raiseTarget}
              disabled={weightAdjustDisabled}
              aria-label='+'
            >
              <FontAwesomeIcon icon={faPlus} className='h-3.5 w-3.5' />
            </button>
          </span>
        )}
      </div>

      {/* Narrow resident live curve strip; colors match the dial. */}
      <div className='border-base-content/10 h-28 shrink-0 border-t pt-3 lg:h-36'>
        <OverviewChart compact />
      </div>
    </div>
  );
}

LiveDashboardCard.propTypes = {
  ds: PropTypes.object.isRequired,
};
