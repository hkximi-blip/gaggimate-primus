import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faClock } from '@fortawesome/free-solid-svg-icons/faClock';
import { faWeightScale } from '@fortawesome/free-solid-svg-icons/faWeightScale';
import { Trans } from '@lingui/react/macro';

const TargetToggle = ({ value, onChange }) => {
  const pill = on =>
    `hoyi-pill-control flex-1 cursor-pointer transition-colors duration-150 ${on ? 'bg-primary text-primary-content' : 'text-base-content/70 hover:text-base-content'}`;
  return (
    <div className='bg-base-200 flex min-w-0 gap-2 rounded-full p-1'>
      <button className={pill(value === 0)} onClick={() => onChange(0)}>
        <FontAwesomeIcon icon={faClock} className='text-[0.65rem]' />{' '}
        <span>
          <Trans context='brew target'>Time</Trans>
        </span>
      </button>
      <button className={pill(value === 1)} onClick={() => onChange(1)}>
        <FontAwesomeIcon icon={faWeightScale} className='text-[0.65rem]' />{' '}
        <span>
          <Trans context='brew target'>Weight</Trans>
        </span>
      </button>
    </div>
  );
};

export default TargetToggle;
