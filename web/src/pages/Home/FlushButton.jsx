import PropTypes from 'prop-types';
import { useEffect } from 'preact/hooks';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faTint } from '@fortawesome/free-solid-svg-icons/faTint';
import { Trans, useLingui } from '@lingui/react/macro';

// Press-and-hold aware: a hold-to-flush (flush duration 0) runs until the pointer or key is released.
export function FlushButton({ className, isFlushing, startFlush, stopFlush, disabled = false, label }) {
  const { t } = useLingui();
  // The release is caught on the window so it still arrives when the pointer left the button.
  useEffect(() => {
    if (!isFlushing) return undefined;
    window.addEventListener('pointerup', stopFlush);
    window.addEventListener('pointercancel', stopFlush);
    return () => {
      window.removeEventListener('pointerup', stopFlush);
      window.removeEventListener('pointercancel', stopFlush);
    };
  }, [isFlushing, stopFlush]);

  const onKeyDown = e => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
      e.preventDefault();
      startFlush();
    }
  };
  const onKeyUp = e => {
    if (e.key === 'Enter' || e.key === ' ') stopFlush();
  };
  return (
    <button
      type='button'
      disabled={disabled}
      className={`${className} ${isFlushing ? 'btn-active' : ''}`}
      onPointerDown={disabled ? undefined : startFlush}
      onKeyDown={disabled ? undefined : onKeyDown}
      onKeyUp={onKeyUp}
      aria-pressed={isFlushing}
      aria-label={label ? (isFlushing ? '冲洗中，松开停止' : '冲洗') : t`Flush water`}
    >
      <FontAwesomeIcon icon={faTint} />{' '}
      {label ? <span>{isFlushing ? '冲洗中' : label}</span> : <Trans context='action'>Flush</Trans>}
    </button>
  );
}

FlushButton.propTypes = {
  className: PropTypes.string.isRequired,
  isFlushing: PropTypes.bool.isRequired,
  startFlush: PropTypes.func.isRequired,
  stopFlush: PropTypes.func.isRequired,
  disabled: PropTypes.bool,
  label: PropTypes.string,
};
