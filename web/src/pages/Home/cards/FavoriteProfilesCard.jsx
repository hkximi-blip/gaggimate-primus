import { useContext, useEffect, useState } from 'preact/hooks';
import { ApiServiceContext, machine } from '../../../services/ApiService.js';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faTemperatureFull } from '@fortawesome/free-solid-svg-icons/faTemperatureFull';
import { faClock } from '@fortawesome/free-solid-svg-icons/faClock';
import { faScaleBalanced } from '@fortawesome/free-solid-svg-icons/faScaleBalanced';
import PropTypes from 'prop-types';
import { useProfileList } from '../../../services/hooks.js';
import { profilePriorityLabel } from './profileUtils.js';
import { loadDrafts, setLocalCurrentDraft } from '../../ProfileList/draftsStore.js';
import { safeStorage } from '../../../utils/safeStorage.js';

// ABC preset slots: tap a slot to open the profile picker (machine
// profiles + local drafts), pick one to fill that slot and make it
// current. Assignments persist in localStorage; drafts are marked
// unsynced and become the local-current draft. Offline slots say
// 未连接 instead of pretending to be machine presets.
const SLOTS_KEY = 'gaggimate.presetSlots.v1';
const PRESET_LETTERS = ['A', 'B', 'C'];
const PRESET_COLORS = ['var(--data-pressure)', 'var(--data-flow)', 'var(--data-temp)'];
const presetChipStyle = i => ({ '--chip-color': PRESET_COLORS[i] });

