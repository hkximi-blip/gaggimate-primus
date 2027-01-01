import PropTypes from 'prop-types';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faPlay } from '@fortawesome/free-solid-svg-icons/faPlay';
import { faPause } from '@fortawesome/free-solid-svg-icons/faPause';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { faMugHot } from '@fortawesome/free-solid-svg-icons/faMugHot';
import { ModeCard } from './ModeCard.jsx';
import { ActionCard } from './ActionCard.jsx';
import { FlushButton } from '../FlushButton.jsx';
import { WarningIcon } from '../../../components/WarningIcon.jsx';
import { activeWarnings, WARNING_LEVEL } from '../../../utils/warnings.js';

// Standby action panel: mode capsule, the big start button (existing
// activate/deactivate/clear semantics from ActionCard), steam toggle,
// flush and warnings. Nothing here invents a new request.
// TODO: labels move to i18n catalogs.

export function PrimaryActionButton({ ds, className = '' }) {
  const showPrimary = ds.mode === 1 || ds.mode === 3 || ds.mode === 4;
  const label = ds.isActive
    ? ds.isGrinding
      ? '停止研磨'
      : ds.mode === 3
        ? '停止热水'
        : '停止萃取'
    : ds.isFinished
      ? '完成'
      : ds.isGrinding
        ? '开始研磨'
        : ds.mode === 3
          ? '开始热水'
          : '开始萃取';
  // Disabled standby/steam: keep the action word, state goes to the
  // sub-line; no play icon contradicting a disabled button.
  const subLabel = showPrimary
    ? null
    : ds.mode === 2
      ? '蒸汽模式中，打开蒸汽阀打奶'
      : ds.systemReady
        ? '待机中，唤醒后可用'
        : '未连接，连接后可用';
  const icon = ds.isActive ? faPause : ds.isFinished ? faCheck : faPlay;
  const handlePrimary = () => {
    if (ds.isActive) ds.deactivate();
    else if (ds.isFinished) ds.clear();
    else ds.activate();
  };
  return (
    <button
      type='button'
      onClick={handlePrimary}
      disabled={!showPrimary}
      className={`v2-primary-btn flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-3xl px-3 transition-opacity disabled:cursor-not-allowed ${className}`}
    >
      <span className='flex items-center gap-2 text-lg font-semibold tracking-tight whitespace-nowrap min-[360px]:text-xl lg:gap-3'>
        {showPrimary && <FontAwesomeIcon icon={icon} />}
        {label}
      </span>
      {subLabel && <span className='text-xs font-normal opacity-80'>{subLabel}</span>}
    </button>
  );
}

PrimaryActionButton.propTypes = {
  ds: PropTypes.object.isRequired,
  className: PropTypes.string,
};

// Narrow widths (320–360px) shrink the side buttons so the four-key
// sticky row （热水+开始+冲洗+去皮） never squeezes the primary label.
const secondaryBtn =
  'border-base-content/20 hover:bg-base-content/5 flex min-h-14 w-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-3xl border px-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 min-[360px]:w-14 sm:w-16 lg:w-24 lg:flex-row lg:gap-2 lg:px-4 lg:text-base';

// One row: 热水 (outline) + primary (flex-1) + 冲洗 (outline).
// Hot water reuses changeMode(3) -> req:change-mode; dual-boiler
// changeMode only intercepts steam (mode 2 -> req:steam:toggle),
// mode 3 is sent through unchanged. No new request is invented;
// dual-boiler hot-water behaviour still needs real-machine checks.
// Flush reuses FlushButton press-and-hold semantics. Both side
// buttons disable while a process is active/finished.
export function PrimaryActionRow({ ds, className = '', children }) {
  const busy = !ds.systemReady || ds.isActive || ds.isFinished;
  const hotActive = ds.mode === 3;
  return (
    <div className={`flex items-stretch gap-1.5 min-[360px]:gap-2 lg:gap-3 ${className}`}>
      <button
        type='button'
        disabled={busy}
        onClick={() => ds.changeMode(3)}
        aria-pressed={hotActive}
        aria-label='热水'
        className={`${secondaryBtn} ${hotActive ? 'bg-primary/15 border-primary/50 text-primary' : ''}`}
      >
        <FontAwesomeIcon icon={faMugHot} />
        <span>热水</span>
      </button>
      <PrimaryActionButton ds={ds} className='min-h-14 flex-1 lg:min-h-[76px]' />
      <FlushButton
        className={`${secondaryBtn} ${ds.isFlushing ? 'bg-primary/15 border-primary/50 text-primary' : ''}`}
        isFlushing={ds.isFlushing}
        startFlush={ds.startFlush}
        stopFlush={ds.stopFlush}
        disabled={!ds.systemReady || ds.isFinished || (ds.isActive && !ds.isFlushing) || ds.mode !== 1}
        label='冲洗'
      />
      {children}
    </div>
  );
}

