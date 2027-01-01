import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';

export const ModeTab = ({
  mode,
  active,
  onClick,
  rotation = 0,
  compact = false,
  disabled = false,
}) => (
  <>
    <button
      type='button'
      title={mode.label}
      aria-label={mode.label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`hoyi-pill-control h-full min-w-0 flex-1 transition-colors duration-150 ${
        disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
      } ${
        active
          ? 'bg-primary text-primary-content'
          : 'text-base-content/70 hover:bg-base-content/5 hover:text-base-content'
      }`}
    >
      {compact ? (
        <FontAwesomeIcon icon={mode.icon} className='h-3.5 w-3.5' rotation={rotation} />
      ) : (
        <span className='truncate'>{mode.label}</span>
      )}
    </button>
  </>
);
