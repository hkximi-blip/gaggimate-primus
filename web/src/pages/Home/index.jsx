import {
  Chart,
  LineController,
  TimeScale,
  LinearScale,
  PointElement,
  LineElement,
  Legend,
  Filler,
} from 'chart.js';
import 'chartjs-adapter-dayjs-4/dist/chartjs-adapter-dayjs-4.esm';
import { BrewConfirmHost } from './BrewConfirmHost.jsx';
import { perfSummary } from '../../utils/perfStore.js';
import { useDashboardState } from './useDashboardState.js';
import { useProfileList } from '../../services/hooks.js';
import { FavoriteProfilesCard } from './cards/FavoriteProfilesCard.jsx';
import { StatusStrip } from './cards/StatusStrip.jsx';
import { SixMetricsCard } from './cards/SixMetricsCard.jsx';
import { LiveChartCard } from './cards/LiveChartCard.jsx';
import { ControlCard, TareButton } from './cards/ControlCard.jsx';
import { PrimaryActionRow, StartPanel } from './cards/StartPanel.jsx';
import { DialCard } from './cards/DialCard.jsx';
import { ProfilePreviewCard } from './cards/ProfilePreviewCard.jsx';
import { getSelectedProfile, preinfusionSeconds } from './cards/profileUtils.js';
import { getLocalCurrentDraft } from '../ProfileList/draftsStore.js';
import { machine } from '../../services/ApiService.js';
import { AiAdviceCard } from '../../components/AiAdviceCard.jsx';
import { SelfTestPanel } from '../../components/SelfTestPanel.jsx';
import { useState } from 'preact/hooks';
import { localOneLineAdvice } from '../../services/localAdvice.js';
import { beanFreshness, loadBeansState } from '../Beans/beansStore.js';

Chart.register(LineController, TimeScale, LinearScale, PointElement, LineElement, Filler, Legend);

// V2 hybrid home. Standby answers "ready?": profile target-curve
// preview left, dial right, A/B/C + big start below. Navigation lives
// only in the left icon rail (no bottom tiles duplicating it).
// Extraction (isActive/isFinished) answers "how is this
// shot?": status strip, dial + six solid metrics, enlarged live chart
// and the control card. Same page, no route change; the dial and chart
// stay mounted across the switch. Display only: every value/handler
// reuses useDashboardState.

// Narrow screens: the primary action sticks to the bottom safe area
// (thumb reach, >=56px); the in-flow button returns at lg.
function StickyActionBar({ ds, withTare = false, always = false }) {
  return (
    <div className={`bg-base-200/90 fixed right-0 bottom-0 left-0 z-40 md:left-20 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur ${always ? '' : 'lg:hidden'}`}>
      <PrimaryActionRow ds={ds}>{withTare && <TareButton />}</PrimaryActionRow>
    </div>
  );
}

