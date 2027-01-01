import { useEffect, useState } from 'preact/hooks';
import PropTypes from 'prop-types';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCloudSun } from '@fortawesome/free-solid-svg-icons/faCloudSun';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

// Pure display: local clock + static weather placeholder.
// TODO: weather is intentionally not fetched (no external API, so the
// LAN/offline UI keeps working). Make it configurable in settings later.
// TODO: weekday/weather labels move to i18n catalogs.
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function ClockWeatherCard({ variant = 'card' }) {
  const now = useNow();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const dateLabel = `${now.getMonth() + 1}月${now.getDate()}日`;
  const weekday = WEEKDAYS[now.getDay()];

  if (variant === 'compact') {
    // Sidebar footer form: date + weekday, dot-matrix time, weather line.
    return (
      <div className='border-base-content/10 mb-4 border-t pt-4'>
        <div className='flex items-center gap-2'>
          <span className='text-base font-semibold'>{dateLabel}</span>
          <span className='hoyi-pill'>
            {weekday}
          </span>
        </div>
        <div className='num-display mt-1 text-5xl leading-none font-bold whitespace-nowrap tabular-nums'>
          {hh}
          <span className='text-base-content/70 mx-0.5'>:</span>
          {mm}
        </div>
        <div className='mt-2 flex items-center gap-2 text-sm'>
          <FontAwesomeIcon icon={faCloudSun} className='text-base-content/70 text-base' />
          <span className='text-base-content/70'>天气</span>
          <span className='num-display font-bold'>
            --<span className='num-unit'>°C</span>
          </span>
          {/* TODO: static weather placeholder, no external API by design. */}
          <span className='text-base-content/70 text-xs'>未配置</span>
        </div>
      </div>
    );
  }

  if (variant === 'mini') {
    // Collapsed sidebar: time only, still readable at a glance.
    return (
      <div className='mb-4 flex w-12 flex-col items-center gap-1' aria-label={`${dateLabel} ${weekday}`}>
        <span className='num-display text-sm leading-none font-bold tabular-nums'>{hh}</span>
        <span className='num-display text-sm leading-none font-bold tabular-nums'>{mm}</span>
        <FontAwesomeIcon icon={faCloudSun} className='text-base-content/70 mt-1 text-sm' />
      </div>
    );
  }

  return (
    <div className='card bg-base-100 flex h-full flex-col justify-between gap-4 rounded-3xl p-6'>
      <div className='flex items-center gap-3'>
        <span className='text-xl font-semibold'>{dateLabel}</span>
        <span className='hoyi-pill'>
          {weekday}
        </span>
      </div>
      <div className='num-display text-6xl leading-none font-bold whitespace-nowrap tabular-nums lg:text-7xl xl:text-8xl'>
        {hh}
        <span className='text-base-content/70 mx-1'>:</span>
        {mm}
      </div>
      <div className='border-base-content/10 flex items-center gap-3 border-t pt-4'>
        <FontAwesomeIcon icon={faCloudSun} className='text-base-content/70 text-2xl' />
        <span className='text-base-content/70 text-base'>天气</span>
        <span className='num-display text-xl font-bold'>
          --<span className='num-unit'>°C</span>
        </span>
        <span className='text-base-content/70 text-sm'>未配置</span>
      </div>
    </div>
  );
}

ClockWeatherCard.propTypes = {
  variant: PropTypes.oneOf(['card', 'compact', 'mini']),
};
