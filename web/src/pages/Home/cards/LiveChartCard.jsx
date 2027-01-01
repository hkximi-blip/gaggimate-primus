import PropTypes from 'prop-types';
import { OverviewChart } from '../../../components/OverviewChart.jsx';

// Extraction main chart: the existing OverviewChart enlarged, with a
// mono realtime readout line and legend pills in the data colors.
// TODO: labels move to i18n catalogs.

const LEGEND = [
  { label: '压力 bar', color: 'var(--data-pressure)', dash: false },
  { label: '目标线', color: 'var(--data-pressure)', dash: true },
  { label: '泵流 ml/s', color: 'var(--data-flow)', dash: false },
  { label: '液重 g', color: 'var(--data-weight)', dash: false },
  { label: '温度 °C', color: 'var(--data-temp)', dash: false },
];

export function LiveChartCard({ ds }) {
  const elapsedSec = (ds.processInfo?.e ?? 0) / 1000;
  const readout = [
    `t=${elapsedSec.toFixed(1)}s`,
    `压 ${(ds.currentPressure ?? 0).toFixed(2)}bar`,
    `目标压 ${(ds.targetPressure ?? 0).toFixed(1)}bar`,
    `泵流 ${(ds.currentFlow ?? 0).toFixed(2)}ml/s`,
    `液重 ${(ds.currentWeight ?? 0).toFixed(1)}g`,
    `阻力 ${(ds.currentPuckResistance ?? 0).toFixed(2)}`,
    `温度 ${(ds.currentTemperature ?? 0).toFixed(1)}°C`,
  ].join(' · ');

  return (
    <div className='card bg-base-100 flex h-full min-h-0 min-w-0 flex-col gap-3 rounded-3xl p-5 lg:p-6'>
      <div className='flex shrink-0 items-baseline justify-between gap-2'>
        <span className='text-lg font-semibold tracking-tight'>实时萃取曲线</span>
        <span className='text-base-content/70 text-xs whitespace-nowrap'>
          {ds.isFinished ? '已结束 · 保留本杯曲线' : '实时记录中'}
        </span>
      </div>
      <div className='min-h-56 flex-1 lg:min-h-0'>
        <OverviewChart bare />
      </div>
      <div className='bg-base-200/70 num-solid shrink-0 truncate rounded-xl px-3 py-2 text-xs tabular-nums'>
        {readout}
      </div>
      <div className='flex shrink-0 flex-wrap gap-1.5'>
        {LEGEND.filter(item => item.label !== '液重 g' || (ds.volumetricAvailable && ds.brewTarget)).map(item => (
          <span key={item.label} className='hoyi-pill'>
            <span
              className='inline-block h-0 w-4 shrink-0 border-t-2'
              style={{ borderColor: item.color, borderTopStyle: item.dash ? 'dashed' : 'solid' }}
            />
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

LiveChartCard.propTypes = { ds: PropTypes.object.isRequired };
