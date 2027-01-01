import { useState, useEffect, useRef, useContext, useCallback } from 'preact/hooks';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faPlay } from '@fortawesome/free-solid-svg-icons/faPlay';
import { Trans, useLingui } from '@lingui/react/macro';
// Main StatisticsView orchestrator: wires hooks, toolbar, summary cards, and the detail section panel
import { ApiServiceContext } from '../../../../services/ApiService';
import { libraryService } from '../../../ShotAnalyzer/services/LibraryService';
import {
  ANALYZER_DB_KEYS,
  loadFromStorage,
  saveToStorage,
  normalizeCompareTargetDisplayMode,
  getPinnedProfiles,
  getPinnedShotsByProfile,
  toggleProfilePin,
  toggleShotPin,
} from '../../../ShotAnalyzer/utils/analyzerUtils';
import { StatisticsToolbar } from '../StatisticsToolbar';
import { SummaryCards } from '../SummaryCards';
import { AiAdviceCard } from '../../../../components/AiAdviceCard.jsx';
import { localStatsInsight } from '../../../../services/localAdvice.js';
import { normalizeStatisticsSourceSelection } from '../../utils/statisticsRoute';
import { STATISTICS_PANEL_CLASS } from './constants';
import {
  getInitialProfileName,
  getStatisticsSelectionHint,
  isStatisticsHotkeyBlockedTarget,
  getStatisticsFallbackSource,
  normalizeStatisticsDetailSection,
} from './helpers';
import {
  useStatisticsMetadataState,
  useStatisticsSelectionModel,
  useStatisticsSelectionSync,
  useStatisticsRunExecution,
  useStatisticsResultViewState,
} from './hooks';
import { StatisticsDetailSectionPanel } from './StatisticsDetailSection';

