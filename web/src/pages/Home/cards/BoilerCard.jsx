import PropTypes from 'prop-types';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faMinus } from '@fortawesome/free-solid-svg-icons/faMinus';
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus';

// Pure display card. All values/handlers come from existing dashboard
// state; missing controls are rendered disabled with a TODO by the caller.
export function BoilerCard({
  title,
  current,
  target,
  pressure,
  pressureLabel,
  targetLabel,
  switchChecked,
  switchDisabled = false,
  onSwitch,
  onDecrease,
  onIncrease,
  adjustDisabled = false,
  hint = null,
}) {
  return (
    <div className='card card-line-temp bg-base-100 flex h-full min-w-0 flex-col justify-between gap-3 rounded-3xl p-6'>
      <div className='flex h-8 shrink-0 items-center justify-between gap-2'>
        <span className='flex items-center gap-2 text-lg font-semibold tracking-tight'><span className='bg-data-temp h-2 w-2 rounded-full' />{title}</span>
        <input
          type='checkbox'
          className='toggle toggle-primary'
          checked={switchChecked}
          disabled={switchDisabled || !onSwitch}
          onChange={onSwitch}
          aria-label={title}
        />
      </div>
      <div className='shrink-0'>
        <div className='text-base-content/70 h-5 text-xs leading-5'>当前</div>
        <div className='num-display flex h-20 items-center text-5xl leading-none font-bold whitespace-nowrap tabular-nums lg:h-24 lg:text-6xl xl:text-7xl'>
          {current}
          <span className='num-unit ml-1'>°C</span>
        </div>
      </div>
      <div className='border-base-content/10 flex h-12 shrink-0 items-center justify-between gap-2 border-t pt-3'>
        <span className='text-base-content/75 text-base font-medium'>{pressureLabel}</span>
        <span className='num-display text-data-pressure text-2xl font-bold tabular-nums'>
          {pressure}
          <span className='num-unit ml-1'>bar</span>
        </span>
      </div>
      <div className='flex h-11 shrink-0 items-center justify-between'>
        <button
          type='button'
          className='btn btn-ghost h-11 w-11 rounded-xl p-0'
          onClick={onDecrease}
          disabled={adjustDisabled || !onDecrease}
          aria-label='-'
        >
          <FontAwesomeIcon icon={faMinus} />
        </button>
        <span className='text-base-content/70 text-base'>
          {targetLabel} <span className='num-display font-bold tabular-nums'>{target}</span>
          <span className='num-unit ml-0.5'>°C</span>
        </span>
        <button
          type='button'
          className='btn btn-ghost h-11 w-11 rounded-xl p-0'
          onClick={onIncrease}
          disabled={adjustDisabled || !onIncrease}
          aria-label='+'
        >
          <FontAwesomeIcon icon={faPlus} />
        </button>
      </div>
      {/* Always rendered (empty placeholder) so both boiler cards align. */}
      <div className='text-base-content/70 h-4 shrink-0 text-xs leading-4'>{hint ?? '\u00a0'}</div>
    </div>
  );
}

BoilerCard.propTypes = {
  title: PropTypes.string.isRequired,
  current: PropTypes.string.isRequired,
  target: PropTypes.string.isRequired,
  pressure: PropTypes.string.isRequired,
  pressureLabel: PropTypes.string.isRequired,
  targetLabel: PropTypes.string.isRequired,
  switchChecked: PropTypes.bool.isRequired,
  switchDisabled: PropTypes.bool,
  onSwitch: PropTypes.func,
  onDecrease: PropTypes.func,
  onIncrease: PropTypes.func,
  adjustDisabled: PropTypes.bool,
  hint: PropTypes.string,
};
