import { useLocation, useRoute } from 'preact-iso';
import { useCallback, useEffect, useState, useContext } from 'preact/hooks';
import {
  CategoryScale,
  Chart,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  TimeScale,
} from 'chart.js';
import { ProfileTypeSelection } from './ProfileTypeSelection.jsx';
import { StandardProfileForm } from './StandardProfileForm.jsx';
import { ApiServiceContext, machine } from '../../services/ApiService.js';
import { useProfileList } from '../../services/hooks.js';
import { computed } from '@preact/signals';
import { Spinner } from '../../components/Spinner.jsx';
import { ExtendedProfileForm } from './ExtendedProfileForm.jsx';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  findDraft,
  removeDraft,
  stripMachineFields,
  upsertDraft,
} from '../ProfileList/draftsStore.js';
import { downloadJson } from '../../utils/download.js';
import { validateProfile, validationSummary } from './profileValidation.js';

Chart.register(
  LineController,
  TimeScale,
  LinearScale,
  CategoryScale,
  PointElement,
  LineElement,
  Filler,
  Legend,
);

const connected = computed(() => machine.value.connected);
// Offline (draft/new/preview) capability is unknown, not absent: pressure/flow
// pump modes must stay editable. Only a connected machine that reports no
// pressure support hides them.
const pressureAvailable = computed(
  () => !machine.value.connected || !!machine.value.capabilities.pressure,
);