export function Home() {
  const [selfTestOpen, setSelfTestOpen] = useState(false);
  const ds = useDashboardState();
  const { profiles, loading: profilesLoading } = useProfileList();
  const profile = getSelectedProfile(profiles, ds.selectedProfileId);
  // Machine profile wins; the local-current draft only fills the
  // dashboard when no machine profile is loaded. While connected
  // and still loading, wait instead of flashing the local card.
  const localCurrent =
    profile || (machine.value.connected && profilesLoading) ? null : getLocalCurrentDraft();
  const preSec = preinfusionSeconds(profile);
  const extracting = ds.isActive || ds.isFinished;

  if (!extracting) {
    return (
      <div className='flex w-full flex-col gap-4 pb-28 lg:pb-4 lg:gap-3'>
        <BrewConfirmHost />
        <div className='grid shrink-0 grid-cols-1 gap-4 lg:h-[400px] lg:grid-cols-12'>
          <div className='order-2 hidden min-h-0 min-w-0 lg:order-1 lg:col-span-7 lg:block [&>*]:h-full'>
            <ProfilePreviewCard ds={ds} profile={profile} />
          </div>
          <div className='order-1 min-h-0 min-w-0 lg:order-2 lg:col-span-5 [&>*]:h-full'>
            <DialCard ds={ds} preinfusionSec={preSec} variant='standby' />
          </div>
        </div>
        <div className='grid shrink-0 grid-cols-1 gap-4 lg:min-h-56 lg:grid-cols-12'>
          <div className='min-w-0 lg:col-span-7 [&>*]:h-full'>
            <FavoriteProfilesCard selectedProfileId={ds.selectedProfileId} localCurrent={localCurrent} />
          </div>
          <div className='min-w-0 lg:col-span-5 [&>*]:h-full'>
            <StartPanel ds={ds} profile={profile} />
          </div>
        </div>
        <div className='flex shrink-0 items-center justify-between gap-2'>
          <a href='/settings/connection' className='link text-base-content/70 min-w-0 truncate text-sm'>
            机器能力：{perfSummary() || '未做性能测试'}
          </a>
          <button
            type='button'
            className='btn btn-ghost btn-sm min-h-11 rounded-full'
            onClick={() => setSelfTestOpen(true)}
          >
            开机一键测试
          </button>
        </div>
        {selfTestOpen && (
          <div
            className='fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center'
            role='dialog'
            aria-modal='true'
            aria-label='开机一键测试'
            onClick={() => setSelfTestOpen(false)}
          >
            <div
              className='bg-base-100 max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-3xl p-5 shadow-xl'
              onClick={e => e.stopPropagation()}
            >
              <div className='mb-2 flex justify-end'>
                <button
                  type='button'
                  className='btn btn-ghost btn-circle min-h-11 w-11'
                  aria-label='关闭开机测试'
                  onClick={() => setSelfTestOpen(false)}
                >
                  ✕
                </button>
              </div>
              <SelfTestPanel compact />
            </div>
          </div>
        )}
        <div className='max-h-36 shrink-0 overflow-y-auto lg:max-h-24'>
        <AiAdviceCard
          compact
          title='开萃前一句话'
          buttonLabel='AI 建议'
          feature='one-line'
          system='你是咖啡师。基于在用豆与养豆状态，只回一句话开萃建议（中文，40字内）。只用给出的数据。'
          guard={() => {
            const state = loadBeansState();
            return state.beans.some(b => b.id === state.activeId)
              ? null
              : '先在豆仓选一袋在用豆，再来要开萃建议（未调用云端，不耗额度）。';
          }}
          buildUser={() => {
            const state = loadBeansState();
            const bean = state.beans.find(b => b.id === state.activeId) ?? null;
            return JSON.stringify({ bean, fresh: bean ? beanFreshness(bean) : null, profile: profile?.label });
          }}
          localText={() => {
            const state = loadBeansState();
            const bean = state.beans.find(b => b.id === state.activeId) ?? null;
            return localOneLineAdvice({ bean, fresh: bean ? beanFreshness(bean) : null });
          }}
          hint='按在用豆与养豆状态给一句话；无 AI 时本地规则。'
        />
        </div>
        <StickyActionBar ds={ds} />
      </div>
    );
  }

  return (
    <div className='flex w-full flex-col gap-4 pb-28 lg:grid lg:h-full lg:min-h-0 lg:grid-cols-12 lg:grid-rows-[auto_minmax(0,1fr)_minmax(0,1.15fr)] lg:overflow-hidden'>
      <BrewConfirmHost />
      <div className='order-1 lg:col-span-12'>
        <StatusStrip ds={ds} />
      </div>
      <div className='order-2 min-h-0 min-w-0 lg:col-span-4 [&>*]:h-full'>
        <DialCard ds={ds} preinfusionSec={preSec} variant='extraction' />
      </div>
      <div className='order-4 min-h-0 min-w-0 lg:order-3 lg:col-span-8'>
        <SixMetricsCard ds={ds} />
      </div>
      <div className='order-3 min-h-0 min-w-0 lg:order-4 lg:col-span-7 [&>*]:h-full'>
        <LiveChartCard ds={ds} />
      </div>
      <div className='order-5 min-h-0 min-w-0 lg:col-span-5 [&>*]:h-full'>
        <ControlCard ds={ds} profile={profile} />
      </div>
      <StickyActionBar ds={ds} withTare always />
    </div>
  );
}