function loadSlots() {
  try {
    const raw = safeStorage.getItem(SLOTS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveSlots(slots) {
  try {
    safeStorage.setItem(SLOTS_KEY, JSON.stringify(slots));
  } catch {
    /* storage restricted: assignment lives for this session only */
  }
}

function SlotCard({ index, entry, isCurrent, offline, onOpen }) {
  const letter = PRESET_LETTERS[index];
  if (!entry) {
    return (
      <button
        type='button'
        onClick={onOpen}
        aria-label={`${letter} 位${offline ? '未连接' : '未设置'}，点按选择萃取方案`}
        className='border-base-content/10 hover:bg-base-content/5 flex h-full w-full cursor-pointer flex-col gap-2 rounded-2xl border border-dashed p-3 text-left sm:p-4'
      >
        <div className='flex w-full items-center justify-between gap-2'>
          <span className='preset-chip flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-base font-semibold opacity-70' style={presetChipStyle(index)}>
            {letter}
          </span>
          <span className='text-base-content/70 hidden text-xs whitespace-nowrap min-[480px]:inline'>
            {offline ? '未连接' : `预设 ${letter}`}
          </span>
        </div>
        <div className='text-base-content/75 text-sm'>{offline ? '未连接' : '未设置'}</div>
        <div className='text-primary mt-auto text-xs font-semibold'>点按选择方案 ›</div>
      </button>
    );
  }
  const { profile, kind } = entry;
  const phases = Array.isArray(profile.phases) ? profile.phases : [];
  const totalSeconds = phases.reduce((sum, p) => sum + (Number.isFinite(p?.duration) ? p.duration : 0), 0);
  const weight = phases[phases.length - 1]?.targets?.find(t => t.type === 'volumetric')?.value ?? null;
  return (
    <button
      type='button'
      onClick={onOpen}
      aria-label={`${letter} 位 ${profile.label}${kind === 'draft' ? '，本地草稿未同步' : ''}，点按更换方案`}
      className={`flex h-full w-full cursor-pointer flex-col gap-2 rounded-2xl p-3 text-left transition-colors sm:p-4 ${
        isCurrent ? 'bg-primary/15 ring-primary/40 ring-1' : 'hover:bg-base-content/5'
      }`}
    >
      <div className='flex w-full items-center justify-between gap-1.5'>
        <span className='preset-chip flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-base font-semibold' style={presetChipStyle(index)}>
          {letter}
        </span>
        <span className='text-base-content/70 hidden text-xs whitespace-nowrap min-[480px]:inline'>预设 {letter}</span>
      </div>
      <div className='w-full truncate text-base font-semibold tracking-tight sm:text-lg'>{profile.label}</div>
      <div className='mt-auto flex flex-wrap gap-2'>
        <span className='hoyi-pill'>
          <FontAwesomeIcon icon={faTemperatureFull} />
          {profile.temperature ?? '—'}°C
        </span>
        <span className='hoyi-pill'>
          <FontAwesomeIcon icon={faScaleBalanced} />
          {weight ?? '—'}g
        </span>
        <span className='hoyi-pill'>
          <FontAwesomeIcon icon={faClock} />
          {totalSeconds}s
        </span>
        <span className='hoyi-pill'>
          <span className='num-solid'>{phases.length}</span> 阶段
        </span>
        {kind === 'draft' ? (
          <span className='hoyi-pill bg-primary/15 text-primary ring-primary/40 ring-1'>未同步</span>
        ) : (
          <span className='hoyi-pill invisible' aria-hidden='true'>未同步</span>
        )}
        {kind === 'machine' && profilePriorityLabel(profile) && (
          <span className='hoyi-pill'>{profilePriorityLabel(profile)}</span>
        )}
      </div>
    </button>
  );
}
SlotCard.propTypes = {
  index: PropTypes.number.isRequired,
  entry: PropTypes.object,
  isCurrent: PropTypes.bool,
  offline: PropTypes.bool,
  onOpen: PropTypes.func.isRequired,
};

function PickerRow({ profile, badge, isCurrent, onPick }) {
  return (
    <button
      type='button'
      onClick={onPick}
      className={`flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left ${
        isCurrent ? 'bg-primary/15 ring-primary/40 ring-1' : 'hover:bg-base-content/5'
      }`}
    >
      <span className='min-w-0 flex-1'>
        <span className='block truncate font-semibold'>{profile.label}</span>
        <span className='text-base-content/70 block text-xs'>
          {profile.temperature != null ? `${profile.temperature}°C · ` : ''}
          {profile.phases?.length ?? 0} 阶段
        </span>
      </span>
      <span className='hoyi-pill shrink-0'>{badge}</span>
      {isCurrent && <span className='text-primary shrink-0 font-semibold'>✓ 当前</span>}
    </button>
  );
}
PickerRow.propTypes = {
  profile: PropTypes.object.isRequired,
  badge: PropTypes.string.isRequired,
  isCurrent: PropTypes.bool,
  onPick: PropTypes.func.isRequired,
};

export function FavoriteProfilesCard({ selectedProfileId, inCard = false, compact = false, localCurrent = null }) {
  const apiService = useContext(ApiServiceContext);
  const { profiles } = useProfileList();
  const [slots, setSlots] = useState(loadSlots);
  const [pickerSlot, setPickerSlot] = useState(null);
  const [message, setMessage] = useState(null);
  const [localCurrentId, setLocalCurrentId] = useState(localCurrent?.draftId ?? null);
  const drafts = loadDrafts();
  useEffect(() => {
    if (pickerSlot === null) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [pickerSlot]);
  const offline = !machine.value.connected;
  const favorites = profiles.filter(p => p.favorite).slice(0, 3);

  const resolve = index => {
    const assigned = slots[PRESET_LETTERS[index]];
    if (assigned?.kind === 'draft') {
      const draft = drafts.find(d => d.draftId === assigned.id);
      if (draft) return { kind: 'draft', id: draft.draftId, profile: draft.profile };
    }
    if (assigned?.kind === 'machine') {
      const profile = profiles.find(p => p.id === assigned.id);
      if (profile) return { kind: 'machine', id: profile.id, profile };
      // Offline / not loaded yet: keep the slot occupied with the
      // stored label instead of looking empty (picking a draft here
      // is then a deliberate overwrite, not an accident).
      if (assigned.label) {
        return { kind: 'machine', id: assigned.id, profile: { label: assigned.label, phases: [] }, offlineSlot: true };
      }
      return null;
    }
    if (index === 0 && localCurrent) {
      return { kind: 'draft', id: localCurrent.draftId, profile: localCurrent.profile };
    }
    const fav = favorites[index];
    return fav ? { kind: 'machine', id: fav.id, profile: fav } : null;
  };

  const isCurrentEntry = entry =>
    !!entry &&
    (entry.kind === 'machine'
      ? entry.id === selectedProfileId
      : localCurrentId === entry.id);

  const pick = entry => {
    const letter = PRESET_LETTERS[pickerSlot];
    const next = { ...slots, [letter]: { kind: entry.kind, id: entry.id, label: entry.profile.label } };
    setSlots(next);
    saveSlots(next);
    if (entry.kind === 'machine') {
      apiService.request({ tp: 'req:profiles:select', id: entry.id }).catch(() => {});
      setMessage(`已把「${entry.profile.label}」放到 ${letter} 位并设为当前方案。`);
    } else {
      setLocalCurrentDraft(entry.id);
      setLocalCurrentId(entry.id);
      setMessage(`已把本地草稿「${entry.profile.label}」放到 ${letter} 位并设为本地当前，未同步前不能萃取。`);
    }
    setPickerSlot(null);
  };

  const wrapperClass = inCard
    ? 'flex h-full flex-col gap-4'
    : 'card bg-base-100 flex h-full flex-col gap-4 rounded-3xl p-6';

  if (compact) {
    const entries = [0, 1, 2].map(resolve).filter(Boolean);
    return (
      <div className={wrapperClass}>
        <div className='flex flex-wrap gap-2'>
          {entries.length === 0 && <span className='text-base-content/70 text-sm'>未连接咖啡机</span>}
          {entries.map(entry => (
            <span key={`${entry.kind}-${entry.id}`} className={`hoyi-pill-control ${isCurrentEntry(entry) ? 'bg-primary text-primary-content' : 'bg-base-content/8'}`}>
              {entry.profile.label}
              {entry.kind === 'draft' ? ' · 未同步' : ''}
            </span>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={wrapperClass}>
      <div className='flex items-baseline justify-between gap-2'>
        <span className='text-base font-semibold tracking-tight'>萃取方案</span>
        <a href='/profiles' className='bg-base-content/5 text-base-content/80 hover:bg-base-content/10 hover:text-base-content shrink-0 rounded-full px-3 py-1.5 text-xs font-medium'>
          全部方案 ›
        </a>
      </div>
      <div className='grid min-h-0 flex-1 grid-cols-3 gap-3 sm:gap-4'>
        {[0, 1, 2].map(i => {
          const entry = resolve(i);
          return (
            <div key={PRESET_LETTERS[i]} className='min-w-0'>
              <SlotCard
                index={i}
                entry={entry}
                isCurrent={isCurrentEntry(entry)}
                offline={offline}
                onOpen={() => setPickerSlot(i)}
              />
            </div>
          );
        })}
      </div>
      <div className='text-base-content/75 text-center text-xs' role='status'>
        {message ||
          (offline
            ? '未连接咖啡机：点 A/B/C 任一位选择方案，可选方案未同步不能萃取'
            : '点 A/B/C 任一位选择方案，选后设为当前')}
      </div>
      {pickerSlot !== null && (
        <div
          className='fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4'
          role='dialog'
          aria-modal='true'
          aria-label={`为 ${PRESET_LETTERS[pickerSlot]} 位选择萃取方案`}
          onClick={() => setPickerSlot(null)}
        >
          <div
            className='bg-base-100 max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl p-4 sm:rounded-3xl'
            onClick={e => e.stopPropagation()}
          >
            <div className='mb-2 flex items-center justify-between'>
              <span className='text-base font-semibold'>
                {PRESET_LETTERS[pickerSlot]} 位选方案
              </span>
              <button type='button' aria-label='关闭' className='hoyi-pill-control cursor-pointer' onClick={() => setPickerSlot(null)}>
                ✕
              </button>
            </div>
            {profiles.length > 0 && (
              <>
                <div className='text-base-content/70 mt-2 mb-1 text-xs font-semibold'>机器方案</div>
                {profiles.map(profile => (
                  <PickerRow
                    key={profile.id}
                    profile={profile}
                    badge='机器'
                    isCurrent={profile.id === selectedProfileId}
                    onPick={() => pick({ kind: 'machine', id: profile.id, profile })}
                  />
                ))}
              </>
            )}
            {drafts.length > 0 && (
              <>
                <div className='text-base-content/70 mt-3 mb-1 text-xs font-semibold'>本地草稿（未同步）</div>
                {drafts.map(draft => (
                  <PickerRow
                    key={draft.draftId}
                    profile={draft.profile}
                    badge='未同步'
                    isCurrent={localCurrentId === draft.draftId}
                    onPick={() => pick({ kind: 'draft', id: draft.draftId, profile: draft.profile })}
                  />
                ))}
              </>
            )}
            {profiles.length === 0 && drafts.length === 0 && (
              <p className='text-base-content/75 py-6 text-center text-sm'>
                还没有可选方案。去方案页新建或用 AI 生成一个草稿。
                <a href='/profiles' className='text-primary ml-1 font-semibold'>去方案页 →</a>
              </p>
            )}
            {offline && profiles.length === 0 && drafts.length > 0 && (
              <p className='text-base-content/70 mt-2 text-center text-xs'>未连接咖啡机，只能选本地草稿；同步后才能萃取。</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

FavoriteProfilesCard.propTypes = {
  selectedProfileId: PropTypes.string,
  inCard: PropTypes.bool,
  compact: PropTypes.bool,
  localCurrent: PropTypes.object,
};
