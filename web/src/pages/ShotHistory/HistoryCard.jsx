import { useCallback, useState, useContext } from 'preact/hooks';
import { HistoryChart } from './HistoryChart.jsx';
import { downloadJson } from '../../utils/download.js';
import { firstDropSecFromSamples } from '../../utils/firstDrop.js';
import { ChannelBadge } from '../../components/ChannelBadge.jsx';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faFileExport } from '@fortawesome/free-solid-svg-icons/faFileExport';
import { faTrashCan } from '@fortawesome/free-solid-svg-icons/faTrashCan';
import { faUpload } from '@fortawesome/free-solid-svg-icons/faUpload';
import { faChevronLeft } from '@fortawesome/free-solid-svg-icons/faChevronLeft';
import { faMagnifyingGlassChart } from '@fortawesome/free-solid-svg-icons/faMagnifyingGlassChart';
import { faSeedling } from '@fortawesome/free-solid-svg-icons/faSeedling';
import { faEllipsis } from '@fortawesome/free-solid-svg-icons/faEllipsis';
import { faChevronRight } from '@fortawesome/free-solid-svg-icons/faChevronRight';
import { faDharmachakra } from '@fortawesome/free-solid-svg-icons/faDharmachakra';
import { faEdit } from '@fortawesome/free-solid-svg-icons/faEdit';
import ShotNotesCard from './ShotNotesCard.jsx';
import { AiAdviceCard } from '../../components/AiAdviceCard.jsx';
import { localShotDiagnosis } from '../../services/localAdvice.js';
import { FlavorWheelMark } from './FlavorWheel.jsx';
import { useConfirmAction } from '../../hooks/useConfirmAction.js';
import VisualizerUploadModal from '../../components/VisualizerUploadModal.jsx';
import { visualizerService } from '../../services/VisualizerService.js';
import { ApiServiceContext } from '../../services/ApiService.js';
import { useLingui } from '@lingui/react/macro';
import { round2, toExportShot } from './exportShot.js';
import { flavorMarkColors, flavorsOf, gradeOf } from './taste.js';

// TODO: i18n entries for the Chinese labels on this page.
// Detail pane of the history three-pane layout: title, four big
// metrics (extraction duration, final scale weight, dose ratio,
// water pumped; average pressure dropped per user as not
// important), curve, notes, actions. Few numbers, big and quiet.

function Metric({ label, value, unit, tone, divider, className = '' }) {
  return (
    <div
      className={`flex min-w-0 flex-col px-2 text-center ${divider ? 'border-base-content/15 border-l' : ''} ${className}`}
    >
      <p className='text-base-content/70 h-5 truncate text-[13px] leading-5 tracking-wide'>{label}</p>
      <p className={`num-solid mt-1.5 truncate text-3xl leading-none lg:text-4xl ${tone || ''}`}>
        {value}
        {unit && <span className='num-unit'> {unit}</span>}
      </p>
    </div>
  );
}

