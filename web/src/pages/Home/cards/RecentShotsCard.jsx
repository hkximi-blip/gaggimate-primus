import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { useSignalEffect } from '@preact/signals';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faMagnifyingGlassChart } from '@fortawesome/free-solid-svg-icons/faMagnifyingGlassChart';
import { faMugHot } from '@fortawesome/free-solid-svg-icons/faMugHot';
import { parseBinaryIndex, indexToShotList } from '../../ShotHistory/parseBinaryIndex.js';
import { ApiServiceContext } from '../../../services/ApiService.js';
import { cleanName } from '../../ShotAnalyzer/utils/formatting.js';
import {
  shotMetricSlotsSignal,
  clock24hSignal,
  recentShotCountSignal,
} from '../../../utils/dashboardManager.js';
import PropTypes from 'prop-types';
import { Trans, useLingui } from '@lingui/react/macro';
import { msg, t } from '@lingui/core/macro';
import { i18n } from '../../../i18n.js';
import { SkeletonBlock } from '../../../components/SkeletonBlock.jsx';

// Compares calendar dates, not raw milliseconds, so 11:59 PM yesterday
// correctly reads as "Yesterday" even if less than 24 h ago.
function getRelativeDayLabel(timestamp) {
  if (!timestamp || timestamp < 10000) return '';
  const d = new Date(timestamp * 1000);
  const today = new Date();
  const shotDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const todayDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diffDays = Math.round((todayDay - shotDay) / 86400000);
  if (diffDays === 0) return t`Today`;
  if (diffDays === 1) return t`Yesterday`;
  return d.toLocaleDateString([], { weekday: 'long' });
}

function formatShotDateTime(timestamp, hour12) {
  if (!timestamp || timestamp < 10000) return '';
  return new Date(timestamp * 1000).toLocaleString([], {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12,
  });
}

async function loadRecentShots(recentShotCount) {
  // Same binary format as index.bin, truncated server-side to the newest entries.
  const resp = await fetch(`/api/history/recent.bin?limit=${recentShotCount}`);
  if (!resp.ok) return [];
  const buf = await resp.arrayBuffer();
  return indexToShotList(parseBinaryIndex(buf)).slice(0, recentShotCount);
}

const METRIC_DEFS = {
  duration: {
    labelMsg: msg`Duration`,
    unit: 's',
    getValue: shot => (shot.duration != null ? (shot.duration / 1000).toFixed(1) : null),
  },
  weight: {
    labelMsg: msg`Weight`,
    unit: 'g',
    getValue: shot => (shot.volume != null ? shot.volume.toFixed(1) : null),
  },
  avgTemp: {
    labelMsg: msg`Temperature`,
    unit: '°C',
    getValue: shot => (shot.avgTemp != null ? shot.avgTemp.toFixed(1) : null),
  },
  maxPressure: {
    labelMsg: msg`Pressure`,
    unit: 'bar',
    getValue: shot => (shot.maxPressure != null ? shot.maxPressure.toFixed(1) : null),
  },
  avgFlow: {
    labelMsg: msg`Flow`,
    unit: 'ml/s',
    getValue: shot => (shot.avgFlow != null ? shot.avgFlow.toFixed(2) : null),
  },
};

function ShotMiniCard({ shot, slots }) {
  const { t } = useLingui();
  const analyzerUrl = `/analyzer/internal/${shot.id}`;
  const profileLabel = cleanName(shot.profile || t({ message: 'Unknown', context: 'profile' }));
  const dateLabel = formatShotDateTime(shot.timestamp, !clock24hSignal.value);

  return (
    <div className='bg-base-content/5 flex min-w-0 flex-row items-center gap-4 rounded-2xl p-4 sm:flex-col sm:items-stretch'>
      {/* Identity — left on mobile, top on sm+ */}
      <div className='flex min-w-0 flex-1 items-start gap-2'>
        <div className='min-w-0 flex-1'>
          <div className='text-base-content truncate text-sm font-semibold'>
            shot-{shot.id}
            <span className='text-base-content/75 ml-2 text-xs font-normal'>
              · {getRelativeDayLabel(shot.timestamp)}
            </span>
          </div>
          <div className='text-base-content/75 truncate text-xs'>{profileLabel}</div>
          {/* Date shown below profile on mobile only */}
          <div className='mt-1 sm:hidden'>
            <span className='text-base-content/75 text-xs italic'>{dateLabel}</span>
          </div>
        </div>
        <a
          href={analyzerUrl}
          className='text-base-content/70 hover:bg-base-content/5 hover:text-base-content -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xs transition-colors'
          aria-label={t`Open in Analyzer`}
          title={t`Open in Analyzer`}
        >
          <FontAwesomeIcon icon={faMagnifyingGlassChart} />
        </a>
      </div>

      {/* Metrics — right on mobile, below identity on sm+ */}
      <div className='flex shrink-0 gap-2 sm:mt-2'>
        {slots.map(slotId => {
          const def = METRIC_DEFS[slotId];
          const value = def ? def.getValue(shot) : null;
          return (
            <div key={slotId} className='min-w-0 flex-1 text-center'>
              <div className='flex items-baseline justify-center gap-2'>
                <span className='text-base-content text-sm font-semibold'>{value ?? '—'}</span>
                {value != null && def && (
                  <span className='text-base-content/70 text-xs'>
                    {def.unit}
                  </span>
                )}
              </div>
              <div className='text-base-content/75 text-xs font-semibold tracking-wider uppercase'>
                {def ? i18n._(def.labelMsg) : slotId}
              </div>
            </div>
          );
        })}
      </div>

      {/* Date shown below metrics on sm+ only */}
      <div className='mt-2 hidden sm:block'>
        <span className='text-base-content/75 text-xs italic'>{dateLabel}</span>
      </div>
    </div>
  );
}

