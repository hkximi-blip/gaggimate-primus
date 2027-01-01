import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faMinus } from '@fortawesome/free-solid-svg-icons/faMinus';
import { faPlus } from '@fortawesome/free-solid-svg-icons/faPlus';

const Adjuster = ({ label, value, onDecrease, onIncrease }) => {
  const btn = 'btn btn-ghost flex h-11 w-11 items-center justify-center rounded-xl p-0';
  return (
    <div className='flex flex-col items-center gap-2'>
      <div className='text-base-content/70 text-xs font-medium tracking-wider'>{label}</div>
      <div className='flex items-center gap-2'>
        <button onClick={onDecrease} className={btn}>
          <FontAwesomeIcon icon={faMinus} className='h-3.5 w-3.5' />
        </button>
        <div className='text-base-content min-w-[72px] text-center text-lg font-semibold tabular-nums'>
          {value}
        </div>
        <button onClick={onIncrease} className={btn}>
          <FontAwesomeIcon icon={faPlus} className='h-3.5 w-3.5' />
        </button>
      </div>
    </div>
  );
};

export default Adjuster;