export default function HistoryCard({ shot, onDelete, onNotesChanged, onNotesLoaded, onBack }) {
  const { t } = useLingui();
  const apiService = useContext(ApiServiceContext);
  const [shotNotes, setShotNotes] = useState(shot.notes || null);
  const { armed: confirmDelete, armOrRun: confirmOrDelete } = useConfirmAction(4000);
  const [wheelSignal, setWheelSignal] = useState(0);
  const [editSignal, setEditSignal] = useState(0);
  const [narrowTab, setNarrowTab] = useState('curve');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showCurveDetail, setShowCurveDetail] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const date = new Date(shot.timestamp * 1000);
  const hasDate = date.getFullYear() > 1970;
  const formattedDate = hasDate
    ? `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}`
    : '无时间记录';

  const onExport = useCallback(() => {
    if (!shot.loaded) return;
    void downloadJson(toExportShot(shot, shotNotes), `shot-${shot.id}.json`);
  }, [shot, shotNotes]);

  const handleNotesLoaded = useCallback(
    notes => {
      setShotNotes(notes);
      if (onNotesLoaded) onNotesLoaded(notes);
    },
    [onNotesLoaded],
  );
  const handleNotesUpdate = useCallback(
    notes => {
      setShotNotes(notes);
      if (onNotesLoaded) onNotesLoaded(notes);
      if (onNotesChanged) onNotesChanged();
    },
    [onNotesChanged, onNotesLoaded],
  );

  const handleUpload = useCallback(
    async (username, password) => {
      setIsUploading(true);
      try {
        if (!visualizerService.validateShot(shot)) {
          throw new Error(t`Shot data is invalid or incomplete`);
        }
        let profileData = null;
        if (shot.profileId && apiService) {
          try {
            const profileResponse = await apiService.request({
              tp: 'req:profiles:load',
              id: shot.profileId,
            });
            if (profileResponse.profile) profileData = profileResponse.profile;
          } catch (error) {
            console.warn('Failed to fetch profile data:', error);
          }
        }
        await visualizerService.uploadShot(
          { ...shot, notes: shotNotes },
          username,
          password,
          profileData,
        );
        alert(t`Shot uploaded successfully to visualizer.coffee!`);
      } catch (error) {
        console.error('Upload failed:', error);
        alert(t`Upload failed: ${error.message}`);
        throw error;
      } finally {
        setIsUploading(false);
      }
    },
    [shot, shotNotes, apiService, t],
  );

  const canUpload = visualizerService.validateShot(shot);
  // Taste conclusion (grade + balance) lives with the flavor wheel
  // below (user 2026-12-30), not in the header notes strip.
  const tasteGrade = gradeOf(shotNotes, shot.rating);
  const balanceLabels = { bitter: '苦', balanced: '平衡', sour: '酸' };
  const samples = shot.loaded ? shot.samples || [] : [];
  // 首滴 capsule only when a scale recorded a sustained crossing.
  const firstDropSec = firstDropSecFromSamples(samples);
  const brewedByWeight = samples[0]?.systemInfo?.shotStartedVolumetric;

  // Dose ratio from notes (dose in/out); no dose recorded -> '—',
  // never estimated from an assumed dose.
  const doseIn = parseFloat(shotNotes?.doseIn);
  const doseOut = parseFloat(shotNotes?.doseOut) || shot.volume;
  const ratio =
    parseFloat(shotNotes?.ratio) > 0
      ? parseFloat(shotNotes.ratio)
      : doseIn > 0 && doseOut > 0
        ? doseOut / doseIn
        : null;

  // Water pumped from the recorded cumulative WP sample field
  // (last - first, ml); older logs without WP show '—' rather
  // than a flow-integrated estimate. Distinct from the final
  // scale weight, which is what landed in the cup.
  const wpSamples = samples.filter(s => Number.isFinite(s.wp));
  const waterPumped =
    wpSamples.length > 1 ? wpSamples[wpSamples.length - 1].wp - wpSamples[0].wp : null;

  return (
    <div className='history-enter flex min-w-0 flex-col gap-3 lg:h-full lg:min-h-0'>
      <div className='lg:hidden'>
        <button
          type='button'
          onClick={onBack}
          className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10'
        >
          <FontAwesomeIcon icon={faChevronLeft} className='h-3.5 w-3.5' />
          记录单
        </button>
      </div>

            {/* White header card like profiles: pale sage-green
          solid-numeral shot-id watermark, vertically centred,
          fully inside the card aligned to the 24px card padding
          (narrow 16px), opacity 10% so it stays a backdrop and
          never competes with the profile name (Gemini review
          2026-12-30; 6.75rem, narrow 4rem). Subline keeps date
          only (no #id duplicate); header pills only bean +
          brew-by mode, grade/flavors live in the notes strip
          below. */}
      <div className='card bg-base-100 relative shrink-0 overflow-hidden rounded-3xl px-5 py-3 lg:px-6'>
        <span
          aria-hidden='true'
          className='shot-id-watermark num-solid text-primary pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-[4rem] leading-none opacity-10 select-none sm:right-6 sm:text-[6.25rem]'
        >
          {shot.id}
        </span>
        <div className='relative flex items-center gap-4'>
          <div className='min-w-0 flex-1'>
            <div className='flex items-center gap-3'>
              <h3 className='min-w-0 text-2xl font-semibold tracking-tight break-words sm:text-3xl' title={shot.profile || '未知方案'}>
                {shot.profile || '未知方案'}
              </h3>
              {/* Edit sits inline with the profile name (Gemini
                  review) instead of floating at the notes-strip
                  foot; it signals ShotNotesCard to open its form. */}
              {shot.loaded && (
                <button
                  type='button'
                  onClick={() => setEditSignal(v => v + 1)}
                  className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 shrink-0'
                >
                  <FontAwesomeIcon icon={faEdit} className='h-3.5 w-3.5' />
                  编辑
                </button>
              )}
            </div>
            <p className='num-solid mt-1 text-sm opacity-80'>{formattedDate}</p>
            <div className='mt-2.5 flex flex-wrap items-center gap-1.5'>
              {shotNotes?.beanType ? (
                <span
                  className='hoyi-pill bg-primary/15 ring-primary/40 max-w-full min-w-0 font-semibold ring-1'
                  title={shotNotes.beanType}
                >
                  <FontAwesomeIcon icon={faSeedling} className='text-primary h-3 w-3 shrink-0' />
                  <span className='truncate'>{shotNotes.beanType}</span>
                </span>
              ) : (
                shotNotes && (
                  <span className='hoyi-pill text-base-content/70 border-base-content/20 border border-dashed bg-transparent'>
                    未记录豆子
                  </span>
                )
              )}
              {shotNotes?.grindSetting && (
                <span className='hoyi-pill bg-base-content/[0.03] text-base-content/70'>
                  研磨度 <span className='num-solid font-semibold'>{shotNotes.grindSetting}</span>
                </span>
              )}
              {shotNotes?.doseIn && (
                <span className='hoyi-pill bg-base-content/[0.03] text-base-content/70'>
                  粉量 <span className='num-solid font-semibold'>{shotNotes.doseIn} g</span>
                </span>
              )}
              {shot.loaded && samples.length > 0 && samples[0].systemInfo && (
                <span className='hoyi-pill bg-base-content/5'>
                  {brewedByWeight ? '按液重萃取' : '按时间萃取'}
                </span>
              )}
              {shot.incomplete && <span className='hoyi-pill text-data-temp'>未完成</span>}
            </div>
          </div>
        </div>
        {/* Notes live under the bean pill in the header (user layout
            2026-12-30); the flavor wheel takes the right column.
            Grade/balance/params/note text appear once, here. */}
        {shot.loaded && (
          <ShotNotesCard
            shot={shot}
            onNotesLoaded={handleNotesLoaded}
            onNotesUpdate={handleNotesUpdate}
            openWheelSignal={wheelSignal}
            openEditSignal={editSignal}
          />
        )}
      </div>

      {/* Narrow 2x2 gets a true cross: centre vertical + row
          horizontal meeting; desktop keeps three verticals. */}
      <dl className='card bg-base-100 grid shrink-0 grid-cols-2 rounded-3xl px-2 py-3 sm:grid-cols-4 lg:px-4'>
        <Metric label='萃取时长' value={(shot.duration / 1000).toFixed(1)} unit='s' />
        <Metric
          divider
          label='结束秤重'
          value={shot.volume > 0 ? round2(shot.volume) : '—'}
          unit='g'
          tone='text-data-weight'
        />
        <Metric
          label='粉液比'
          value={ratio ? <span className='tracking-[-0.1em]'>1:{Math.round(ratio)}</span> : '—'}
          className='border-base-content/15 max-sm:mt-3 max-sm:border-t max-sm:pt-3 sm:border-l'
        />
        <Metric
          divider
          label='出水量'
          value={waterPumped > 0 ? round2(waterPumped) : '—'}
          unit='ml'
          tone='text-data-flow'
          className='border-base-content/15 max-sm:mt-3 max-sm:border-t max-sm:pt-3'
        />
      </dl>

      {shot.loaded && (
        <AiAdviceCard
          title='萃取诊断'
          buttonLabel='AI 诊断'
          feature='shot-diagnosis'
          system='你是意式萃取诊断师。基于给出的记录指标与好喝程度与风味描述，用中文指出最可能的问题（至多3条）与下杯只改一个变量的调整建议。只用给出的数据，不编造；只建议不改参数。'
          buildUser={() => JSON.stringify({
            profile: shot.profile, bean: shotNotes?.beanType,
            durationSec: shot.duration / 1000, volume: shot.volume,
            ratio, doseIn: shotNotes?.doseIn, grind: shotNotes?.grindSetting,
            grade: tasteGrade?.label, balance: shotNotes?.balance,
            flavors: flavorsOf(shotNotes), note: shotNotes?.note,
          })}
          localText={() => localShotDiagnosis({
            durationSec: shot.duration / 1000, volume: shot.volume, ratio,
            grade: tasteGrade?.label, balance: shotNotes?.balance,
            flavors: flavorsOf(shotNotes),
          })}
          hint='按时长/液重/粉液比/好喝程度与风味描述诊断问题与下杯调整。无 AI 时本地规则，只建议不改参数。'
        />
      )}

      {/* Narrow screens switch curve/flavor with a segmented
          control instead of stacking into a long scroll (Gemini
          review); desktop keeps both side by side. */}
      {shot.loaded && (
        <div
          className='bg-base-content/5 flex shrink-0 rounded-full p-1 lg:hidden'
          role='group'
          aria-label='曲线与风味轮切换'
        >
          {[
            ['curve', '曲线'],
            ['flavor', '风味轮'],
          ].map(([key, label]) => (
            <button
              key={key}
              type='button'
              aria-pressed={narrowTab === key}
              onClick={() => setNarrowTab(key)}
              className={`min-h-11 flex-1 rounded-full text-sm transition-colors ${
                narrowTab === key
                  ? 'bg-base-content text-base-100 font-semibold'
                  : 'text-base-content/70'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Curve and notes side by side (user 2026-12-30): the curve
          was too long full-width, so it takes the left column with
          a shorter time axis and the notes sit on the right. */}
      <div className={`grid min-h-0 flex-1 gap-3 ${shot.loaded ? 'lg:grid-cols-[8fr_4fr]' : ''}`}>
        <div
          className={`card bg-base-100 min-h-0 min-w-0 flex-col gap-2 rounded-3xl p-4 lg:flex lg:p-5 ${
            narrowTab === 'curve' ? 'flex' : 'hidden'
          }`}
        >
          {/* One title only (user 2026-12-30): the old subtitle
              repeated the legend, so title, legend and the detail
              button share a single header row. */}
          <div className='flex shrink-0 flex-nowrap items-center gap-x-3 sm:gap-x-4'>
            <h4 className='shrink-0 text-base font-semibold tracking-tight sm:text-lg'>萃取曲线</h4>
            <span className='flex min-w-0 flex-1 flex-nowrap items-center gap-2 text-xs sm:gap-3 sm:text-[13px]'>
              <span className='flex items-center gap-1.5 whitespace-nowrap'>
                <span className='bg-data-pressure h-0.5 w-3 rounded-full sm:w-5' /> 压力（bar）
              </span>
              <span className='flex items-center gap-1.5 whitespace-nowrap'>
                <span className='bg-data-weight h-0.5 w-3 rounded-full sm:w-5' /> 液重（g）
              </span>
              {firstDropSec !== null && (
                <span
                  className='hoyi-pill shrink-0 px-2.5 py-1 text-xs font-semibold whitespace-nowrap'
                  style={{
                    color: '#b07d2b',
                    border: '1px solid rgba(176, 125, 43, 0.45)',
                    backgroundColor: 'rgba(176, 125, 43, 0.12)',
                  }}
                >
                  首滴 {firstDropSec.toFixed(1)}s
                </span>
              )}
              {shot.loaded && samples.length > 0 && (
                <button
                  type='button'
                  onClick={() => setShowCurveDetail(true)}
                  className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 ml-auto min-h-11 shrink-0 px-2.5 text-xs font-semibold sm:px-4 sm:text-[13px]'
                >
                  查看详情
                </button>
              )}
            </span>
          </div>
          {shot.loaded && samples.length > 0 && (
            <div className='flex shrink-0 flex-wrap gap-2'>
              <ChannelBadge samples={samples} />
            </div>
          )}
          {!shot.loaded ? (
            <div className='v2-preview-grid flex min-h-48 flex-1 items-center justify-center rounded-2xl'>
              <span className='hoyi-pill'>正在读取这一杯的曲线…</span>
            </div>
          ) : samples.length > 0 ? (
            <HistoryChart key={narrowTab} shot={shot} />
          ) : (
            <div className='v2-preview-grid flex min-h-48 flex-1 items-center justify-center rounded-2xl'>
              <span className='hoyi-pill'>这一杯没有曲线数据</span>
            </div>
          )}
        </div>

        {shot.loaded && (
          <div
            className={`card bg-base-100 min-h-0 min-w-0 flex-col rounded-3xl p-4 lg:flex lg:p-5 ${
              narrowTab === 'flavor' ? 'flex' : 'hidden'
            }`}
          >
            <h4 className='shrink-0 text-lg font-semibold tracking-tight'>风味轮</h4>
            {/* Wheel, hint and flavor pills are one group sunk to
                the card foot (justify-end): selected sectors sit
                in the top half, so sinking the group balances the
                dashed empty lower half. Selected count
                lives only in the wheel centre. Clicking opens the
                full picker owned by the notes strip. */}
            <div className='flex min-h-0 flex-1 flex-col items-center justify-end gap-2.5 pt-3 pb-1'>
              <button
                type='button'
                onClick={() => setWheelSignal(v => v + 1)}
                aria-label='风味轮，点击放大选择风味'
                title='点击放大选择风味'
                className='group focus-visible:ring-primary flex shrink-0 flex-col items-center rounded-3xl transition-transform duration-[240ms] ease-out hover:scale-[1.02] focus-visible:ring-2 focus-visible:outline-none active:scale-[0.99]'
              >
                {/* 312px box at desktop (ring ~286px, ~81% of the
                    card width): large enough to read as the card's
                    subject, small enough that wheel + hint + pills
                    leave balanced slack for true centring. */}
                <FlavorWheelMark
                  selected={flavorsOf(shotNotes)}
                  className='h-[17rem] w-[17rem] shrink-0 lg:h-[16rem] lg:w-[16rem]'
                />
                <span className='text-base-content/70 -mt-6 flex items-center gap-1 text-[13px] font-semibold tracking-wide'>
                  <FontAwesomeIcon
                    icon={faDharmachakra}
                    className='text-base-content/70 h-3.5 w-3.5'
                  />
                  点击放大选择
                </span>
              </button>
              <div className='grid max-h-24 w-full shrink-0 grid-cols-2 items-stretch justify-items-stretch gap-2 overflow-hidden'>
                {flavorsOf(shotNotes).length > 0 ? (
                  flavorsOf(shotNotes).map(flavor => {
                    const [outerColor, innerColor] = flavorMarkColors(flavor);
                    return (
                      <span
                        key={flavor}
                        className={`hoyi-pill justify-center px-2 py-1.5 text-center font-semibold ${flavorsOf(shotNotes).length % 2 === 1 && flavor === flavorsOf(shotNotes).at(-1) ? 'col-span-2' : ''}`}
                        style={{
                          backgroundColor: `${outerColor}59`,
                          border: `1px solid ${innerColor}`,
                        }}
                      >
                        <span
                          aria-hidden='true'
                          className='h-2 w-2 shrink-0 rounded-full'
                          style={{ backgroundColor: innerColor }}
                        />
                        {flavor}
                      </span>
                    );
                  })
                ) : (
                  <span className='text-base-content/70 col-span-2 text-center text-sm'>
                    还没选风味描述，点风味轮选一选
                  </span>
                )}
              </div>
            </div>
            {/* Taste conclusion with the wheel (user 2026-12-30):
                grade + balance sit under the flavors, filling the
                card foot instead of crowding the header strip. */}
            <div className='border-base-content/25 mt-3 flex w-full shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t pt-4'>
              {tasteGrade ? (
                <span
                  className={`hoyi-pill px-4 py-2 text-base font-semibold ${tasteGrade.className}`}
                >
                  {tasteGrade.label}
                </span>
              ) : (
                <span className='text-sm font-semibold'>未评好喝程度</span>
              )}
              {shotNotes?.balanceTaste && (
                <p className='hoyi-pill border-base-content/20 ml-auto border bg-transparent px-3.5 py-1.5'>
                  <span className='text-base-content/70 text-xs'>风味描述</span>
                  <span className='text-[15px] font-semibold'>
                    {balanceLabels[shotNotes.balanceTaste] ?? shotNotes.balanceTaste}
                  </span>
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Dual bottom buttons like profiles: export + open analysis,
          with upload/delete in the overflow menu so the curve keeps
          its height on one screen. */}
      <div className='border-base-content/10 mt-auto flex gap-2 border-t pt-3'>
        <button
          type='button'
          disabled={!shot.loaded}
          onClick={onExport}
          className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-14 flex-1 px-5 text-base disabled:opacity-40'
        >
          <FontAwesomeIcon icon={faFileExport} className='h-3.5 w-3.5' />
          导出这一杯
          <FontAwesomeIcon icon={faChevronRight} className='h-3.5 w-3.5' />
        </button>
        <a
          href={`/analyzer/internal/${shot.id}`}
          className='hoyi-pill-control v2-primary-btn min-h-14 flex-1 px-6 text-base'
        >
          <FontAwesomeIcon icon={faMagnifyingGlassChart} className='h-4 w-4' />
          打开分析 →
        </a>
        <details className='group relative'>
          <summary
            aria-label='这一杯更多操作'
            className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-14 cursor-pointer list-none px-4 [&::-webkit-details-marker]:hidden'
          >
            <FontAwesomeIcon icon={faEllipsis} className='h-4 w-4' />
            更多
          </summary>
          <div className='bg-base-100 border-base-content/10 absolute right-0 bottom-full z-20 mb-2 flex w-56 flex-col gap-1 rounded-3xl border p-2 shadow-lg'>
            <button
              type='button'
              disabled={!canUpload}
              onClick={() => setShowUploadModal(true)}
              className='hover:bg-base-content/5 flex min-h-11 items-center gap-2 rounded-2xl px-3 text-left text-sm disabled:opacity-40'
            >
              <FontAwesomeIcon icon={faUpload} className='h-3.5 w-3.5' />
              上传 Visualizer
            </button>
            <button
              type='button'
              onClick={() => confirmOrDelete(() => onDelete(shot.id))}
              className={`flex min-h-11 items-center gap-2 rounded-2xl px-3 text-left text-sm ${
                confirmDelete
                  ? 'bg-error text-error-content font-semibold'
                  : 'text-error hover:bg-base-content/5'
              }`}
            >
              <FontAwesomeIcon icon={faTrashCan} className='h-3.5 w-3.5' />
              {confirmDelete ? '确认删除这一杯' : '删除这一杯'}
            </button>
          </div>
        </details>
      </div>

      {showCurveDetail && (
        <div
          className='fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4'
          role='dialog'
          aria-modal='true'
          aria-label='萃取曲线详情'
          onClick={() => setShowCurveDetail(false)}
        >
          <div
            className='bg-base-100 max-h-[92dvh] w-full max-w-4xl overflow-y-auto rounded-3xl p-5 lg:p-6'
            onClick={e => e.stopPropagation()}
          >
            <div className='mb-3 flex flex-wrap items-center justify-between gap-2'>
              <h4 className='text-lg font-semibold tracking-tight'>萃取曲线</h4>
              <button
                type='button'
                onClick={() => setShowCurveDetail(false)}
                className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11'
              >
                关闭
              </button>
            </div>
            <div className='mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]'>
              <span className='flex items-center gap-1.5 whitespace-nowrap'>
                <span className='bg-data-pressure h-2 w-2 rounded-full' />
                压力 bar
              </span>
              <span className='flex items-center gap-1.5'>
                <span className='bg-base-content/70 h-2 w-2 rounded-full' />
                累计注水 ml
              </span>
              <span className='flex items-center gap-1.5'>
                <span className='bg-data-flow h-2 w-2 rounded-full' />
                秤读数 g
              </span>
              <span className='flex items-center gap-1.5'>
                <span className='bg-data-temp h-2 w-2 rounded-full' />
                温度 ℃
              </span>
              <span className='flex items-center gap-1.5'>
                <span className='h-2 w-2 rounded-full' style={{ backgroundColor: '#c97b4a' }} />
                出液重 g
              </span>
              {firstDropSec !== null && (
                <span
                  className='hoyi-pill px-2.5 py-1 text-xs font-semibold whitespace-nowrap'
                  style={{
                    color: '#b07d2b',
                    border: '1px solid rgba(176, 125, 43, 0.45)',
                    backgroundColor: 'rgba(176, 125, 43, 0.12)',
                  }}
                >
                  首滴 {firstDropSec.toFixed(1)}s
                </span>
              )}
            </div>
            <HistoryChart shot={shot} detail className='h-[52dvh] min-h-80' />
            <p className='text-base-content/70 mt-3 text-[13px]'>
              各项独立量程 · 本杯采样至{' '}
              {(samples.length ? samples[samples.length - 1].t / 1000 : shot.duration / 1000).toFixed(1)}{' '}
              s
            </p>
          </div>
        </div>
      )}

      <VisualizerUploadModal
        isOpen={showUploadModal}
        onClose={() => setShowUploadModal(false)}
        onUpload={handleUpload}
        isUploading={isUploading}
        shotInfo={{
          profile: shot.profile,
          timestamp: shot.timestamp,
          duration: shot.duration,
          volume: shot.volume,
        }}
      />
    </div>
  );
}
