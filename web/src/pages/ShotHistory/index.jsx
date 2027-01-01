import {
  Chart,
  LineController,
  TimeScale,
  LinearScale,
  PointElement,
  LineElement,
  Legend,
  Filler,
  CategoryScale,
} from 'chart.js';
import 'chartjs-adapter-dayjs-4/dist/chartjs-adapter-dayjs-4.esm';
Chart.register(LineController);
Chart.register(TimeScale);
Chart.register(LinearScale);
Chart.register(CategoryScale);
Chart.register(PointElement);
Chart.register(LineElement);
Chart.register(Filler);
Chart.register(Legend);

import { ApiServiceContext, machine } from '../../services/ApiService.js';
import { useCallback, useEffect, useRef, useState, useContext, useMemo } from 'preact/hooks';
import { computed } from '@preact/signals';
import { useLingui } from '@lingui/react/macro';
import HistoryCard from './HistoryCard.jsx';
import { parseBinaryShot } from './parseBinaryShot.js';
import { parseBinaryIndex, indexToShotList } from './parseBinaryIndex.js';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faSearch } from '@fortawesome/free-solid-svg-icons/faSearch';
import { faTrashCan } from '@fortawesome/free-solid-svg-icons/faTrashCan';
import { faFileExport } from '@fortawesome/free-solid-svg-icons/faFileExport';
import { faFilterCircleXmark } from '@fortawesome/free-solid-svg-icons/faFilterCircleXmark';
import { faChevronRight } from '@fortawesome/free-solid-svg-icons/faChevronRight';
import { faMugHot } from '@fortawesome/free-solid-svg-icons/faMugHot';
import { faEllipsis } from '@fortawesome/free-solid-svg-icons/faEllipsis';
import { faSeedling } from '@fortawesome/free-solid-svg-icons/faSeedling';
import { downloadJson } from '../../utils/download.js';
import { toExportShot, round2 } from './exportShot.js';
import ConfirmDeleteModal from './ConfirmDeleteModal.jsx';
import { safeStorage } from '../../utils/safeStorage.js';
import { TASTE_GRADES, gradeFromRating } from './taste.js';

// TODO: i18n entries for the Chinese labels on this page.
// Three-pane layout unified with beans/profiles: nav rail (app chrome)
// -> shot list column -> shot detail. Narrow screens collapse to the
// list, then a full-width detail with a back button.

const connected = computed(() => machine.value.connected);

// Delete-all runs on its own firmware task; give up waiting for its completion event after this long
const DELETE_ALL_TIMEOUT_MS = 5 * 60 * 1000;

const SORT_OPTIONS = [
  ['date-desc', '最新优先'],
  ['date-asc', '最早优先'],
  ['rating-desc', '最好喝优先'],
  ['rating-asc', '最难喝优先'],
  ['profile-asc', '方案 A-Z'],
  ['profile-desc', '方案 Z-A'],
  ['duration-desc', '时长最长'],
  ['duration-asc', '时长最短'],
  ['volume-desc', '液重最高'],
  ['volume-asc', '液重最低'],
  ['id-desc', '编号最大'],
  ['id-asc', '编号最小'],
];

function shotDate(shot) {
  return shot.timestamp >= 10000 ? new Date(shot.timestamp * 1000) : null;
}

function dayLabel(date) {
  if (!date) return '无时间记录';
  const now = new Date();
  const startOf = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(date)) / 86400000);
  if (diffDays === 0) return '今天';
  if (diffDays === 1) return '昨天';
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