PrimaryActionRow.propTypes = {
  ds: PropTypes.object.isRequired,
  className: PropTypes.string,
  children: PropTypes.node,
};

export function StartPanel({ ds, profile }) {
  const shownWarnings = ds.mode === 0 ? [] : activeWarnings(ds.warnings ?? []);
  const hint =
    ds.mode === 0
      ? ''
      : ds.mode === 2
        ? '蒸汽模式：打开蒸汽阀开始打奶'
        : profile && ds.brewTarget && ds.targetWeight
          ? `按「${profile.label}」自动出杯，到 ${Math.round(ds.targetWeight)}g 自动停`
          : profile
            ? `按「${profile.label}」开始萃取`
            : '';

  return (
    <div className='flex h-full min-h-0 flex-col justify-between gap-3'>
      <ModeCard
        mode={ds.mode}
        modes={ds.visibleModes}
        changeMode={ds.changeMode}
        locked={!ds.systemReady}
      />
      <PrimaryActionRow ds={ds} className='hidden w-full flex-1 lg:flex' />
      <div className='border-base-content/10 flex min-h-11 shrink-0 items-center justify-between gap-3 border-t pt-2'>
        <span className='text-base-content/70 flex min-w-0 items-center gap-2 truncate text-xs'>
          {shownWarnings.map(w => (
            <WarningIcon
              key={w.key}
              icon={w.icon}
              title={w.label}
              className={`shrink-0 text-base ${w.level === WARNING_LEVEL.ERROR ? 'text-error' : 'text-warning'}`}
            />
          ))}
          <span className='truncate'>{hint}</span>
        </span>
        <span className='bg-base-content/5 flex h-11 shrink-0 items-center gap-2 rounded-full pr-4 pl-4'>
          <label className='flex items-center gap-2 text-sm font-medium'>
            蒸汽
            <input
              type='checkbox'
              className='toggle toggle-primary'
              checked={ds.mode !== 0 && ds.steamActive}
              disabled={ds.mode === 0 || !ds.systemReady || !ds.steamControlsAvailable}
              onChange={ds.toggleSteam}
              aria-label='蒸汽开关'
            />
          </label>
        </span>
      </div>
      {ds.isGrinding && (
        <ActionCard
          mode={ds.mode}
          isActive={ds.isActive}
          isFinished={ds.isFinished}
          isBrewing={ds.isBrewing}
          isGrinding={ds.isGrinding}
          isFlushing={ds.isFlushing}
          activate={ds.activate}
          deactivate={ds.deactivate}
          clear={ds.clear}
          startFlush={ds.startFlush}
          stopFlush={ds.stopFlush}
          warnings={ds.warnings}
          systemMessage={ds.systemMessage}
          currentTemperature={ds.currentTemperature}
          targetTemperature={ds.targetTemperature}
          changeTarget={ds.changeTarget}
          grindTarget={ds.grindTarget}
          grindTargetDuration={ds.grindTargetDuration}
          grindTargetVolume={ds.grindTargetVolume}
          raiseTarget={ds.raiseTarget}
          lowerTarget={ds.lowerTarget}
          volumetricAvailable={ds.volumetricAvailable}
        />
      )}
    </div>
  );
}

StartPanel.propTypes = {
  ds: PropTypes.object.isRequired,
  profile: PropTypes.object,
};
