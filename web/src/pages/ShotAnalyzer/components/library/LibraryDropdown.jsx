import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faXmark } from '@fortawesome/free-solid-svg-icons/faXmark';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { libraryService } from '../../services/LibraryService';
import {
  cleanName,
  getShotIdentityKey,
  getShotStorageKey,
  isProfilePinned,
  isShotPinned,
} from '../../utils/analyzerUtils';
import { getAnalyzerTextButtonClasses } from '../analyzerControlStyles';
import { LibrarySection } from './LibrarySection';
import { doesProfileLabelMatchShot, doesProfileMatchProfile } from './libraryData';
import {
  getLibraryProfileDeleteKey,
  getProfileCompareBadgeNumber,
  getShotCompareBadgeNumber,
} from './libraryDisplay';

function getNextLibrarySortState(currentSort, key, order) {
  return {
    key,
    order: order || (currentSort.key === key && currentSort.order === 'desc' ? 'asc' : 'desc'),
  };
}

function getLibrarySectionVisibilityClass(activeSection, section) {
  return activeSection === section ? 'block lg:block' : 'hidden lg:block';
}

function LibraryMobileSectionTabs({ activeSection, onSectionChange }) {
  const getTabClassName = section =>
    `flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-all ${
      activeSection === section
        ? 'bg-base-100 text-base-content shadow-sm'
        : getAnalyzerTextButtonClasses({
            className: 'justify-center',
          })
    }`;

  return (
    <div className='px-4 pt-4 lg:hidden'>
      <div className='bg-base-200/60 flex items-center gap-1 rounded-lg p-1'>
        <button
          type='button'
          className={getTabClassName('shots')}
          onClick={() => onSectionChange('shots')}
        >
          <Trans>Shots</Trans>
        </button>
        <button
          type='button'
          className={getTabClassName('profiles')}
          onClick={() => onSectionChange('profiles')}
        >
          <Trans>Profiles</Trans>
        </button>
      </div>
    </div>
  );
}