export function ProfileEdit() {
  const { t } = useLingui();
  const apiService = useContext(ApiServiceContext);
  const { invalidate: invalidateProfiles } = useProfileList();
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { params } = useRoute();
  const [data, setData] = useState(null);
  const [saveError, setSaveError] = useState('');
  const [focusPhase, setFocusPhase] = useState(null);
  const isDraft = typeof params.id === 'string' && params.id.startsWith('draft-');
  const isNew = params.id === 'new';
  useEffect(() => {
    async function fetchData() {
      if (isDraft) {
        // Local drafts open offline; editing never waits for the machine.
        const draft = findDraft(params.id);
        setData(draft ? { ...draft.profile } : null);
        setLoading(false);
      } else if (params.id === 'new') {
        setData({
          label: '新方案',
          description: '',
          temperature: 93,
          phases: [
            {
              name: '预浸泵水',
              phase: 'preinfusion',
              valve: 1,
              pump: 100,
              duration: 3,
              transition: {
                type: 'instant',
                duration: 0,
                adaptive: true,
              },
              targets: [],
            },
            {
              name: '浸泡',
              phase: 'preinfusion',
              valve: 1,
              pump: 0,
              duration: 5,
              transition: {
                type: 'instant',
                duration: 0,
                adaptive: true,
              },
              targets: [],
            },
            {
              name: '主萃',
              phase: 'brew',
              valve: 1,
              pump: 100,
              duration: 20,
              targets: [
                {
                  type: 'volumetric',
                  value: 36,
                },
              ],
              transition: {
                type: 'instant',
                duration: 0,
                adaptive: true,
              },
            },
          ],
        });
        setLoading(false);
      } else if (connected.value) {
        try {
          const response = await apiService.request({ tp: 'req:profiles:load', id: params.id });
          setData({
            ...response.profile,
            phases: Array.isArray(response.profile?.phases) ? response.profile.phases : [],
          });
        } catch {
          setData(null);
        }
        setLoading(false);
      } else {
        // Machine profile cannot be read offline; say so instead of spinning.
        setData(null);
        setLoading(false);
      }
    }
    fetchData();
  }, [params.id, setData, connected.value, apiService]);
  const saveAsDraft = useCallback(
    profile => {
      const { ok } = upsertDraft(profile, isDraft ? params.id : undefined);
      if (!ok) {
        setSaveError('草稿保存到浏览器失败（存储已满或被禁用），内容还留在页面上。');
        return false;
      }
      location.route('/profiles');
      return true;
    },
    [isDraft, params.id, location],
  );
  const onSave = useCallback(
    async rawProfile => {
      setSaveError('');
      const { ok, errors, profile } = validateProfile(rawProfile);
      if (!ok) {
        setSaveError(`保存已拦截：${validationSummary(errors)}`);
        setFocusPhase(errors.find(e => e.phaseIndex !== null)?.phaseIndex ?? null);
        return;
      }
      // Drafts and offline creation save locally; only a connected
      // machine profile writes straight to the machine.
      if (isDraft || !connected.value) {
        saveAsDraft(profile);
        return;
      }
      if (!machine.value.capabilities.pressure && (profile.phases||[]).some(ph=>ph.pump&&typeof ph.pump==='object')) { setSaveError('这台机器不支持压力/流速控制，方案含压力/流速阶段，不能保存到机器；可存本地草稿。'); return; }
      setSaving(true);
      try {
        const response = await apiService.request({ tp: 'req:profiles:save', profile });
        if (response?.error) {
          setSaveError('机器拒绝保存该方案，内容还留在页面上，可存本地草稿。');
          setSaving(false);
          return;
        }
        setData(response.profile);
        await invalidateProfiles();
        setSaving(false);
        location.route('/profiles');
      } catch (error) {
        setSaving(false);
        setSaveError(`保存到机器失败：${error?.message ?? '未连接'}。内容还留在页面上，可存本地草稿。`);
      }
    },
    [apiService, location, invalidateProfiles, isDraft, saveAsDraft],
  );
  const syncDraftToMachine = useCallback(async () => {
    if (!data || !connected.value) return;
    const checked = validateProfile(data);
    if (!checked.ok) {
      setSaveError(`同步已拦截：${validationSummary(checked.errors)}`);
      setFocusPhase(checked.errors.find(e => e.phaseIndex !== null)?.phaseIndex ?? null);
      return;
    }
    if (!machine.value.capabilities.pressure && (data.phases||[]).some(ph=>ph.pump&&typeof ph.pump==='object')) { setSaveError('这台机器不支持压力/流速控制，草稿含压力/流速阶段，不能同步；草稿保留。'); return; }
    setSaving(true);
    setSaveError('');
    try {
      const response = await apiService.request({
        tp: 'req:profiles:save',
        profile: stripMachineFields(checked.profile),
      });
      if (response?.error) throw new Error('机器拒绝保存该方案。');
      if (isDraft) removeDraft(params.id);
      await invalidateProfiles();
      location.route('/profiles');
    } catch (error) {
      setSaveError(`同步到机器失败：${error?.message ?? '未连接'}。草稿保留，可重试。`);
    } finally {
      setSaving(false);
    }
  }, [apiService, data, invalidateProfiles, isDraft, location, params.id]);
  const onConvert = useCallback(() => {
    setData({
      ...data,
      type: 'pro',
    });
  }, [data, setData]);

  const label = data?.label;

  if (loading) {
    return (
      <div className='flex w-full flex-row items-center justify-center py-16'>
        <Spinner size={8} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className='card bg-base-100 mx-auto flex max-w-xl flex-col items-center gap-3 rounded-3xl px-6 py-12 text-center'>
        <p className='text-lg font-semibold tracking-tight'>
          {isDraft ? '草稿不存在或已被删除' : '未连接咖啡机，读不到机器里的方案'}
        </p>
        <p className='text-base-content/70 text-sm'>
          方案编辑不需要连接：可以新建方案或编辑本地草稿，先存浏览器，连机后再同步到机器。
        </p>
        <div className='flex flex-wrap justify-center gap-2'>
          <a href='/profiles/new' className='hoyi-pill-control v2-primary-btn min-h-11 px-5'>新建方案</a>
          <a href='/profiles' className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-5'>回方案页看草稿</a>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className='mb-4 flex flex-row flex-wrap items-center gap-2'>
        <h2 className='flex-grow text-2xl font-bold sm:text-3xl'>
          {params.id === 'new' ? '新建方案' : isDraft ? `编辑草稿 · ${label ?? ''}` : t`Edit ${label}`}
        </h2>
        <button
          type='button'
          onClick={() =>
            downloadJson([stripMachineFields(data)], `${data?.label || 'profile'}.json`)
          }
          className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11 px-4'
        >
          导出 JSON
        </button>
        {(isDraft || isNew) && (
          <button
            type='button'
            onClick={syncDraftToMachine}
            disabled={!connected.value || saving}
            title={connected.value ? '保存为机器上的新方案' : '未连接咖啡机，连接后可同步'}
            className={`hoyi-pill-control min-h-11 px-4 ${connected.value ? 'bg-base-content/5 hover:bg-base-content/10' : 'bg-base-content/5 text-base-content/50 cursor-not-allowed'}`}
          >
            {connected.value ? '同步到机器' : '未连接，连接后同步'}
          </button>
        )}
        {data?.type === 'standard' && pressureAvailable.value && (
          <button
            onClick={() => onConvert()}
            className='btn'
            title={t`Convert to Pro`}
            aria-label={t`Convert to Pro`}
          >
            <Trans>Convert to Pro</Trans>
          </button>
        )}
      </div>

      {(isDraft || isNew || !connected.value) && (
        <p className='text-base-content/70 mb-4 text-sm'>
          {isDraft
            ? '本地草稿：未连接也能编辑，保存存本浏览器；连机后可同步到机器。'
            : !connected.value
              ? '未连接咖啡机：保存将存为本地草稿，连机后在方案页同步到机器。'
              : '已连接：保存写入机器，也可以先存本地草稿。'}
        </p>
      )}
      {saveError && (
        <p className='text-error mb-4 text-sm' role='alert'>{saveError}</p>
      )}
      {!data?.type && <ProfileTypeSelection onSelect={type => setData({ ...data, type })} />}
      {data?.type === 'standard' && (
        <StandardProfileForm
          data={data}
          onChange={data => setData(data)}
          onSave={onSave}
          saving={saving}
          pressureAvailable={pressureAvailable.value}
          focusPhase={focusPhase}
        />
      )}
      {data?.type === 'pro' && (
        <ExtendedProfileForm
          data={data}
          onChange={data => setData(data)}
          onSave={onSave}
          saving={saving}
          pressureAvailable={pressureAvailable.value}
          focusPhase={focusPhase}
        />
      )}
    </>
  );
}
