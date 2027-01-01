import { useState, useEffect, useContext, useCallback } from 'preact/hooks';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { ApiServiceContext } from '../../services/ApiService.js';
import { Spinner } from '../../components/Spinner.jsx';
import { faSave } from '@fortawesome/free-solid-svg-icons/faSave';
import { Trans, useLingui } from '@lingui/react/macro';
import FlavorWheel from './FlavorWheel.jsx';
import { TASTE_GRADES, flavorMarkColors, flavorsOf, gradeByKey, gradeOf } from './taste.js';
import { loadBeansState } from '../Beans/beansStore.js';

export default function ShotNotesCard({
  shot,
  onNotesUpdate,
  onNotesLoaded,
  openWheelSignal = 0,
  openEditSignal = 0,
  className = '',
}) {
  const { t } = useLingui();
  const apiService = useContext(ApiServiceContext);

  const [notes, setNotes] = useState({
    id: shot.id,
    rating: 0,
    beanType: '',
    doseIn: '',
    doseOut: '',
    ratio: '',
    grindSetting: '',
    balanceTaste: 'balanced',
    tasteGrade: '',
    flavors: [],
    notes: '',
  });

  const [loading, setLoading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [wheelOpen, setWheelOpen] = useState(false);

  // The detail header carries the signature flavor-wheel entry;
  // it bumps this signal to open the same wheel dialog owned here.
  useEffect(() => {
    if (openWheelSignal > 0) setWheelOpen(true);
  }, [openWheelSignal]);

  // Edit button lives inline with the profile name in the header
  // (Gemini review); it bumps this signal to open the form here.
  useEffect(() => {
    if (openEditSignal > 0) setIsEditing(true);
  }, [openEditSignal]);

  // Calculate ratio function
  const calculateRatio = useCallback((doseIn, doseOut) => {
    if (doseIn && doseOut && parseFloat(doseIn) > 0 && parseFloat(doseOut) > 0) {
      return (parseFloat(doseOut) / parseFloat(doseIn)).toFixed(2);
    }
    return '';
  }, []);

  // Load notes ONLY on component mount
  useEffect(() => {
    if (initialLoaded) return; // Prevent reloading

    const loadNotes = async () => {
      try {
        const response = await apiService.request({
          tp: 'req:history:notes:get',
          id: shot.id,
        });

        let loadedNotes = {
          id: shot.id,
          rating: 0,
          beanType: '',
          doseIn: '',
          doseOut: '',
          ratio: '',
          grindSetting: '',
          balanceTaste: 'balanced',
          notes: '',
        };

        if (response.notes && Object.keys(response.notes).length > 0) {
          // Parse response.notes if it's a string
          let parsedNotes = response.notes;
          if (typeof response.notes === 'string') {
            try {
              parsedNotes = JSON.parse(response.notes);
            } catch (e) {
              console.warn('Failed to parse notes JSON:', e);
              parsedNotes = {};
            }
          }

          // Merge loaded notes with defaults
          loadedNotes = { ...loadedNotes, ...parsedNotes };
        }

        // Pre-populate doseOut with shot.volume if it's empty and shot.volume exists
        if (!loadedNotes.doseOut && shot.volume) {
          loadedNotes.doseOut = shot.volume.toFixed(1);
        }

        // Calculate ratio from loaded data
        if (loadedNotes.doseIn && loadedNotes.doseOut) {
          loadedNotes.ratio = calculateRatio(loadedNotes.doseIn, loadedNotes.doseOut);
        }

        setNotes(loadedNotes);
        setInitialLoaded(true);
        // Pass loaded notes to parent
        if (onNotesLoaded) {
          onNotesLoaded(loadedNotes);
        }
      } catch (error) {
        console.error('Failed to load notes:', error);

        // Even if loading fails, set up defaults
        const defaultNotes = {
          id: shot.id,
          rating: 0,
          beanType: '',
          doseIn: '',
          doseOut: shot.volume ? shot.volume.toFixed(1) : '',
          ratio: '',
          grindSetting: '',
          balanceTaste: 'balanced',
          notes: '',
        };

        setNotes(defaultNotes);
        setInitialLoaded(true);
        if (onNotesLoaded) {
          onNotesLoaded(defaultNotes);
        }
      }
    };

    loadNotes();
  }, []); // No dependencies - only run once

  // Reset if shot changes
  useEffect(() => {
    if (notes.id !== shot.id) {
      setInitialLoaded(false);
      setIsEditing(false);
    }
  }, [shot.id, notes.id]);

  const saveNotes = async (override = null) => {
    const payload = override || notes;
    setLoading(true);
    try {
      await apiService.request({
        tp: 'req:history:notes:save',
        id: shot.id,
        notes: payload,
      });
      setNotes(payload);
      setIsEditing(false);
      setWheelOpen(false);
      if (onNotesUpdate) {
        onNotesUpdate(payload);
      }
    } catch (error) {
      console.error('Failed to save notes:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleInputChange = (field, value) => {
    setNotes(prev => {
      const newNotes = { ...prev, [field]: value };

      // Only recalculate ratio if we're changing doseIn or doseOut
      if ((field === 'doseIn' || field === 'doseOut') && initialLoaded) {
        const doseIn = field === 'doseIn' ? value : prev.doseIn;
        const doseOut = field === 'doseOut' ? value : prev.doseOut;
        newNotes.ratio = calculateRatio(doseIn, doseOut);
      }

      return newNotes;
    });
  };

  const currentGrade = gradeOf(notes, shot.rating);
  const currentFlavors = flavorsOf(notes);

  // Bean picker options come from the local bean inventory
  // (gaggimate.beans.v1), in-use bean first; free text stays possible.
  const beansState = loadBeansState();
  const beanOptions = [...beansState.beans]
    .sort((a, b) => (b.id === beansState.activeId) - (a.id === beansState.activeId))
    .filter((bean, i, arr) => arr.findIndex(b => b.name === bean.name) === i);

  const pickGrade = key => {
    const grade = gradeByKey(key);
    if (!grade) return;
    // Numeric encoding keeps the history index rating byte in sync.
    setNotes(prev => ({ ...prev, tasteGrade: grade.key, rating: grade.rating }));
  };

  const toggleFlavor = label => {
    setNotes(prev => {
      const list = flavorsOf(prev);
      return {
        ...prev,
        flavors: list.includes(label) ? list.filter(f => f !== label) : [...list, label],
      };
    });
  };

  const gradePills = (
    <div className='flex flex-wrap gap-1.5' role='group' aria-label='好喝程度'>
      {TASTE_GRADES.map(grade => (
        <button
          key={grade.key}
          type='button'
          aria-pressed={currentGrade?.key === grade.key}
          onClick={() => pickGrade(grade.key)}
          className={`hoyi-pill-control min-h-11 px-4 ${
            currentGrade?.key === grade.key
              ? `${grade.className} font-semibold ring-1 ring-current/30`
              : 'bg-base-content/5 hover:bg-base-content/10'
          }`}
        >
          {grade.label}
        </button>
      ))}
    </div>
  );

  const flavorPills = (
    <div className='flex min-w-0 flex-wrap gap-1.5'>
      {currentFlavors.length > 0 ? (
        currentFlavors.map(flavor => {
          const [outerColor, innerColor] = flavorMarkColors(flavor);
          return (
            <span
              key={flavor}
              className='hoyi-pill px-2.5 py-1.5 font-semibold'
              style={{
                backgroundColor: `${outerColor}38`,
                border: `1px solid ${innerColor}80`,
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
        <span className='text-base-content/70 text-sm'>还没选风味描述</span>
      )}
    </div>
  );

  const ratioValue = parseFloat(notes.ratio);
  const ratioLabel = Number.isFinite(ratioValue) ? Math.round(ratioValue) : '—';
  const tasteLabels = { bitter: t`Bitter`, balanced: t`Balanced`, sour: t`Sour` };

  // Don't render until initial load is complete
  if (!initialLoaded) {
    return (
      <div className={`border-base-content/10 mt-2 border-t pt-2 ${className}`}>
        <span className='hoyi-pill'>正在读取备注…</span>
      </div>
    );
  }

  // Notes strip under the bean pill in the detail header (user
  // layout 2026-12-30): grade, balance, grind, dose and the note
  // text once, in one row; flavors live only on the wheel panel in
  // the right column, so nothing repeats. Editing expands the same
  // strip into a compact form; the wheel dialog stays owned here
  // and opens from the wheel panel via openWheelSignal.
  return (
    <div className={`border-base-content/10 mt-2 border-t pt-2 ${className}`}>
      {wheelOpen && (
        <div
          className='fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4'
          role='dialog'
          aria-modal='true'
          aria-label='风味轮选择风味'
          onClick={() => setWheelOpen(false)}
        >
          <div
            className='bg-base-100 max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-3xl p-5'
            onClick={e => e.stopPropagation()}
          >
            <div className='mb-2 flex flex-wrap items-center justify-between gap-2'>
              <h4 className='text-base font-bold tracking-tight'>风味轮</h4>
              <span className='text-base-content/70 text-xs'>
                内圈点大类，外圈选具体风味，可多选
              </span>
            </div>
            <FlavorWheel selected={currentFlavors} onToggle={toggleFlavor} />
            <div className='mt-3 flex flex-wrap items-center gap-2'>
              <span className='text-base-content/70 text-xs'>好喝程度</span>
              {gradePills}
            </div>
            <div className='mt-3 flex flex-wrap items-center gap-2'>
              {flavorPills}
              <span className='flex-grow' />
              <button
                type='button'
                onClick={() => setWheelOpen(false)}
                className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10 min-h-11'
                disabled={loading}
              >
                关闭
              </button>
              <button
                type='button'
                onClick={() => saveNotes()}
                className='hoyi-pill-control v2-primary-btn min-h-11 px-5'
                disabled={loading}
              >
                {loading ? <Spinner size={4} /> : '保存风味描述'}
              </button>
            </div>
          </div>
        </div>
      )}
      {!isEditing ? (
        /* Note text + edit only (user 2026-12-30 regrouping):
           grade/balance moved to the flavor-wheel card, grind/dose
           joined the bean pill row above. */
        <div className='flex flex-nowrap items-center gap-x-3 gap-y-2'>
          <p
            className='text-base-content/90 line-clamp-2 min-w-0 flex-1 text-sm leading-relaxed [text-wrap:balance] [overflow-wrap:anywhere] break-words lg:line-clamp-1'
            title={notes.notes || undefined}
          >
            <span className='text-base-content/70 mr-1.5 text-xs'>
              <Trans>Notes</Trans>
            </span>
            {notes.notes || t`No notes added`}
          </p>
        </div>
      ) : (
        <div className='flex flex-col gap-3'>
          <div className='flex flex-wrap items-end gap-x-6 gap-y-3'>
            <div className='min-w-0'>
              <label className='text-base-content/70 mb-1 block text-[13px]'>好喝程度</label>
              {gradePills}
            </div>
            <div className='form-control w-28 shrink-0'>
              <label className='text-base-content/70 mb-1 block text-[13px]'>
                风味描述（酸苦）
              </label>
              <select
                className='select select-bordered h-11 min-h-11 w-full rounded-xl text-sm'
                value={notes.balanceTaste}
                onChange={e => handleInputChange('balanceTaste', e.target.value)}
              >
                <option value='bitter'>{tasteLabels.bitter}</option>
                <option value='balanced'>{tasteLabels.balanced}</option>
                <option value='sour'>{tasteLabels.sour}</option>
              </select>
            </div>
            <div className='ml-auto flex gap-2'>
              <button
                onClick={() => setIsEditing(false)}
                className='hoyi-pill-control bg-base-content/5 hover:bg-base-content/10'
                disabled={loading}
              >
                <Trans>Cancel</Trans>
              </button>
              <button
                onClick={saveNotes}
                className='hoyi-pill-control v2-primary-btn px-5'
                disabled={loading}
              >
                {loading ? (
                  <Spinner size={4} />
                ) : (
                  <>
                    <FontAwesomeIcon icon={faSave} />
                    <Trans>Save</Trans>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className='form-control'>
            <label className='text-base-content/70 mb-1 block text-[13px]'>咖啡豆名称</label>
            <div className='flex gap-2'>
              {beanOptions.length > 0 && (
                <select
                  aria-label='从豆仓选择咖啡豆'
                  className='select select-bordered h-11 min-h-11 min-w-0 flex-1 rounded-xl text-sm'
                  value={beanOptions.some(b => b.name === notes.beanType) ? notes.beanType : ''}
                  onChange={e => handleInputChange('beanType', e.currentTarget.value)}
                >
                  <option value=''>从豆仓选择…</option>
                  {beanOptions.map(bean => (
                    <option key={bean.id} value={bean.name}>
                      {bean.id === beansState.activeId ? `在用 · ${bean.name}` : bean.name}
                      {bean.roaster ? `（${bean.roaster}）` : ''}
                    </option>
                  ))}
                </select>
              )}
              <input
                type='text'
                aria-label='手填咖啡豆名称'
                className='input input-bordered h-11 min-h-11 min-w-0 flex-1 rounded-xl text-sm'
                value={notes.beanType}
                onChange={e => handleInputChange('beanType', e.target.value)}
                placeholder={beanOptions.length > 0 ? '或手填新豆名' : '手填豆名（豆仓暂无存豆）'}
              />
            </div>
          </div>

          <div className='grid grid-cols-3 gap-3'>
            <div className='form-control min-w-0'>
              <label className='text-base-content/70 mb-1 block text-[13px]'>
                <Trans>Grind Setting</Trans>
              </label>
              <input
                type='text'
                className='input input-bordered h-11 min-h-11 w-full rounded-xl text-sm'
                value={notes.grindSetting}
                onChange={e => handleInputChange('grindSetting', e.target.value)}
                placeholder={t`e.g., 2.5, Medium-Fine`}
              />
            </div>
            <div className='form-control min-w-0'>
              <label className='text-base-content/70 mb-1 block text-[13px]'>
                粉量 / 出液量 (g)
              </label>
              <div className='flex gap-1.5'>
                <input
                  type='number'
                  step='0.1'
                  aria-label='粉量 (g)'
                  className='input input-bordered h-11 min-h-11 min-w-0 flex-1 rounded-xl px-2 text-sm'
                  value={notes.doseIn}
                  onChange={e => handleInputChange('doseIn', e.target.value)}
                  placeholder='18.0'
                />
                <input
                  type='number'
                  step='0.1'
                  aria-label='出液量 (g)'
                  className='input input-bordered h-11 min-h-11 min-w-0 flex-1 rounded-xl px-2 text-sm'
                  value={notes.doseOut}
                  onChange={e => handleInputChange('doseOut', e.target.value)}
                  placeholder='36.0'
                />
              </div>
            </div>
            <div className='form-control min-w-0'>
              <label className='text-base-content/70 mb-1 block text-[13px]'>
                <Trans>Ratio (1:{ratioLabel})</Trans>
              </label>
              <div className='bg-base-content/5 num-solid flex h-11 items-center rounded-xl px-3 text-base font-bold'>
                {notes.ratio ? <span className='tracking-[-0.1em]'>1:{ratioLabel}</span> : '—'}
              </div>
            </div>
          </div>

          <div className='form-control'>
            <label className='text-base-content/70 mb-1 block text-[13px]'>
              <Trans>Notes</Trans>{' '}
              <span className='text-base-content/70 text-xs'>({notes.notes.length}/200)</span>
            </label>
            <textarea
              className='textarea textarea-bordered bg-base-content/5 min-h-20 w-full rounded-2xl text-sm'
              value={notes.notes}
              maxLength={200}
              onChange={e => handleInputChange('notes', e.target.value)}
              placeholder={t`Tasting notes, brewing observations, etc...`}
            />
          </div>
        </div>
      )}
    </div>
  );
}
