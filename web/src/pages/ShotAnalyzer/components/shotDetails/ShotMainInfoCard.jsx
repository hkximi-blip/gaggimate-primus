import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { msg, plural, t } from '@lingui/core/macro';
import { i18n } from '../../../../i18n.js';
import { faCircleNotch } from '@fortawesome/free-solid-svg-icons/faCircleNotch';
import { faEye } from '@fortawesome/free-solid-svg-icons/faEye';
import { cleanName } from '../../utils/analyzerUtils';
import { SourceMarker } from '../SourceMarker';
import { getAnalyzerShotDisplayName, getShotDateTimeLabel } from '../useShotNotesState';
import { ShotSummaryMetricsRow } from './ShotMetricCards';
import { TASTE_GRADES, gradeOf } from '../../../ShotHistory/taste.js';
import { detectFirstDropSec } from '../../../../utils/firstDrop.js';
import { ChannelBadge } from '../../../../components/ChannelBadge.jsx';

const WEEKDAY_LABELS = [
  msg`Sunday`,
  msg`Monday`,
  msg`Tuesday`,
  msg`Wednesday`,
  msg`Thursday`,
  msg`Friday`,
  msg`Saturday`,
];

function getRelativeDayLabel(timestamp) {
  if (!timestamp) return '';
  const now = new Date();
  const shotDate = new Date(timestamp * 1000);

  // Check if same calendar date
  const isSameDate =
    now.getFullYear() === shotDate.getFullYear() &&
    now.getMonth() === shotDate.getMonth() &&
    now.getDate() === shotDate.getDate();
  if (isSameDate) {
    return shotDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  // Check if yesterday
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const isYesterday =
    yesterday.getFullYear() === shotDate.getFullYear() &&
    yesterday.getMonth() === shotDate.getMonth() &&
    yesterday.getDate() === shotDate.getDate();
  if (isYesterday) return t`Yesterday`;

  // Approximate day diff for remaining cases
  const diffDays = Math.floor((now - shotDate) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return '';

  if (diffDays <= 6) return i18n._(WEEKDAY_LABELS[shotDate.getDay()]);

  if (diffDays <= 13) return t`Last week`;

  const diffWeeks = Math.floor(diffDays / 7);
  if (diffWeeks <= 4) return plural(diffWeeks, { one: '# week ago', other: '# weeks ago' });

  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return plural(diffMonths, { one: '# month ago', other: '# months ago' });

  const diffYears = Math.floor(diffDays / 365);
  if (diffYears < 2) return t`1 year ago`;
  return plural(diffYears, { one: '# year ago', other: '# years ago' });
}

// Four taste grades, same as history (很好喝/好喝/难喝/很难喝);
// storage stays notes.rating 5/4/2/1 plus notes.tasteGrade sync.
function RatingControl({ notes, onChange }) {
  const current = gradeOf(notes);
  return (
    <div className='flex min-h-8 flex-wrap items-center justify-center gap-1.5 lg:min-h-7 xl:min-h-8'>
      {TASTE_GRADES.map(grade => (
        <button
          key={grade.key}
          type='button'
          aria-pressed={current?.key === grade.key}
          className={`hoyi-pill max-lg:min-h-7 max-lg:px-2.5 max-lg:py-1 transition-opacity ${
            current?.key === grade.key ? grade.className : 'bg-base-200/70 text-base-content/70'
          }`}
          onClick={() => onChange(grade.rating)}
        >
          {grade.label}
        </button>
      ))}
    </div>
  );
}

export function ShotMainInfoCard({
  entry,
  isCompare = false,
  notes,
  loading = false,
  onRatingChange = () => {},
  showSummaryMetrics = true,
  className = '',
}) {
  const shotLabel = getAnalyzerShotDisplayName(entry?.shot, entry?.shotName || entry?.label);
  const shotProfileLabel = cleanName(entry?.shot?.profile || '');
  const profileLabel = cleanName(
    shotProfileLabel || entry?.profileName || entry?.profile?.label || '-',
  );
  const dateLabel = getShotDateTimeLabel(entry?.shot?.timestamp);
  const compareAccentColor = entry?.accentColor || 'var(--color-primary)';
  const compareAccentStrength = Number.isFinite(Number(entry?.accentStrength))
    ? Number(entry.accentStrength)
    : 1;
  const compareSolidAccent =
    compareAccentStrength >= 1
      ? compareAccentColor
      : `color-mix(in srgb, ${compareAccentColor} ${Math.round(compareAccentStrength * 100)}%, transparent)`;
  const compareCardStyle = isCompare
    ? {
        '--shot-details-accent-color': compareAccentColor,
        '--shot-details-statusbar-surface': compareSolidAccent,
      }
    : undefined;
  const displayClass = className || 'flex';

  return (
    <div
      className={`app-card-surface min-w-0 flex-col rounded-xl p-3 lg:p-2.5 xl:p-3 ${displayClass}`}
      style={compareCardStyle}
    >
      <div className='flex min-w-0 items-start gap-2'>
        <div className='min-w-0 flex-1'>
          <div className='text-base-content truncate text-sm font-semibold'>
            {shotLabel}
            <span className='text-base-content/45 ml-1.5 text-xs font-normal'>
              · {getRelativeDayLabel(entry?.shot?.timestamp)}
            </span>
          </div>
          <div className='text-base-content/60 hidden truncate text-xs lg:block'>{profileLabel}</div>
        </div>
        <div className='flex shrink-0 items-center gap-2'>
          {loading ? (
            <FontAwesomeIcon icon={faCircleNotch} spin className='text-base-content/35 text-xs' />
          ) : null}
          {entry?.shot?.source === 'temp' ? (
            <FontAwesomeIcon icon={faEye} className='text-base-content/45 text-xs' />
          ) : (
            <SourceMarker source={entry?.shot?.source} variant='library' />
          )}
        </div>
      </div>

      {showSummaryMetrics ? (
        <ShotSummaryMetricsRow
          total={entry?.results?.total}
          firstDropSec={detectFirstDropSec(
            (entry?.shot?.samples || [])
              .map(s => ({
                x: (s?.t || 0) / 1000,
                y: Number(s?.v ?? s?.w ?? s?.weight ?? s?.m),
              }))
              .filter(p => Number.isFinite(p.y)),
          )}
        />
      ) : null}

      <div className='mt-2 flex justify-center'>
        <ChannelBadge samples={entry?.shot?.samples || []} />
      </div>

      <div className='mt-2 flex justify-center lg:mt-3'>
        <RatingControl notes={notes} onChange={onRatingChange} />
      </div>

      <div className='mt-3 hidden items-center justify-between lg:flex'>
        <span className='text-base-content/45 text-xs italic'>{dateLabel}</span>
        <span className='text-base-content/45 text-xs italic'>
          <span
            style={
              entry?.results?.completionTone === 'warning'
                ? { color: 'var(--analyzer-warning-orange)' }
                : undefined
            }
          >
            {entry?.results?.completionLabel || entry?.results?.brewModeLabel}
          </span>
        </span>
      </div>
    </div>
  );
}
