import PropTypes from 'prop-types';

// Extraction status strip: four cells only — the signals that actually
// exist （冲煮温度 / 蒸汽温度 / 目标压力 / 阻力 R). No padded cells.
// TODO: labels move to i18n catalogs.
export function StatusStrip({ ds }) {
  const cells = [
    {
      label: '冲煮温度',
      value: (ds.currentTemperature ?? 0).toFixed(1),
      unit: '°C',
      cls: 'text-data-temp',
    },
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
  ];
  return (
    <div className='card bg-base-100 grid shrink-0 grid-cols-2 rounded-3xl px-2 py-2 sm:grid-cols-4'>
      {cells.map(cell => (
        <div
          key={cell.label}
          className='flex items-baseline justify-center gap-2 px-3 py-1.5 whitespace-nowrap'
        >
          <span className='text-base-content/70 text-[13px]'>{cell.label}</span>
          <span className={`num-solid text-xl tabular-nums ${cell.cls}`}>
            {cell.value}
            {cell.unit && <span className='num-unit ml-0.5'>{cell.unit}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

StatusStrip.propTypes = { ds: PropTypes.object.isRequired };