export function StatisticsView({ initialContext }) {
  const { t } = useLingui();
  const apiService = useContext(ApiServiceContext);
  const initialProfileName = getInitialProfileName(initialContext);

  const [shotSource, setShotSource] = useState(() =>
    normalizeStatisticsSourceSelection(
      initialContext?.shotSource || initialContext?.source,
      'gaggimate',
    ),
  );
  const [profileSource, setProfileSource] = useState(() =>
    normalizeStatisticsSourceSelection(
      initialContext?.profileSource || initialContext?.source,
      'gaggimate',
    ),
  );

  const [mode, setMode] = useState(() => (initialProfileName ? 'profile' : 'all'));

  const [selectedProfileNames, setSelectedProfileNames] = useState(() =>
    initialProfileName ? [initialProfileName] : [],
  );
  const [selectedShotKeys, setSelectedShotKeys] = useState([]);
  const [query, setQuery] = useState('');
  const [dateFromLocal, setDateFromLocal] = useState('');
  const [dateToLocal, setDateToLocal] = useState('');
  const [dateBasisMode, setDateBasisMode] = useState('auto');

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [runRequest, setRunRequest] = useState(null);
  const [preparingRun, setPreparingRun] = useState(false);
  const [statisticsDetailSection, setStatisticsDetailSection] = useState(
    () => normalizeStatisticsDetailSection(initialContext?.preferredDetailSection) || 'metrics',
  );
  const [compareTargetDisplayMode, setCompareTargetDisplayMode] = useState(() =>
    normalizeCompareTargetDisplayMode(
      loadFromStorage(ANALYZER_DB_KEYS.COMPARE_TARGET_DISPLAY_MODE),
    ),
  );
  const [pinnedProfiles, setPinnedProfiles] = useState(() => getPinnedProfiles());
  const [pinnedShotsByProfile, setPinnedShotsByProfile] = useState(() => getPinnedShotsByProfile());

  const analyzeLoadIdRef = useRef(0);
  const prepareRunIdRef = useRef(0);
  const entriesRef = useRef(null);
  const initializedDetailSectionRunIdRef = useRef(null);

  useEffect(() => {
    saveToStorage(
      ANALYZER_DB_KEYS.COMPARE_TARGET_DISPLAY_MODE,
      normalizeCompareTargetDisplayMode(compareTargetDisplayMode),
    );
  }, [compareTargetDisplayMode]);

  const {
    rawShotCandidates,
    rawProfiles,
    metadataLoading,
    metadataLoaded,
    metadataError,
    rawShotKeyOrder,
    shotKeyToCanonicalProfile,
    availableProfiles,
  } = useStatisticsMetadataState({
    apiService,
    shotSource,
    profileSource,
    initialProfileName,
    setSelectedProfileNames,
    setSelectedShotKeys,
  });

  const handleProfilePinToggle = item => {
    const result = toggleProfilePin(item?.id || item?.primary || item);
    if (!result.changed) return;
    setPinnedProfiles(result.pinnedProfiles);
  };

  const handleShotPinToggle = item => {
    const result = toggleShotPin(item?.id || item?.shotMeta, item?.pinBucketKey || '');
    if (!result.changed) return;
    setPinnedShotsByProfile(result.pinnedShotsByProfile);
  };
  const {
    dateBasisWarningState,
    candidateFilterState,
    hasBaseParseErrors,
    selectionScopeShotKeySet,
    visibleProfileIdSet,
    byProfileEligibleShotKeys,
    byProfileEligibleShotKeySet,
    profileSelectionItems,
    shotSelectionItems,
    displayedProfileSelection,
    dateInputPreviewRange,
    handleProfileSelectionChange,
    handleByProfileShotSelectionChange,
    handleShotSelectionChange,
    handleByShotsProfileSelectionChange,
  } = useStatisticsSelectionModel({
    rawShotCandidates,
    availableProfiles,
    rawShotKeyOrder,
    shotKeyToCanonicalProfile,
    pinnedProfiles,
    pinnedShotsByProfile,
    mode,
    selectedProfileNames,
    setSelectedProfileNames,
    selectedShotKeys,
    setSelectedShotKeys,
    query,
    dateFromLocal,
    dateToLocal,
    dateBasisMode,
  });

  useStatisticsSelectionSync({
    mode,
    metadataLoaded,
    hasBaseParseErrors,
    visibleProfileIdSet,
    shotSource,
    profileSource,
    selectedProfileNames,
    byProfileEligibleShotKeys,
    byProfileEligibleShotKeySet,
    selectionScopeShotKeySet,
    setSelectedProfileNames,
    setSelectedShotKeys,
  });

  useStatisticsRunExecution({
    runRequest,
    analyzeLoadIdRef,
    entriesRef,
    setLoading,
    setError,
    setResult,
    setProgress,
  });

  const isSelectionMissing =
    (mode === 'profile' && selectedProfileNames.length === 0) ||
    (mode === 'shots' && selectedShotKeys.length === 0);
  const selectionHint = getStatisticsSelectionHint({
    mode,
    selectedProfileNames,
    selectedShotKeys,
  });
  const canRunStatistics =
    !loading &&
    !preparingRun &&
    !metadataLoading &&
    !metadataError &&
    candidateFilterState.parseErrors.length === 0 &&
    !isSelectionMissing;
  // Presentation gate only: with zero candidates a run can only
  // produce an empty result, so both run entries show disabled
  // with the reason instead of inviting a pointless click.
  // handleGo / run logic are untouched.
  const hasNoCandidates = metadataLoaded && candidateFilterState.count === 0;

  const handleGo = useCallback(
    ({ preferredDetailSection = null } = {}) => {
      if (!canRunStatistics) {
        return;
      }

      const prepareRunId = ++prepareRunIdRef.current;
      const nextRunId = `${Date.now()}-${prepareRunId}`;
      const fallbackSource = getStatisticsFallbackSource(profileSource);
      const shotSnapshot = [...candidateFilterState.filteredShots];
      const profileSnapshot = [...rawProfiles];
      const orderedShotKeysSnapshot = [...selectedShotKeys];
      setPreparingRun(true);

      async function prepareRunRequest() {
        try {
          let fallbackProfiles = [];
          if (fallbackSource) {
            try {
              fallbackProfiles = await libraryService.getAllProfiles(fallbackSource);
            } catch {
              fallbackProfiles = [];
            }
          }

          if (prepareRunIdRef.current !== prepareRunId) return;

          setRunRequest({
            id: nextRunId,
            shots: shotSnapshot,
            profiles: profileSnapshot,
            fallbackProfiles: Array.isArray(fallbackProfiles) ? fallbackProfiles : [],
            orderedShotKeys: orderedShotKeysSnapshot,
            dateBasisMode,
            mode,
            preferredDetailSection:
              normalizeStatisticsDetailSection(preferredDetailSection) || null,
          });
        } finally {
          if (prepareRunIdRef.current === prepareRunId) {
            setPreparingRun(false);
          }
        }
      }

      prepareRunRequest();
    },
    [
      canRunStatistics,
      profileSource,
      candidateFilterState.filteredShots,
      rawProfiles,
      selectedShotKeys,
      dateBasisMode,
      mode,
    ],
  );

  useEffect(() => {
    const handleKeyDown = event => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isStatisticsHotkeyBlockedTarget(event.target)) return;

      const key = String(event.key || '').toLowerCase();
      if (key === 'enter') {
        event.preventDefault();
        handleGo();
        return;
      }

      if (key === 'c') {
        event.preventDefault();
        handleGo({ preferredDetailSection: 'compare' });
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleGo]);

  const handleClearFilters = () => {
    setSelectedProfileNames([]);
    setSelectedShotKeys([]);
    setDateFromLocal('');
    setDateToLocal('');
    setQuery('');
    setDateBasisMode('auto');
  };

  const {
    hasProfileGroupStatistics,
    hasPhaseStatistics,
    hasMetricStatistics,
    hasTrendStatistics,
    resolvedStatisticsDetailSection,
    statisticsCompareEntries,
    shouldHidePhaseExitReasons,
    builtShotCount,
    builtProfileCount,
    builtDateRange,
    shouldShowEmptyStatisticsState,
  } = useStatisticsResultViewState({
    result,
    runRequest,
    statisticsDetailSection,
    setStatisticsDetailSection,
    initializedDetailSectionRunIdRef,
    entriesRef,
    preparingRun,
    loading,
    error,
    metadataError,
  });

  const statisticsDetailSectionPanel = (
    <StatisticsDetailSectionPanel
      chartRunKey={runRequest?.id || 'idle'}
      compareEntries={statisticsCompareEntries}
      compareTargetDisplayMode={compareTargetDisplayMode}
      onCompareTargetDisplayModeChange={setCompareTargetDisplayMode}
      hasMetricStatistics={hasMetricStatistics}
      hasTrendStatistics={hasTrendStatistics}
      hasPhaseStatistics={hasPhaseStatistics}
      hasProfileGroupStatistics={hasProfileGroupStatistics}
      resolvedStatisticsDetailSection={resolvedStatisticsDetailSection}
      result={result}
      setStatisticsDetailSection={setStatisticsDetailSection}
      hidePhaseExitReasons={shouldHidePhaseExitReasons}
    />
  );

  const progressCurrent = progress.current;
  const progressTotal = progress.total;

  return (
    <div
      className={
        shouldShowEmptyStatisticsState ? 'flex min-h-0 flex-1 flex-col gap-5' : 'space-y-5'
      }
    >
      <div
        className='app-card-surface relative z-[80] shrink-0 rounded-xl lg:sticky lg:top-0'
        data-statistics-toolbar-shell
      >
        <div className='px-1.5 py-1.5 sm:px-2 sm:py-2'>
          <StatisticsToolbar
            shotSource={shotSource}
            onShotSourceChange={setShotSource}
            profileSource={profileSource}
            onProfileSourceChange={setProfileSource}
            mode={mode}
            onModeChange={setMode}
            onGo={handleGo}
            startLoading={preparingRun}
            loading={loading}
            metadataLoading={metadataLoading}
            canGo={canRunStatistics && !hasNoCandidates}
            profileSelectionItems={profileSelectionItems}
            selectedProfileNames={displayedProfileSelection}
            onSelectedProfileNamesChange={
              mode === 'shots' ? handleByShotsProfileSelectionChange : handleProfileSelectionChange
            }
            onProfilePinToggle={handleProfilePinToggle}
            shotSelectionItems={shotSelectionItems}
            selectedShotKeys={selectedShotKeys}
            onSelectedShotKeysChange={
              mode === 'profile' ? handleByProfileShotSelectionChange : handleShotSelectionChange
            }
            onShotPinToggle={handleShotPinToggle}
            query={query}
            onQueryChange={setQuery}
            dateFromLocal={dateFromLocal}
            dateFromPreviewLocal={dateInputPreviewRange.fromLocal}
            onDateFromChange={setDateFromLocal}
            dateToLocal={dateToLocal}
            dateToPreviewLocal={dateInputPreviewRange.toLocal}
            onDateToChange={setDateToLocal}
            dateBasisMode={dateBasisMode}
            onDateBasisModeChange={setDateBasisMode}
            showDateBasisWarning={dateBasisWarningState.showDateBasisWarning}
            dateBasisWarningMessage={dateBasisWarningState.dateBasisWarningMessage}
            candidateCount={metadataLoading ? null : candidateFilterState.count}
            parseErrors={candidateFilterState.parseErrors}
            parseWarnings={candidateFilterState.parseWarnings}
            onClearFilters={handleClearFilters}
            metadataError={metadataError}
            selectionHint={selectionHint}
            hasBuiltStatistics={Boolean(result)}
            builtShotCount={builtShotCount}
            builtProfileCount={builtProfileCount}
            builtDateRangeStartMs={builtDateRange.startMs}
            builtDateRangeEndMs={builtDateRange.endMs}
          />
        </div>
      </div>

      {loading && (
        <div className={`${STATISTICS_PANEL_CLASS} p-6 text-center`}>
          <div className='mb-2 text-sm font-semibold opacity-70'>
            {progress.total > 0
              ? t`Analyzing shot ${progressCurrent} of ${progressTotal}...`
              : t`Preparing statistics...`}
          </div>
          {progress.total > 0 ? (
            <progress
              className='progress progress-primary w-full max-w-xs'
              value={progress.current}
              max={progress.total}
            />
          ) : (
            <progress className='progress progress-primary w-full max-w-xs' />
          )}
        </div>
      )}

      {error && (
        <div className='bg-error/10 border-error/20 rounded-lg border p-4 text-center'>
          <p className='text-error text-sm'>{error}</p>
        </div>
      )}

      {!error && metadataError && (
        <div className='bg-warning/10 border-warning/20 rounded-lg border p-4 text-center'>
          <p className='text-warning text-sm'>{metadataError}</p>
        </div>
      )}

      {!loading && result && (
        <div className='space-y-5'>
          <SummaryCards summary={result.summary} />
          {result.summary.totalShots > 0 && (
            <AiAdviceCard
              title='趋势洞察'
              buttonLabel='AI 洞察'
              feature='stats-insight'
              system='你是咖啡萃取数据分析师。只基于给出的本地统计汇总与方案分组计数，用中文总结趋势与可执行建议（至多5条）。没有评价数据就不要编造好喝率或豆子优劣；只建议不改参数。'
              buildUser={() => JSON.stringify({
                summary: result.summary,
                profileGroups: (result.profileGroups ?? []).slice(0, 10),
              }).slice(0, 4000)}
              localText={() => localStatsInsight(result.summary)}
              hint='基于当前统计汇总（杯数/时长/液重/温度/方案分组）总结，不编造未统计的评价。'
            />
          )}

          {statisticsDetailSectionPanel}

          {result.summary.totalShots === 0 && (
            <div className={`${STATISTICS_PANEL_CLASS} p-8 text-center`}>
              <p className='text-base-content/70 text-sm'>
                <Trans>No shots found for the selected filters.</Trans>
              </p>
            </div>
          )}
        </div>
      )}

      {shouldShowEmptyStatisticsState && (
        <div className='app-card-surface flex min-h-0 w-full flex-1 flex-col rounded-xl px-6 py-8 text-center sm:px-8'>
          {/* Optical centre ~46%: unequal flex spacers share the
              leftover height, no fixed min-height. */}
          <div aria-hidden='true' className='min-h-0' style={{ flexGrow: 0.92, flexBasis: 0 }} />
          <div className='mx-auto flex w-full max-w-md shrink-0 flex-col items-center'>
            {/* Faint wireframe preview of the result (four summary
                cards + dashed trend), same empty-state language as
                beans/profiles. Decorative only. */}
            <div aria-hidden='true' className='w-full opacity-60'>
              <div className='grid grid-cols-4 gap-2'>
                {[0, 1, 2, 3].map(i => (
                  <div
                    key={i}
                    className='border-base-content/12 bg-base-content/[0.02] flex h-14 flex-col justify-center gap-1.5 rounded-xl border px-2.5'
                  >
                    <span className='bg-base-content/10 h-1.5 w-3/5 rounded-full' />
                    <span className='bg-base-content/15 h-2.5 w-4/5 rounded-full' />
                  </div>
                ))}
              </div>
              <div className='border-base-content/12 bg-base-content/[0.02] mt-2 rounded-xl border px-3 py-2'>
                <svg viewBox='0 0 320 56' className='h-14 w-full' role='presentation'>
                  <line x1='4' y1='50' x2='316' y2='50' stroke='currentColor' strokeWidth='1' className='text-base-content/15' />
                  <line x1='4' y1='28' x2='316' y2='28' stroke='currentColor' strokeWidth='1' strokeDasharray='2 5' className='text-base-content/10' />
                  <polyline
                    points='8,42 52,34 96,38 140,24 184,29 228,16 272,21 312,10'
                    fill='none'
                    stroke='currentColor'
                    strokeWidth='1.5'
                    strokeDasharray='5 4'
                    strokeLinecap='round'
                    className='text-base-content/30'
                  />
                </svg>
              </div>
            </div>
            <h3 className='text-base-content mt-6 text-lg font-semibold tracking-tight'>
              <Trans>No Statistics Built Yet</Trans>
            </h3>
            <p className='text-base-content/70 mt-1.5 text-sm [text-wrap:balance]'>
              选择范围后，生成汇总与趋势。
            </p>
            <button
              type='button'
              className='btn btn-primary mt-5 min-h-11 rounded-full px-6'
              onClick={() => handleGo()}
              disabled={!canRunStatistics || hasNoCandidates}
              aria-describedby={hasNoCandidates ? 'statistics-empty-no-candidates' : undefined}
            >
              <FontAwesomeIcon icon={faPlay} aria-hidden='true' />
              生成统计
            </button>
            {hasNoCandidates && (
              <p id='statistics-empty-no-candidates' className='text-base-content/70 mt-2.5 text-xs'>
                暂无候选记录，调整统计范围后再生成。
              </p>
            )}
            <div className='statistics-keyboard-hints border-base-content/10 mt-7 w-full border-t pt-4'>
              <div className='text-base-content/60 flex flex-wrap items-center justify-center gap-3 text-[11px]'>
                <span>
                  <span className='bg-base-content/8 border-base-content/10 mr-1.5 inline-flex min-w-10 items-center justify-center rounded-md border px-1.5 py-0.5 font-semibold'>
                    <Trans context='keyboard key'>Enter</Trans>
                  </span>{' '}
                  <Trans context='keyboard shortcut action'>Build</Trans>
                </span>
                <span>
                  <span className='bg-base-content/8 border-base-content/10 mr-1.5 inline-flex min-w-6 items-center justify-center rounded-md border px-1.5 py-0.5 font-semibold'>
                    C
                  </span>{' '}
                  <Trans>Build and show Shot Charts</Trans>
                </span>
              </div>
            </div>
          </div>
          <div aria-hidden='true' className='min-h-0' style={{ flexGrow: 1.08, flexBasis: 0 }} />
        </div>
      )}
    </div>
  );
}