export function LibraryDropdown({
  children,
  dropdownStyle,
  mobileActiveSection,
  onClose,
  onMobileSectionChange,
}) {
  return (
    <>
      <button
        type='button'
        className='fixed inset-0 cursor-pointer border-0 bg-black/20 p-0'
        style={{ zIndex: 40 }}
        onClick={onClose}
        aria-label={t`Close library`}
      />
      <div style={dropdownStyle}>
        <div className='library-panel-dropdown-surface app-card-surface animate-fade-in-down origin-top overflow-hidden rounded-b-xl [@media(max-width:767px)_and_(orientation:portrait)]:flex [@media(max-width:767px)_and_(orientation:portrait)]:max-h-[85dvh] [@media(max-width:767px)_and_(orientation:portrait)]:flex-col [@media(max-width:767px)_and_(orientation:portrait)]:rounded-3xl'>
          {/* Portrait narrow only (user 2026-12-31: 只改竖屏):
              header with a big close target; landscape/desktop keep
              the original panel with no header. */}
          <div className='hidden shrink-0 items-center justify-between gap-3 px-4 pt-3 [@media(max-width:767px)_and_(orientation:portrait)]:flex'>
            <span className='text-base font-semibold tracking-tight'>选择萃取 / 方案</span>
            <button
              type='button'
              onClick={onClose}
              aria-label={t`Close library`}
              className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 min-w-11 shrink-0 px-3 text-base font-semibold'
            >
              <FontAwesomeIcon icon={faXmark} className='h-4 w-4' />
              关闭
            </button>
          </div>
          <LibraryMobileSectionTabs
            activeSection={mobileActiveSection}
            onSectionChange={onMobileSectionChange}
          />
          <div className='max-h-[75vh] overflow-y-auto overscroll-contain lg:max-h-none lg:overflow-hidden [@media(max-width:767px)_and_(orientation:portrait)]:max-h-none [@media(max-width:767px)_and_(orientation:portrait)]:min-h-0 [@media(max-width:767px)_and_(orientation:portrait)]:flex-1'>
            <div className='grid grid-cols-1 gap-x-4 gap-y-4 p-4 lg:grid-cols-2 lg:gap-x-1.5'>
              {children}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export function LibraryShotsPanelSection({
  compareMode,
  comparePendingKeys,
  compareSecondaryShotKey,
  compareSelectedCount,
  compareSelectionKeys,
  desktopSectionHeight,
  getEffectiveShotPinBucketKey,
  getPinnedShotBucketKey,
  getShotPinDisabledReason,
  handleDelete,
  handleExport,
  handleShotPinToggle,
  handleShotRowAction,
  loading,
  mobileActiveSection,
  normalizedCurrentProfileName,
  onCompareShotToggle,
  pinnedShotsByProfile,
  primaryDisplayProfile,
  primaryDisplayShot,
  refreshLibraries,
  setShotsPinnedFirst,
  setShotsSearch,
  setShotsSort,
  setShotsSourceFilter,
  shots,
  shotsPinnedFirst,
  shotsSearch,
  shotsSort,
  shotsSourceFilter,
}) {
  const handleExportAllShots = () => {
    if (shots.length === 0) return;
    const count = shots.length;
    if (
      confirm(
        t`Do you really want to export all ${count} filtered shots? (Shots are downloaded individually, one after the other.)`,
      )
    ) {
      for (let i = 0; i < shots.length; i++)
        setTimeout(() => handleExport(shots[i], true), i * 300);
    }
  };

  const handleDeleteAllShots = async () => {
    const count = shots.length;
    if (
      confirm(t`WARNING: Do you really want to IRREVOCABLY delete all ${count} filtered shots?`)
    ) {
      for (const shot of shots) {
        await libraryService.deleteShot(getShotStorageKey(shot), shot.source);
      }
      refreshLibraries();
    }
  };

  return (
    <div className={getLibrarySectionVisibilityClass(mobileActiveSection, 'shots')}>
      <LibrarySection
        title={t`Shots`}
        items={shots}
        isShot={true}
        compareMode={compareMode}
        sectionHeight={desktopSectionHeight}
        searchValue={shotsSearch}
        sortKey={shotsSort.key}
        sortOrder={shotsSort.order}
        sourceFilter={shotsSourceFilter}
        onSearchChange={setShotsSearch}
        onSortChange={(key, order) => setShotsSort(getNextLibrarySortState(shotsSort, key, order))}
        onSourceFilterChange={setShotsSourceFilter}
        onLoad={handleShotRowAction}
        onExport={item => handleExport(item, true)}
        onDelete={handleDelete}
        compareSelectedCount={compareSelectedCount}
        compareSelectionKeys={compareSelectionKeys}
        comparePendingKeys={comparePendingKeys}
        compareReferenceKey={primaryDisplayShot ? getShotIdentityKey(primaryDisplayShot) : ''}
        getCompareBadgeNumber={item =>
          getShotCompareBadgeNumber({
            compareMode,
            item,
            primaryDisplayShot,
            compareSecondaryShotKey,
          })
        }
        onCompareToggle={onCompareShotToggle}
        isLoading={loading}
        onExportAll={handleExportAllShots}
        onDeleteAll={handleDeleteAllShots}
        getMatchStatus={item =>
          primaryDisplayProfile &&
          cleanName(item.profile || '').toLowerCase() === normalizedCurrentProfileName
        }
        getActiveStatus={item =>
          primaryDisplayShot &&
          getShotIdentityKey(item) === getShotIdentityKey(primaryDisplayShot) &&
          item.source === primaryDisplayShot.source
        }
        getPinStatus={item =>
          shotsPinnedFirst
            ? Boolean(getPinnedShotBucketKey(item))
            : isShotPinned(item, getEffectiveShotPinBucketKey(item), pinnedShotsByProfile)
        }
        getPinDisabledReason={getShotPinDisabledReason}
        pinnedFirstEnabled={shotsPinnedFirst}
        onPinnedFirstToggle={() => setShotsPinnedFirst(value => !value)}
        onPinToggle={handleShotPinToggle}
      />
    </div>
  );
}

export function LibraryProfilesPanelSection({
  compareMode,
  desktopSectionHeight,
  getProfilePinDisabledReason,
  handleDelete,
  handleExport,
  handleLibraryProfileStatsOpen,
  handleProfilePinToggle,
  handleProfileRowAction,
  loading,
  mobileActiveSection,
  normalizedCompareSecondaryProfileName,
  pinnedProfiles,
  primaryDisplayProfile,
  primaryDisplayProfileName,
  primaryDisplayShot,
  profiles,
  profilesPinnedFirst,
  profilesSearch,
  profilesSort,
  profilesSourceFilter,
  refreshLibraries,
  secondaryDisplayProfile,
  secondaryDisplayProfileName,
  secondaryDisplayShot,
  setProfilesPinnedFirst,
  setProfilesSearch,
  setProfilesSort,
  setProfilesSourceFilter,
}) {
  const handleExportAllProfiles = () => {
    if (profiles.length === 0) return;
    const count = profiles.length;
    if (
      confirm(
        t`Do you really want to export all ${count} filtered profiles? (Profiles are downloaded individually, one after the other.)`,
      )
    ) {
      for (let i = 0; i < profiles.length; i++)
        setTimeout(() => handleExport(profiles[i], false), i * 300);
    }
  };

  const handleDeleteAllProfiles = async () => {
    const count = profiles.length;
    if (
      confirm(t`WARNING: Do you really want to IRREVOCABLY delete all ${count} filtered profiles?`)
    ) {
      for (const profile of profiles) {
        await libraryService.deleteProfile(getLibraryProfileDeleteKey(profile), profile.source);
      }
      refreshLibraries();
    }
  };

  return (
    <div className={getLibrarySectionVisibilityClass(mobileActiveSection, 'profiles')}>
      <LibrarySection
        title={t`Profiles`}
        items={profiles}
        isShot={false}
        compareMode={compareMode}
        sectionHeight={desktopSectionHeight}
        searchValue={profilesSearch}
        sortKey={profilesSort.key}
        sortOrder={profilesSort.order}
        sourceFilter={profilesSourceFilter}
        onSearchChange={setProfilesSearch}
        onSortChange={(key, order) =>
          setProfilesSort(getNextLibrarySortState(profilesSort, key, order))
        }
        onSourceFilterChange={setProfilesSourceFilter}
        onLoad={handleProfileRowAction}
        onShowStats={handleLibraryProfileStatsOpen}
        onExport={item => handleExport(item, false)}
        onDelete={handleDelete}
        isLoading={loading}
        onExportAll={handleExportAllProfiles}
        onDeleteAll={handleDeleteAllProfiles}
        getMatchStatus={item =>
          primaryDisplayShot && doesProfileLabelMatchShot(item, primaryDisplayShot)
        }
        getCompareStatus={item =>
          Boolean(
            secondaryDisplayProfileName &&
              normalizedCompareSecondaryProfileName &&
              normalizedCompareSecondaryProfileName !== 'no profile loaded' &&
              doesProfileLabelMatchShot(item, secondaryDisplayShot),
          )
        }
        getCompareBadgeNumber={item =>
          getProfileCompareBadgeNumber({
            compareMode,
            item,
            primaryDisplayProfile,
            primaryDisplayProfileName,
            secondaryDisplayProfile,
            secondaryDisplayProfileName,
          })
        }
        getActiveStatus={item =>
          primaryDisplayProfile &&
          doesProfileMatchProfile(item, primaryDisplayProfile, primaryDisplayProfileName)
        }
        getPinStatus={item => isProfilePinned(item, pinnedProfiles)}
        getPinDisabledReason={getProfilePinDisabledReason}
        pinnedFirstEnabled={profilesPinnedFirst}
        onPinnedFirstToggle={() => setProfilesPinnedFirst(value => !value)}
        onPinToggle={handleProfilePinToggle}
      />
    </div>
  );
}