function ShotRow({ shot, selected, onSelect }) {
  const date = shotDate(shot);
  const time = date
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
    : `#${shot.id}`;
  const bean = shot.notes?.beanType;
  return (
    <button
      type='button'
      onClick={() => onSelect(shot.id)}
      aria-current={selected || undefined}
      className={`box-border flex w-full max-w-full items-center gap-2.5 rounded-3xl px-2.5 py-1.5 text-left transition-colors sm:gap-3 ${
        selected ? 'bg-base-100 ring-primary ring-1' : 'hover:bg-base-100/60'
      }`}
    >
      {/* CUP block mirrors the profiles SEQ block: sage tint, small
          label top-left, big solid number bottom-right. */}
      <span
        aria-hidden='true'
        className='relative h-12 w-12 shrink-0 overflow-hidden rounded-2xl sm:w-14'
        style={{
          backgroundColor: 'color-mix(in srgb, #c9d8ba 38%, var(--color-base-100))',
          color: 'var(--color-base-content)',
        }}
      >
        <span className='absolute top-1.5 left-2 text-[10px] font-semibold tracking-widest opacity-70'>
          CUP
        </span>
        <span className='num-solid absolute right-1.5 -bottom-0.5 text-2xl leading-none opacity-70'>
          {shot.id}
        </span>
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block truncate font-semibold tracking-tight'>
          {shot.profile || '未知方案'}
        </span>
        <span className='mt-0.5 flex min-w-0 items-center gap-1.5 text-sm'>
          <span className='num-solid text-base-content/70 shrink-0'>{time}</span>
          <span className='text-base-content/70 shrink-0'>·</span>
          <FontAwesomeIcon icon={faSeedling} className={`text-base-content/70 h-3 w-3 shrink-0`} />
          {bean ? (
            <span className='min-w-0 font-semibold break-words'>{bean}</span>
          ) : (
            <span className='text-base-content/70 min-w-0 break-words'>未记录豆子</span>
          )}
        </span>
        <span className='mt-1 flex flex-wrap items-center gap-1.5'>
          {gradeFromRating(shot.rating) ? (
            <span className={`hoyi-pill font-semibold ${gradeFromRating(shot.rating).className}`}>
              {gradeFromRating(shot.rating).label}
            </span>
          ) : (
            <span className='hoyi-pill text-base-content/70'>未评好喝程度</span>
          )}
          {shot.incomplete && <span className='hoyi-pill text-data-temp'>未完成</span>}
        </span>
      </span>
      <span className='shrink-0 text-right'>
        <span className='num-solid block text-base'>
          {shot.volume > 0 ? round2(shot.volume) : '—'}
          <span className='num-unit'> g</span>
        </span>
        <span className='text-base-content/70 num-solid block text-[13px]'>
          {(shot.duration / 1000).toFixed(1)}
          <span className='num-unit'> s</span>
        </span>
      </span>
      <span className='hidden shrink-0 sm:block' aria-hidden='true'>
        <FontAwesomeIcon icon={faChevronRight} className='text-base-content/70 h-3.5 w-3.5' />
      </span>
    </button>
  );
}

function EmptyState({ filtered, onClear }) {
  return (
    <div className='card bg-base-100 flex flex-col items-center gap-4 rounded-3xl px-6 py-12 text-center'>
      <div className='border-base-content/20 flex h-20 w-20 items-center justify-center rounded-3xl border-2 border-dashed'>
        <FontAwesomeIcon icon={faMugHot} className='text-base-content/70 h-8 w-8' />
      </div>
      <div>
        <p className='text-lg font-semibold'>{filtered ? '没有匹配的记录' : '还没有萃取记录'}</p>
        <p className='text-base-content/70 mt-1 text-sm'>
          {filtered
            ? '换个关键词，或清除搜索与筛选再看看。'
            : '连接咖啡机萃取一杯后，曲线和好喝程度会出现在这里。'}
        </p>
      </div>
      <div className='flex flex-wrap justify-center gap-1.5' aria-hidden='true'>
        <span className='hoyi-pill'>曲线</span>
        <span className='hoyi-pill'>好喝程度</span>
        <span className='hoyi-pill'>备注</span>
      </div>
      {filtered && (
        <button
          type='button'
          className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10'
          onClick={onClear}
        >
          清除搜索与筛选
        </button>
      )}
    </div>
  );
}