ShotMiniCard.propTypes = {
  shot: PropTypes.object.isRequired,
  slots: PropTypes.arrayOf(PropTypes.string).isRequired,
};

function ShotMiniCardSkeleton({ slots }) {
  return (
    <div className='bg-base-content/5 flex min-w-0 flex-col gap-2 rounded-2xl p-4'>
      <SkeletonBlock className='h-2.5 w-3/4' />
      <SkeletonBlock className='h-2 w-1/2' />
      <div className='mt-2 flex gap-2'>
        {slots.map((_, i) => (
          <div key={i} className='flex flex-1 flex-col items-center gap-1'>
            <SkeletonBlock className='h-3.5 w-7' />
            <SkeletonBlock className='h-2 w-6' />
          </div>
        ))}
      </div>
      <SkeletonBlock className='h-2 w-3/5' />
    </div>
  );
}

ShotMiniCardSkeleton.propTypes = {
  slots: PropTypes.arrayOf(PropTypes.string).isRequired,
};

export function RecentShotsCard({ variant = 'list' }) {
  const apiService = useContext(ApiServiceContext);
  const [shots, setShots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const countMountedRef = useRef(false);
  const slots = shotMetricSlotsSignal.value;

  // Trigger a refresh once the firmware confirms a shot was actually
  // persisted to history. Brew-process state (isActive/isFinished) can go
  // inactive well before extended recording (BLE scale weight settling)
  // finishes writing the entry, so we listen for the explicit save event
  // instead of inferring timing from process state.
  useEffect(() => {
    if (!apiService) return;
    const listenerId = apiService.on('evt:history-shot-saved', () => {
      setRefreshKey(k => k + 1);
    });
    return () => apiService.off('evt:history-shot-saved', listenerId);
  }, [apiService]);

  // Trigger a refresh when the count setting changes.
  // Guarded so the initial mount-time subscribe call doesn't itself count as
  // a "change" and trigger a redundant fetch alongside the mount-time fetch
  // already performed by the useEffect below.
  useSignalEffect(() => {
    recentShotCountSignal.value; // subscribe to count changes
    if (countMountedRef.current) {
      setRefreshKey(k => k + 1);
    } else {
      countMountedRef.current = true;
    }
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    (async () => {
      try {
        const list = await loadRecentShots(variant === 'single' ? 1 : recentShotCountSignal.value);
        if (cancelled) return;
        setShots(list);
        setLoading(false);
      } catch {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refreshKey, variant]);

  if (loading) {
    return (
      <div className='card bg-base-100 flex h-full flex-col gap-4 rounded-3xl p-6'>
        <SkeletonBlock className='h-2 w-20' />
        <div className='grid grid-cols-1 gap-4 sm:[grid-template-columns:repeat(auto-fit,minmax(180px,1fr))]'>
          {Array.from({ length: recentShotCountSignal.value }).map((_, i) => (
            <ShotMiniCardSkeleton key={i} slots={slots} />
          ))}
        </div>
      </div>
    );
  }
  if (variant === 'single') {
    const shot = shots[0];
    return (
      <div className='card bg-base-100 flex h-full flex-col gap-4 rounded-3xl p-6'>
        <div className='text-base font-semibold tracking-tight'>
          <Trans>Recent Shots</Trans>
        </div>
        {shot ? (
          <div className='flex min-w-0 flex-1 flex-col justify-center gap-2'>
            {/* TODO: bean name is not in the history index; show placeholder. */}
            <div className='truncate text-lg font-semibold tracking-tight'>—</div>
            <div className='text-base-content/75 truncate text-base'>
              {cleanName(shot.profile || '—')}
            </div>
            <div className='text-lg' aria-label='rating'>
              {shot.rating != null ? '★'.repeat(Math.min(5, shot.rating)) : '—'}
            </div>
          </div>
        ) : (
          <div className='text-base-content/70 flex flex-1 flex-col items-center justify-center gap-3 py-3 text-center'>
            <FontAwesomeIcon icon={faMugHot} className='text-4xl' />
            <span className='text-base'>—</span>
          </div>
        )}
      </div>
    );
  }
  if (shots.length === 0) return null;

  return (
    <div className='card bg-base-100 flex flex-col gap-4 rounded-3xl p-6'>
      <div className='text-base font-semibold tracking-tight'>
        <Trans>Recent Shots</Trans>
      </div>
      <div className='grid grid-cols-1 gap-4 sm:[grid-template-columns:repeat(auto-fit,minmax(180px,1fr))]'>
        {shots.map(shot => (
          <ShotMiniCard key={shot.id} shot={shot} slots={slots} />
        ))}
      </div>
    </div>
  );
}

RecentShotsCard.propTypes = {
  variant: PropTypes.oneOf(['list', 'single']),
};
