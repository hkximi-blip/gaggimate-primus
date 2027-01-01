import { useEffect, useRef, useState } from 'preact/hooks';
import PropTypes from 'prop-types';

// Six extraction metrics, 3x2. Solid tabular numerals at ~28px for
// instant scanning; dot-matrix stays on the dial. Each card carries a
// faint tint of its data color in one corner (attribution, not decor);
// resistance R is a derived value and stays neutral ink.
// TODO: labels move to i18n catalogs.

function Metric({ label, value, unit, sub, colorVar, colorClass, progress = null }) {
  return (
    <div
      className='card v2-metric flex min-h-0 min-w-0 flex-col justify-between gap-1 rounded-3xl p-4'
      style={colorVar ? { '--metric-color': colorVar } : undefined}
    >
      <span className='text-base-content/70 text-[13px] font-medium'>{label}</span>
      <span className={`num-solid text-[28px] leading-none whitespace-nowrap tabular-nums ${colorClass}`}>
        {value}
        {unit && <span className='num-unit ml-1'>{unit}</span>}
      </span>
      {progress != null ? (
        <span className='bg-base-content/10 block h-1.5 w-full overflow-hidden rounded-full'>
          <span
            className='bg-data-weight block h-full rounded-full transition-all duration-300'
            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
          />
        </span>
      ) : null}
      <span className='text-base-content/70 truncate text-xs'>{sub}</span>
    </div>
  );
}

Metric.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  unit: PropTypes.string,
  sub: PropTypes.string.isRequired,
  colorVar: PropTypes.string,
  colorClass: PropTypes.string,
  progress: PropTypes.number,
};

export function SixMetricsCard({ ds }) {
  // Local display statistic: this shot's peak pressure, reset per shot.
  const [peakPressure, setPeakPressure] = useState(0);
  const wasActive = useRef(false);
  useEffect(() => {
    if (ds.isActive && !wasActive.current) setPeakPressure(0);
    wasActive.current = ds.isActive;
    if (ds.isActive) {
      setPeakPressure(prev => Math.max(prev, ds.currentPressure ?? 0));
    }
  }, [ds.isActive, ds.currentPressure]);

  const elapsedSec = (ds.processInfo?.e ?? 0) / 1000;
  const weightAvailable = !!ds.volumetricAvailable;
  const targetWeight = ds.brewTarget && ds.targetWeight ? ds.targetWeight : null;
  const weight = ds.currentWeight ?? 0;
  const phaseName = ds.processInfo?.l === 'Finished' ? '已结束' : ds.processInfo?.l || (ds.isFinished ? '已结束' : '萃取中');

  return (
    <div className='grid h-full min-h-0 grid-cols-2 gap-4 lg:grid-cols-3'>
      <Metric
        label='实时压力'
        value={(ds.currentPressure ?? 0).toFixed(1)}
        unit='bar'
        sub={`目标 ${(ds.targetPressure ?? 0).toFixed(1)} bar · 本杯峰值 ${peakPressure.toFixed(1)}`}
        colorVar='var(--data-pressure)'
        colorClass='text-data-pressure'
      />
      <Metric
        label='液重'
        value={weightAvailable ? weight.toFixed(1) : '—'}
        unit='g'
        sub={
          targetWeight
            ? `目标 ${Math.round(targetWeight)}g · 已出 ${Math.round((weight / targetWeight) * 100)}%`
            : '无目标液重'
        }
        colorVar='var(--data-weight)'
        colorClass='text-data-weight'
        progress={targetWeight ? (weight / targetWeight) * 100 : null}
      />
      <Metric
        label='水温'
        value={(ds.currentTemperature ?? 0).toFixed(0)}
        unit='°C'
        sub={`设定 ${(ds.targetTemperature ?? 0).toFixed(0)}°C · 蒸汽 ${(ds.currentSteamTemperature ?? 0).toFixed(0)}°C`}
        colorVar='var(--data-temp)'
        colorClass='text-data-temp'
      />
      <Metric
        label='流速'
        value={(ds.currentFlow ?? 0).toFixed(1)}
        unit='ml/s'
        sub={`粉饼流量 ${(ds.currentPuckFlow ?? 0).toFixed(1)} ml/s`}
        colorVar='var(--data-flow)'
        colorClass='text-data-flow'
      />
      <Metric
        label='计时'
        value={elapsedSec.toFixed(1)}
        unit='s'
        sub={`阶段 ${phaseName}`}
        colorClass=''
      />
      <Metric
        label='阻力 R'
        value={ds.isActive || ds.isFinished ? (ds.currentPuckResistance ?? 0).toFixed(2) : '—'}
        unit=''
        sub='通道检测 —'
        colorClass=''
      />
    </div>
  );
}

SixMetricsCard.propTypes = { ds: PropTypes.object.isRequired };