export function ShotHistory() {
  const { t } = useLingui();
  const apiService = useContext(ApiServiceContext);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [retryingHistory, setRetryingHistory] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState('date');
  const [sortOrder, setSortOrder] = useState('desc');
  const [filterBy, setFilterBy] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState({ current: 0, total: 0 });
  const [deletingFiltered, setDeletingFiltered] = useState(false);
  const [deleteFilteredProgress, setDeleteFilteredProgress] = useState({ current: 0, total: 0 });
  const [showDeleteFilteredModal, setShowDeleteFilteredModal] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const moreMenuRef = useRef(null);
  const loadHistoryAbortRef = useRef(null);
  const bulkCancelRef = useRef(false);
  useEffect(
    () => () => {
      bulkCancelRef.current = true;
    },
    [],
  );
  // Overflow menu (delete entries live here, user 2026-12-30):
  // closes on outside tap or Esc.
  useEffect(() => {
    if (!showMoreMenu) return undefined;
    const onPointerDown = event => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target)) {
        setShowMoreMenu(false);
      }
    };
    const onKeyDown = event => {
      if (event.key === 'Escape') setShowMoreMenu(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showMoreMenu]);
  const loadHistory = async () => {
    setHistoryError('');
    // Abort any in-flight fetch to prevent request pileup on the ESP32.
    loadHistoryAbortRef.current?.abort();
    const controller = new AbortController();
    loadHistoryAbortRef.current = controller;

    try {
      // Fetch binary index instead of websocket request
      const response = await fetch('/api/history/index.bin', { signal: controller.signal });
      if (!response.ok) {
        if (response.status === 404) {
          // Index doesn't exist, show empty list with option to rebuild
          console.log('Shot index not found. You may need to rebuild it if shots exist.');
          setHistory([]);
          setLoading(false);
          return;
        }
        throw new Error(`HTTP ${response.status}`);
      }

      const arrayBuffer = await response.arrayBuffer();
      const indexData = parseBinaryIndex(arrayBuffer);
      const shotList = indexToShotList(indexData);

      // Bean names live in per-shot notes (not the index); cache the
      // ones already seen so list rows and bean search keep working.
      let beanCache = {};
      try {
        beanCache = JSON.parse(safeStorage.getItem('gaggimate.shotBeans.v1') || '{}');
      } catch {
        beanCache = {};
      }
      const withCachedBean = shot =>
        beanCache[shot.id] && !shot.notes?.beanType
          ? { ...shot, notes: { ...shot.notes, beanType: beanCache[shot.id] } }
          : shot;

      // Preserve loaded state and data from existing shots
      setHistory(prev => {
        const existingMap = new Map(prev.map(shot => [shot.id, shot]));
        return shotList.map(newShot => {
          const existing = existingMap.get(newShot.id);
          if (existing && existing.loaded) {
            // Preserve loaded data but update metadata from index
            return {
              ...existing,
              // Update metadata that might have changed (like rating and volume)
              rating: newShot.rating,
              volume: newShot.volume,
              incomplete: newShot.incomplete,
            };
          }
          return withCachedBean(newShot);
        });
      });
      setLoading(false);
    } catch (error) {
      if (error.name === 'AbortError') return; // Intentional abort, not an error.
      console.error('Failed to load shot history:', error);
      setHistory([]);
      setHistoryError('读取记录失败：未连接咖啡机或网络不通。');
      setLoading(false);
    }
  };
  useEffect(() => {
    if (connected.value) {
      loadHistory();
    }
    return () => loadHistoryAbortRef.current?.abort();
  }, [connected.value]);

  // Filtered and sorted history; the list column scrolls, so no pagination
  const filteredHistory = useMemo(() => {
    let filtered = [...history];
    if (searchTerm.trim()) {
      const search = searchTerm.toLowerCase().trim();
      filtered = filtered.filter(
        shot =>
          shot.profile?.toLowerCase().includes(search) ||
          shot.notes?.beanType?.toLowerCase().includes(search) ||
          shot.id.toString().includes(search),
      );
    }
    if (filterBy === 'unrated') filtered = filtered.filter(shot => !shot.rating);
    else if (filterBy !== 'all')
      filtered = filtered.filter(shot => gradeFromRating(shot.rating)?.key === filterBy);
    filtered.sort((a, b) => {
      let comparison = 0;
      switch (sortBy) {
        case 'rating':
          comparison = (a.rating || 0) - (b.rating || 0);
          break;
        case 'profile':
          comparison = (a.profile || '').localeCompare(b.profile || '');
          break;
        case 'duration':
          comparison = a.duration - b.duration;
          break;
        case 'volume':
          comparison = (a.volume || 0) - (b.volume || 0);
          break;
        case 'id':
          comparison = parseInt(a.id, 10) - parseInt(b.id, 10);
          break;
        case 'date':
        default:
          if (a.timestamp >= 10000 && b.timestamp >= 10000) comparison = a.timestamp - b.timestamp;
          else if (a.timestamp >= 10000) comparison = 1;
          else if (b.timestamp >= 10000) comparison = -1;
          else comparison = parseInt(a.id, 10) - parseInt(b.id, 10);
      }
      return sortOrder === 'desc' ? -comparison : comparison;
    });
    return filtered;
  }, [history, searchTerm, filterBy, sortBy, sortOrder]);

  const totalFilteredItems = filteredHistory.length;
  const historyCount = history.length;
  const todayCount = useMemo(
    () => history.filter(shot => dayLabel(shotDate(shot)) === '今天').length,
    [history],
  );
  const busy = deletingAll || deletingFiltered || exporting;
  const selected =
    filteredHistory.find(shot => shot.id === selectedId) || filteredHistory[0] || null;

  // Group by day only for date sorts; other sorts stay one flat list
  const groups = useMemo(() => {
    if (sortBy !== 'date') return [{ label: '全部记录', shots: filteredHistory }];
    const out = [];
    for (const shot of filteredHistory) {
      const label = dayLabel(shotDate(shot));
      if (out.length && out[out.length - 1].label === label) out[out.length - 1].shots.push(shot);
      else out.push({ label, shots: [shot] });
    }
    return out;
  }, [filteredHistory, sortBy]);

  const onDelete = useCallback(
    async id => {
      setLoading(true);
      try {
        const resp = await apiService.request({ tp: 'req:history:delete', id });
        if (resp?.error) throw new Error(resp.error);
      } catch (error) {
        console.error('Failed to delete shot:', error);
        alert(t`Could not delete shot ${id}. Please try again.`);
      }
      // Reload the index whatever happened so the list matches the device
      await loadHistory();
    },
    [apiService, t],
  );

  const onDeleteAll = useCallback(async () => {
    setDeletingAll(true);
    let listenerId;
    let timeoutId;
    // Listen before sending: a small history can finish before the ack arrives
    const finished = new Promise((resolve, reject) => {
      listenerId = apiService.on('evt:history-delete-all', resolve);
      timeoutId = setTimeout(
        () => reject(new Error('Delete all timed out')),
        DELETE_ALL_TIMEOUT_MS,
      );
    });
    finished.catch(() => {});
    try {
      const resp = await apiService.request({ tp: 'req:history:delete-all' });
      if (resp?.error) {
        alert(t`Could not delete history: ${resp.error}`);
      } else if (resp?.msg !== 'Delete started') {
        // Firmware without the async delete-all answers with neither msg nor error
        throw new Error('Delete all is not supported by this firmware');
      } else {
        const result = await finished;
        if (result.status !== 'completed') throw new Error('Delete all failed on the device');
        setSearchTerm('');
      }
    } catch (error) {
      console.error('Failed to delete shot history:', error);
      alert(t`Could not delete history. Please try again.`);
    } finally {
      clearTimeout(timeoutId);
      apiService.off('evt:history-delete-all', listenerId);
      setShowDeleteAllModal(false);
      // Reload on failure too: a failed run may still have removed shots
      await loadHistory();
      setDeletingAll(false);
    }
  }, [apiService, t]);

  // Notes load per selected shot; merge them back so the list row and
  // bean-name search see the bean without reloading every shot.
  const onNotesLoaded = useCallback((id, notes) => {
    try {
      const cache = JSON.parse(safeStorage.getItem('gaggimate.shotBeans.v1') || '{}');
      if (notes?.beanType) cache[id] = notes.beanType;
      else delete cache[id];
      safeStorage.setItem('gaggimate.shotBeans.v1', JSON.stringify(cache));
    } catch {
      // Cache is best-effort only.
    }
    setHistory(prev => {
      const target = prev.find(h => h.id === id);
      if (!target || target.notes?.beanType === notes?.beanType) return prev;
      return prev.map(h => (h.id === id ? { ...h, notes: { ...h.notes, ...notes } } : h));
    });
  }, []);

  const onNotesChanged = useCallback(async () => {
    // Reload the index to get updated ratings
    await loadHistory();
  }, []);

  // Loads one full shot (samples + notes) for export; null on failure so one bad file doesn't abort the run
  const loadFullShotForExport = useCallback(
    async meta => {
      try {
        let full = meta.loaded && meta.samples ? { ...meta } : null;
        if (!full) {
          // Pad ID to 6 digits with zeros to match backend filename format
          const paddedId = meta.id.padStart(6, '0');
          const resp = await fetch(`/api/history/${paddedId}.slog`);
          if (!resp.ok) return null;
          const buf = await resp.arrayBuffer();
          const parsed = parseBinaryShot(buf, meta.id);
          parsed.incomplete = meta.incomplete ?? parsed.incomplete;
          full = {
            ...meta,
            ...parsed,
            // Preserve index metadata over shot file data
            volume: meta.volume ?? parsed.volume,
            rating: meta.rating ?? parsed.rating,
            incomplete: meta.incomplete ?? parsed.incomplete,
          };
        }
        let notes = full.notes ?? null;
        try {
          const notesResp = await apiService.request({ tp: 'req:history:notes:get', id: meta.id });
          if (notesResp?.notes && Object.keys(notesResp.notes).length > 0) {
            notes =
              typeof notesResp.notes === 'string' ? JSON.parse(notesResp.notes) : notesResp.notes;
          }
        } catch {
          // Notes are optional — export the shot without them.
        }
        return toExportShot(full, notes);
      } catch {
        return null;
      }
    },
    [apiService],
  );

  const cancelBulk = useCallback(() => {
    bulkCancelRef.current = true;
  }, []);

  const onExportFiltered = useCallback(async () => {
    const targets = [...filteredHistory];
    if (targets.length === 0 || exporting || deletingAll || deletingFiltered) return;
    bulkCancelRef.current = false;
    setExporting(true);
    setExportProgress({ current: 0, total: targets.length });
    const exported = [];
    let failed = 0;
    // Sequential on purpose: parallel fetches pile up requests on the ESP32
    for (let i = 0; i < targets.length; i++) {
      if (bulkCancelRef.current) break;
      const shot = await loadFullShotForExport(targets[i]);
      if (bulkCancelRef.current) break;
      if (shot) exported.push(shot);
      else failed++;
      setExportProgress({ current: i + 1, total: targets.length });
    }
    const cancelled = bulkCancelRef.current;
    setExporting(false);
    setExportProgress({ current: 0, total: 0 });
    if (cancelled) return;
    if (exported.length === 0) {
      alert(t`Could not export any shots. Please try again.`);
      return;
    }
    const day = new Date().toISOString().slice(0, 10);
    void downloadJson(
      { exportedAt: new Date().toISOString(), count: exported.length, shots: exported },
      `shot-history-export-${day}.json`,
    );
    if (failed > 0) {
      alert(t`Exported ${exported.length} of ${targets.length} shots (${failed} failed).`);
    }
  }, [filteredHistory, exporting, deletingAll, deletingFiltered, loadFullShotForExport, t]);

  const onDeleteFiltered = useCallback(async () => {
    const targets = [...filteredHistory];
    if (targets.length === 0 || deletingFiltered || deletingAll || exporting) return;
    bulkCancelRef.current = false;
    setDeletingFiltered(true);
    setDeleteFilteredProgress({ current: 0, total: targets.length });
    const failedIds = [];
    // One short request per shot keeps each slice on the device's web task small and cancellable
    for (let i = 0; i < targets.length; i++) {
      if (bulkCancelRef.current) break;
      try {
        const resp = await apiService.request({ tp: 'req:history:delete', id: targets[i].id });
        if (resp?.error) failedIds.push(targets[i].id);
      } catch {
        failedIds.push(targets[i].id);
      }
      if (bulkCancelRef.current) break;
      setDeleteFilteredProgress({ current: i + 1, total: targets.length });
    }
    const cancelled = bulkCancelRef.current;
    setShowDeleteFilteredModal(false);
    setDeletingFiltered(false);
    setDeleteFilteredProgress({ current: 0, total: 0 });
    // Keep the search term after a cancel or failures so the remaining matches stay visible
    const completed = !cancelled && failedIds.length === 0;
    if (completed) {
      setSearchTerm('');
    }
    await loadHistory();
    if (cancelled) return;
    if (failedIds.length > 0) {
      const done = targets.length - failedIds.length;
      alert(t`Deleted ${done} of ${targets.length} shots. Failed: ${failedIds.join(', ')}`);
    }
  }, [filteredHistory, deletingFiltered, deletingAll, exporting, apiService, t]);

  const loadShot = useCallback(
    async id => {
      const target = history.find(h => h.id === id);
      if (!target || target.loaded) return;
      try {
        const paddedId = id.padStart(6, '0');
        const resp = await fetch(`/api/history/${paddedId}.slog`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const buf = await resp.arrayBuffer();
        const parsed = parseBinaryShot(buf, id);
        parsed.incomplete = (target?.incomplete ?? false) || parsed.incomplete;
        if (target?.notes) parsed.notes = target.notes;
        setHistory(prev =>
          prev.map(h =>
            h.id === id
              ? {
                  ...h,
                  ...parsed,
                  volume: h.volume ?? parsed.volume,
                  rating: h.rating ?? parsed.rating,
                  incomplete: h.incomplete ?? parsed.incomplete,
                  loaded: true,
                }
              : h,
          ),
        );
      } catch (e) {
        console.error('Failed loading shot', e);
      }
    },
    [history],
  );

  // Keep the detail loaded for the current selection
  useEffect(() => {
    if (selected && !selected.loaded) loadShot(selected.id);
  }, [selected?.id, selected?.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectShot = id => {
    setSelectedId(id);
    setMobileDetail(true);
  };

  if (loading && !connected.value) {
    // One honest state offline (no contradictory skeleton), with retry.
    return (
      <div className='card bg-base-100 mx-auto flex max-w-xl flex-col items-center gap-3 rounded-3xl px-6 py-12 text-center'>
        <p className='text-lg font-semibold tracking-tight'>未连接咖啡机</p>
        <p className='text-base-content/70 text-sm' role='status'>
          {historyError || '连接后会自动读取萃取记录，也可以现在重试。'}
        </p>
        <button
          type='button'
          className='hoyi-pill-control v2-primary-btn min-h-11 shrink-0 px-5 whitespace-nowrap'
          disabled={retryingHistory}
          onClick={async () => {
            setRetryingHistory(true);
            try {
              await loadHistory();
            } finally {
              setRetryingHistory(false);
            }
          }}
        >
          {retryingHistory ? '读取中…' : '重新读取记录'}
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div
        className='grid grid-cols-1 gap-4 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(300px,1fr)_2fr] lg:gap-6'
        aria-label='正在加载萃取历史'
      >
        <div className='flex flex-col gap-3'>
          <p className='hoyi-pill self-start' role='status'>
            正在读取萃取记录…
          </p>
          <div className='bg-base-content/10 h-8 w-40 rounded-full' />
          <div className='bg-base-content/10 h-11 rounded-full' />
          {[0, 1, 2, 3].map(i => (
            <div key={i} className='border-base-content/15 rounded-3xl border border-dashed p-4'>
              <div className='bg-base-content/10 h-4 w-2/3 rounded-full' />
              <div className='bg-base-content/10 mt-2 h-3 w-1/3 rounded-full' />
            </div>
          ))}
        </div>
        <div className='v2-preview-grid border-base-content/15 hidden items-center justify-center rounded-3xl border border-dashed lg:flex'>
          <span className='hoyi-pill'>正在读取萃取记录…</span>
        </div>
      </div>
    );
  }

  const filterPills = [
    ['all', `全部 ${historyCount}`],
    ...TASTE_GRADES.map(g => [g.key, g.label]),
    ['unrated', '未评好喝程度'],
  ];

  return (
    <>
      <div className='grid grid-cols-1 items-start gap-4 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(300px,1fr)_2fr] lg:items-stretch lg:gap-6'>
        <section
          aria-label='萃取记录'
          className={`min-w-0 flex-col gap-3 lg:h-full lg:min-h-0 ${
            mobileDetail && selected ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className='flex flex-wrap items-baseline gap-3 px-1'>
            <h2 className='text-2xl font-semibold tracking-tight'>萃取历史</h2>
            <p className='text-base-content/70 text-sm'>
              共 <span className='num-solid'>{historyCount}</span> 杯 · 今日{' '}
              <span className='num-solid'>{todayCount}</span> 杯
              {totalFilteredItems !== historyCount && (
                <>
                  {' '}
                  · 筛选 <span className='num-solid'>{totalFilteredItems}</span> 杯
                </>
              )}
            </p>
          </div>

          <label className='bg-base-100 border-base-content/10 flex min-h-12 items-center gap-2.5 rounded-full border px-5'>
            <FontAwesomeIcon
              icon={faSearch}
              className='text-base-content/70 h-3.5 w-3.5 shrink-0'
            />
            <input
              type='text'
              placeholder='搜索方案、豆子或编号…'
              aria-label='搜索萃取记录'
              value={searchTerm}
              onInput={e => setSearchTerm(e.currentTarget.value)}
              className='min-w-0 flex-1 bg-transparent text-base outline-none'
            />
          </label>

          <div className='fade-x-right flex [scrollbar-width:none] flex-nowrap items-center gap-2 overflow-x-auto px-1 pr-10 pb-1 [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden'>
            {filterPills.map(([value, label]) => (
              <button
                key={value}
                type='button'
                onClick={() => setFilterBy(value)}
                aria-pressed={filterBy === value}
                className={`hoyi-pill-control shrink-0 ${
                  filterBy === value
                    ? 'bg-base-content text-base-100 font-semibold'
                    : 'bg-base-content/5 hover:bg-base-content/10'
                }`}
              >
                {label}
              </button>
            ))}
            <span className='border-base-content/10 mx-0.5 border-l' aria-hidden='true' />
            <select
              aria-label='排序方式'
              value={`${sortBy}-${sortOrder}`}
              onChange={e => {
                const [newSortBy, newSortOrder] = e.currentTarget.value.split('-');
                setSortBy(newSortBy);
                setSortOrder(newSortOrder);
              }}
              className='hoyi-pill-control bg-base-content/5 max-w-32 shrink-0 cursor-pointer appearance-none px-3'
            >
              {SORT_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {exporting && (
            <div className='card bg-base-100 rounded-3xl p-4 text-center'>
              <p className='text-sm font-medium'>
                {exportProgress.total > 0
                  ? `正在导出第 ${exportProgress.current} / ${exportProgress.total} 杯…`
                  : '正在准备导出…'}
              </p>
              <progress
                className='progress progress-primary mt-2 w-full'
                value={exportProgress.total > 0 ? exportProgress.current : undefined}
                max={exportProgress.total > 0 ? exportProgress.total : undefined}
              />
              <button
                type='button'
                className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 mt-3'
                onClick={cancelBulk}
              >
                取消导出
              </button>
            </div>
          )}

          <div className='flex items-center gap-2 px-1'>
            <h3 className='text-lg font-semibold tracking-tight'>在机记录</h3>
          </div>

          {/* The record list is the only scroll owner: capped on
              narrow screens too, so the bottom half-row fades out
              (fade-y-bottom) instead of being hard-cut by the
              viewport edge. */}
          <div className='thin-scroll fade-y-bottom flex max-h-[55dvh] flex-col gap-1 overflow-y-auto px-1 pb-6 lg:max-h-none lg:min-h-0 lg:flex-1'>
            {groups.map(group => (
              <div key={group.label} className='flex flex-col gap-1'>
                <h4 className='text-base-content/70 flex items-baseline gap-2 px-1 pt-1.5 text-sm font-semibold tracking-tight'>
                  {group.label}
                  <span className='num-solid text-xs font-normal'>{group.shots.length} 杯</span>
                </h4>
                {group.shots.map(shot => (
                  <ShotRow
                    key={shot.id}
                    shot={shot}
                    selected={selected?.id === shot.id}
                    onSelect={selectShot}
                  />
                ))}
              </div>
            ))}
            {totalFilteredItems === 0 && (
              <EmptyState
                filtered={historyCount > 0}
                onClear={() => {
                  setSearchTerm('');
                  setFilterBy('all');
                }}
              />
            )}
          </div>

          {/* Sticky list footer with hairline top border (Gemini
              review): export/batch stay reachable while the
              record list scrolls above it. */}
          <div className='border-base-content/10 bg-base-100/85 sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t px-1 pt-3 pb-1 backdrop-blur'>
            <button
              type='button'
              disabled={totalFilteredItems === 0 || busy}
              onClick={onExportFiltered}
              className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 disabled:opacity-40'
            >
              <FontAwesomeIcon icon={faFileExport} className='h-3.5 w-3.5' />
              导出筛选
            </button>
            <span className='flex-grow' />
            {/* Delete entries tucked into 批量 (user 2026-12-30):
                删除筛选 next to a bare red trash can was too easy
                to confuse; each menu item now names its scope and
                count, and the confirm modal repeats the count.
                Named 批量, not 更多, so it never reads as the
                detail card's 更多 (single-shot scope) beside it. */}
            <div className='relative' ref={moreMenuRef}>
              <button
                type='button'
                aria-haspopup='menu'
                aria-expanded={showMoreMenu}
                aria-label='批量操作'
                onClick={() => setShowMoreMenu(v => !v)}
                className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11'
              >
                <FontAwesomeIcon icon={faEllipsis} className='h-3.5 w-3.5' />
                批量
              </button>
              {showMoreMenu && (
                <div
                  role='menu'
                  className='bg-base-100 border-base-content/10 absolute right-0 bottom-full z-20 mb-2 flex w-64 flex-col gap-1 rounded-3xl border p-2 shadow-lg'
                >
                  <button
                    type='button'
                    role='menuitem'
                    disabled={totalFilteredItems === 0 || busy}
                    onClick={() => {
                      setShowMoreMenu(false);
                      if (totalFilteredItems === historyCount) setShowDeleteAllModal(true);
                      else setShowDeleteFilteredModal(true);
                    }}
                    className='text-error hover:bg-base-content/5 flex min-h-11 items-center gap-2 rounded-2xl px-3 text-left text-sm disabled:opacity-40'
                  >
                    <FontAwesomeIcon icon={faFilterCircleXmark} className='h-3.5 w-3.5 shrink-0' />
                    删除筛选结果（{totalFilteredItems} 条）
                  </button>
                  <button
                    type='button'
                    role='menuitem'
                    disabled={historyCount === 0 || busy}
                    onClick={() => {
                      setShowMoreMenu(false);
                      setShowDeleteAllModal(true);
                    }}
                    className='text-error hover:bg-base-content/5 flex min-h-11 items-center gap-2 rounded-2xl px-3 text-left text-sm disabled:opacity-40'
                  >
                    <FontAwesomeIcon icon={faTrashCan} className='h-3.5 w-3.5 shrink-0' />
                    删除全部记录（{historyCount} 条）
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        <section
          aria-label='萃取详情'
          className={`min-w-0 lg:h-full lg:min-h-0 ${
            mobileDetail && selected ? 'block' : 'hidden lg:block'
          }`}
        >
          {selected ? (
            <HistoryCard
              key={selected.id}
              shot={selected}
              onDelete={onDelete}
              onNotesChanged={onNotesChanged}
              onNotesLoaded={notes => onNotesLoaded(selected.id, notes)}
              onBack={() => setMobileDetail(false)}
            />
          ) : (
            <div className='v2-preview-grid border-base-content/15 flex h-full min-h-64 items-center justify-center rounded-3xl border border-dashed'>
              <span className='hoyi-pill'>选择一杯记录查看曲线</span>
            </div>
          )}
        </section>
      </div>

      {showDeleteAllModal && (
        <ConfirmDeleteModal
          title='删除全部记录？'
          description={`将删除 ${historyCount} 条记录，此操作不可撤销。`}
          confirmLabel={`删除全部（${historyCount} 条）`}
          descriptionClassName='text-base-content/70 mb-6 text-sm'
          busy={deletingAll}
          onClose={() => setShowDeleteAllModal(false)}
          onConfirm={onDeleteAll}
        />
      )}

      {showDeleteFilteredModal && (
        <ConfirmDeleteModal
          title='删除筛选结果？'
          description={`将删除 ${totalFilteredItems} 条记录（当前搜索与筛选命中的全部记录），此操作不可撤销。`}
          confirmLabel={`删除 ${totalFilteredItems} 条`}
          busy={deletingFiltered}
          progress={deleteFilteredProgress}
          onClose={() => setShowDeleteFilteredModal(false)}
          onConfirm={onDeleteFiltered}
          onCancelBusy={cancelBulk}
        />
      )}
    </>
  );
}
