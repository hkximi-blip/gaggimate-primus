import { useContext } from 'preact/hooks';
import PropTypes from 'prop-types';
import { computed } from '@preact/signals';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faWeightScale } from '@fortawesome/free-solid-svg-icons/faWeightScale';
import { ApiServiceContext, machine } from '../../../services/ApiService.js';
import { FavoriteProfilesCard } from './FavoriteProfilesCard.jsx';
import { ProfileCard } from './ProfileCard.jsx';
import { RecentShotsCard } from './RecentShotsCard.jsx';
import { ActionCard } from './ActionCard.jsx';
import { ModeCard } from './ModeCard.jsx';
import { PrimaryActionRow } from './StartPanel.jsx';
import { WarningIcon } from '../../../components/WarningIcon.jsx';
import { activeWarnings, WARNING_LEVEL } from '../../../utils/warnings.js';
import { profilePriorityLabel } from './profileUtils.js';

// Extraction control card: profile A/B/C, read-only priority badge
// (no switch signal exists), big stop button, tare, steam, mode.
// Tare reuses the exact request MachineTab sends ({tp:'req:scale:tare'})
// and the same bluetoothConnected/activeScaleSource signals Navigation
// reads; disabled and labelled 未连秤 when no scale is connected.
// TODO: labels move to i18n catalogs.

const scaleConnected = computed(
  () =>
    !!machine.value.status.bluetoothConnected ||
    (machine.value.status.activeScaleSource &&
      machine.value.status.activeScaleSource !== 'inactive'),
);

export function TareButton({ className = '' }) {
  const apiService = useContext(ApiServiceContext);
  const connected = scaleConnected.value;
  return (
    <button
      type='button'
      disabled={!connected}
      onClick={() => apiService.send({ tp: 'req:scale:tare' })}
      className={`btn btn-ghost border-base-content/15 flex min-h-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-3xl border px-4 disabled:cursor-not-allowed max-[399px]:w-12 max-[399px]:px-0 ${className}`}
      aria-label={connected ? '去皮' : '去皮（未连秤）'}
    >
      <FontAwesomeIcon icon={faWeightScale} />
      {/* Icon-only below 400px so the four-key sticky row fits 320px. */}
      <span className='text-xs font-medium max-[399px]:hidden'>
        {connected ? '去皮' : '未连秤'}
      </span>
    </button>
  );
}

TareButton.propTypes = { className: PropTypes.string };

export function ControlCard({ ds, profile }) {
  const shownWarnings = activeWarnings(ds.warnings ?? []);
  const priority = profilePriorityLabel(profile);
  const phaseName = ds.processInfo?.l === 'Finished' ? '已结束' : ds.processInfo?.l || '';

  return (
    <div className='card bg-base-100 flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-y-auto rounded-3xl p-5 lg:p-6'>
      <div className='flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1'>
        <span className='min-w-0 truncate text-[28px] leading-tight font-bold tracking-tight'>
          {profile?.label || ds.selectedProfile || '默认方案'}
        </span>
        {priority && <span className='hoyi-pill shrink-0'>{priority}</span>}
        {phaseName && <span className='text-base-content/70 shrink-0 text-xs'>{phaseName}</span>}
      </div>

      <FavoriteProfilesCard selectedProfileId={ds.selectedProfileId} inCard compact />

      {ds.isFinished && (
        <>
          <ProfileCard
            selectedProfile={ds.selectedProfile}
            selectedProfileId={ds.selectedProfileId}
            processInfo={ds.processInfo}
            isActive={ds.isActive}
            isFinished={ds.isFinished}
            isBrewing={ds.isBrewing}
            isGrinding={ds.isGrinding}
            compact
          />
          <RecentShotsCard variant='single' />
        </>
      )}

      {/* Stop/start lives in the fixed bottom bar (always first-screen). */}

      <div className='flex shrink-0 items-center justify-between gap-2'>
        <label className='flex min-h-11 items-center gap-2 text-sm font-medium'>
          蒸汽
          <input
            type='checkbox'
            className='toggle toggle-primary'
            checked={ds.mode !== 0 && ds.steamActive}
            disabled={ds.mode === 0 || !ds.systemReady || !ds.steamControlsAvailable}
            onChange={ds.toggleSteam}
            aria-label='蒸汽开关'
          />
          <span className='text-data-temp num-solid text-sm tabular-nums'>
            {(ds.currentSteamTemperature ?? 0).toFixed(0)}
            <span className='num-unit ml-0.5'>°C</span>
          </span>
        </label>
        <span className='hidden lg:block'>
          <TareButton className='min-h-11 rounded-full px-4' />
        </span>
      </div>

      <ModeCard
        mode={ds.mode}
        modes={ds.visibleModes}
        changeMode={ds.changeMode}
        locked={!ds.systemReady}
      />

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

      <div className='text-base-content/70 mt-auto flex shrink-0 items-center gap-2 truncate text-xs'>
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${ds.systemReady ? 'bg-success' : 'bg-base-content/30'}`}
        />
        {shownWarnings.map(w => (
          <WarningIcon
            key={w.key}
            icon={w.icon}
            title={w.label}
            className={`shrink-0 text-base ${w.level === WARNING_LEVEL.ERROR ? 'text-error' : 'text-warning'}`}
          />
        ))}
        <span className='truncate'>
          机器：{ds.isActive ? '萃取中' : ds.isFinished ? '已结束' : '待机'}
          {phaseName ? ` · 阶段 ${phaseName}` : ''} · 压力 {(ds.currentPressure ?? 0).toFixed(2)} bar
        </span>
      </div>
    </div>
  );
}

ControlCard.propTypes = {
  ds: PropTypes.object.isRequired,
  profile: PropTypes.object,
};
