import { useState } from 'preact/hooks';
import Section from '../../../components/Card.jsx';
import {
  AI_PROVIDERS,
  aiBudgetState,
  aiConfigured,
  aiMonthKey,
  clearAiUsage,
  loadAiSettings,
  saveAiSettings,
  testAiConnection,
  validateBaseUrl,
} from '../../../services/aiSettings.js';

const FEATURE_LABELS = {
  test: '测试连接',
  'beans-text': '豆仓整理',
  'beans-vision': '豆袋视觉',
  'profile-review': '方案复核',
  'brew-advice': '冲煮建议',
  'profile-generate': 'AI 曲线',
  'shot-diagnosis': '萃取诊断',
  'curve-interpret': '曲线解读',
  'stats-insight': '趋势洞察',
  'one-line': '开萃建议',
  other: '其他',
};

// AI provider settings. The API key lives only in this browser's
// localStorage: it is never sent to the machine, never included in
// the settings export, and clearing it here removes it for good.
export function AiTab() {
  const [settings, setSettings] = useState(loadAiSettings);
  const [showKey, setShowKey] = useState(false);
  const [status, setStatus] = useState({ phase: 'idle', message: '' });
  const [usageTick, setUsageTick] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);

  const update = patch => {
    const next = { ...settings, ...patch };
    // Persist first: UI must never show values that did not land
    // in localStorage. A failed first save prompts immediately.
    if (!saveAiSettings(next)) {
      setStatus({ phase: 'error', message: '保存到浏览器失败（存储已满或被禁用），本次修改未生效，请清理浏览器存储后重试。' });
      return false;
    }
    setSettings(next);
    setStatus({ phase: 'idle', message: '' });
    return true;
  };

  const pickProvider = provider => {
    const preset = AI_PROVIDERS[provider];
    update({
      provider,
      // Switching provider resets address/model to its preset;
      // the key is kept only when re-picking the same provider.
      baseUrl: preset.baseUrl,
      model: preset.model,
      apiKey: provider === settings.provider ? settings.apiKey : '',
    });
  };

  const test = async () => {
    setStatus({ phase: 'running', message: '正在测试连接…' });
    try {
      const reply = await testAiConnection(settings);
      setUsageTick(t => t + 1);
      setStatus({ phase: 'done', message: `连接正常，模型回复：「${reply}」` });
    } catch (error) {
      setUsageTick(t => t + 1);
      setStatus({ phase: 'error', message: error?.message ?? '连接失败。' });
    }
  };

  const provider = AI_PROVIDERS[settings.provider];
  const budget = aiBudgetState(settings);
  const budgetBlocked = budget.over && settings.budgetBlock;

  return (
    <div className='grid items-start gap-4 lg:grid-cols-2 lg:gap-6'>
      <Section title='AI 服务商'>
        <div className='flex flex-col gap-4'>
          {/* Custom capsule picker instead of a native <select>:
              iOS renders the native option list overlapping the
              form in embedded webviews (owner screenshot bug). */}
          <div className='flex flex-col gap-1.5'>
            <span className='text-sm font-medium' id='ai-provider-label'>服务商</span>
            <div className='flex flex-wrap gap-2' role='radiogroup' aria-labelledby='ai-provider-label'>
              {Object.entries(AI_PROVIDERS).map(([id, p]) => {
                const selected = settings.provider === id;
                return (
                  <button
                    key={id}
                    type='button'
                    role='radio'
                    aria-checked={selected}
                    className={`min-h-11 rounded-full px-4 text-sm transition active:scale-[0.98] ${
                      selected
                        ? 'bg-base-content text-base-100 font-semibold'
                        : 'border-base-content/20 hover:border-base-content/40 border bg-transparent'
                    }`}
                    onClick={() => pickProvider(id)}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>
          <label className='flex flex-col gap-1.5'>
            <span className='text-sm font-medium'>模型名</span>
            <input
              className='input input-bordered min-h-11 w-full'
              value={settings.model}
              placeholder='如 deepseek-flash'
              onInput={e => update({ model: e.currentTarget.value })}
            />
          </label>
          <label className='flex flex-col gap-1.5'>
            <span className='text-sm font-medium'>API 地址</span>
            <input
              className='input input-bordered min-h-11 w-full'
              value={settings.baseUrl}
              placeholder='https://…'
              inputMode='url'
              onInput={e => update({ baseUrl: e.currentTarget.value })}
            />
          </label>
          {settings.baseUrl && validateBaseUrl(settings.baseUrl) && (
            <p className='text-error text-xs' role='alert'>{validateBaseUrl(settings.baseUrl)}</p>
          )}
          <label className='flex flex-col gap-1.5'>
            <span className='text-sm font-medium'>API Key</span>
            <span className='flex gap-2'>
              <input
                className='input input-bordered min-h-11 w-full'
                type={showKey ? 'text' : 'password'}
                value={settings.apiKey}
                placeholder='sk-…'
                autoComplete='off'
                onInput={e => update({ apiKey: e.currentTarget.value })}
              />
              <button
                type='button'
                className='btn btn-outline min-h-11 shrink-0'
                onClick={() => setShowKey(v => !v)}
              >
                {showKey ? '隐藏' : '显示'}
              </button>
            </span>
          </label>
          <p className='text-base-content/70 text-xs leading-relaxed'>
            密钥只保存在这台设备的浏览器本地（localStorage），不会写入代码、不会传到咖啡机、不会出现在设置导出文件里。换设备需重新填写。
          </p>
          <p className='text-base-content/70 text-xs leading-relaxed'>{provider.note}</p>
          <div className='flex flex-wrap gap-2'>
            <button
              type='button'
              className='btn btn-primary min-h-11'
              disabled={!aiConfigured(settings) || settings.allowCloud === false || budgetBlocked || Boolean(validateBaseUrl(settings.baseUrl)) || status.phase === 'running'}
              onClick={test}
            >
              {status.phase === 'running' ? '测试中…' : '测试连接'}
            </button>
            {budgetBlocked && (
              <span className='text-error self-center text-xs' role='alert'>
                本月估算费用已达预算且开启超预算阻断，测试连接同样被阻断（下方费用与用量可调整）。
              </span>
            )}
            <button
              type='button'
              className='btn btn-outline btn-error min-h-11'
              disabled={!settings.apiKey}
              onClick={() => {
                if (update({ apiKey: '' })) {
                  setStatus({ phase: 'done', message: '密钥已从本机删除。' });
                }
              }}
            >
              删除密钥
            </button>
          </div>
          {status.message && (
            <p
              role='status'
              className={`text-sm ${status.phase === 'error' ? 'text-error' : 'text-base-content/80'}`}
            >
              {status.message}
            </p>
          )}
        </div>
      </Section>

      <Section title='AI 用途'>
        <div className='flex flex-col gap-4'>
          <label className='flex min-h-11 cursor-pointer items-center justify-between gap-4'>
            <span>
              <span className='block text-sm font-medium'>允许向云端传输数据</span>
              <span className='text-base-content/70 block text-xs'>
                关闭后所有 AI 云端功能禁用（测试连接及全部用途），本地 OCR 与规则不受影响。
              </span>
            </span>
            <input
              type='checkbox'
              className='toggle toggle-primary shrink-0'
              checked={settings.allowCloud !== false}
              onChange={e => update({ allowCloud: e.currentTarget.checked })}
            />
          </label>
          <label className='flex min-h-11 cursor-pointer items-center justify-between gap-4'>
            <span>
              <span className='block text-sm font-medium'>允许发送图片</span>
              <span className='text-base-content/70 block text-xs'>
                关闭后 AI 视觉识别豆袋禁用；本地 OCR 与 AI 文字整理仍可用。
              </span>
            </span>
            <input
              type='checkbox'
              className='toggle toggle-primary shrink-0'
              checked={settings.allowImages !== false}
              onChange={e => update({ allowImages: e.currentTarget.checked })}
            />
          </label>
          <label className='flex min-h-11 cursor-pointer items-center justify-between gap-4'>
            <span>
              <span className='block text-sm font-medium'>豆仓识别整理 / 冲煮建议</span>
              <span className='text-base-content/70 block text-xs'>
                OCR 后可用 AI 整理字段、视觉识别豆袋照片、生成冲煮建议（带方案参数时还需开启下方方案用途）。
              </span>
            </span>
            <input
              type='checkbox'
              className='toggle toggle-primary shrink-0'
              checked={settings.useForBeans}
              onChange={e => update({ useForBeans: e.currentTarget.checked })}
            />
          </label>
          <label className='flex min-h-11 cursor-pointer items-center justify-between gap-4'>
            <span>
              <span className='block text-sm font-medium'>方案云端复核 / AI 曲线</span>
              <span className='text-base-content/70 block text-xs'>
                云端复核本地规则结果、AI 推荐方案（方案/豆子参数会发送给服务商）。
              </span>
            </span>
            <input
              type='checkbox'
              className='toggle toggle-primary shrink-0'
              checked={settings.useForProfiles}
              onChange={e => update({ useForProfiles: e.currentTarget.checked })}
            />
          </label>
          {[
            ['useForHome', '首页开萃建议', '按在用豆与养豆状态给一句话建议。'],
            ['useForHistory', '历史萃取诊断', '按记录指标与风味评价诊断问题（记录数据会发送给服务商）。'],
            ['useForAnalyzer', '分析曲线解读', '按曲线统计解读异常点与通道嫌疑。'],
            ['useForStatistics', '统计趋势洞察', '按本地统计汇总总结趋势（汇总数据会发送给服务商）。'],
          ].map(([key, label, desc]) => (
            <label key={key} className='flex min-h-11 cursor-pointer items-center justify-between gap-4'>
              <span>
                <span className='block text-sm font-medium'>{label}</span>
                <span className='text-base-content/70 block text-xs'>{desc}关闭后该处只用本地规则。</span>
              </span>
              <input
                type='checkbox'
                className='toggle toggle-primary shrink-0'
                checked={settings[key] !== false}
                onChange={e => update({ [key]: e.currentTarget.checked })}
              />
            </label>
          ))}
          <p className='text-base-content/70 text-xs leading-relaxed'>
            未填密钥时一切保持本地：豆仓用本地 OCR + 规则解析，方案用本地规则验证，不会调用任何云端服务。AI 调用只在你点对应按钮时发生，失败会明确报错，不会假装成功。调用可能产生服务商费用，请留意自己的额度。
          </p>
        </div>
      </Section>

      <UsageSection
        key={usageTick}
        settings={settings}
        update={update}
        confirmClear={confirmClear}
        setConfirmClear={setConfirmClear}
        onCleared={() => setUsageTick(t => t + 1)}
      />
    </div>
  );
}

function UsageSection({ settings, update, confirmClear, setConfirmClear, onCleared }) {
  const { month, cost, budget, over, unknown } = aiBudgetState(settings);
  const money = value => (value == null ? '—' : `¥${value.toFixed(2)}`);
  const numberField = (label, key, placeholder) => (
    <label className='flex flex-col gap-1.5'>
      <span className='text-sm font-medium'>{label}</span>
      <input
        className='input input-bordered num-solid min-h-11 w-full'
        type='number'
        min='0'
        step='any'
        inputMode='decimal'
        value={settings[key] ?? ''}
        placeholder={placeholder}
        onInput={e => update({ [key]: e.currentTarget.value })}
      />
    </label>
  );
  const row = (label, value) => (
    <div className='border-base-content/10 flex min-h-11 items-center justify-between gap-4 border-b py-2 last:border-b-0'>
      <span className='text-sm'>{label}</span>
      <span className='num-solid text-base-content/80 text-sm'>{value}</span>
    </div>
  );
  const features = Object.entries(month.byFeature ?? {}).filter(([, n]) => n > 0);
  return (
    <Section title='费用与用量' className='lg:col-span-2'>
      <div className='flex flex-col gap-4'>
        <div>
          {row(`本月请求（${aiMonthKey()}）`, month.requests)}
          {row('输入 / 输出 Token', `${month.inputTokens.toLocaleString()} / ${month.outputTokens.toLocaleString()}`)}
          {month.totalOnlyTokens > 0 && row('仅返回总 Token', month.totalOnlyTokens.toLocaleString())}
          {row('服务商未返回用量', month.missingUsage > 0 ? `${month.missingUsage} 次（未计入估算）` : '0 次')}
          {features.length > 0 &&
            row('按功能', features.map(([k, n]) => `${FEATURE_LABELS[k] ?? k} ${n}`).join(' · '))}
          {row('本月费用（估算）', cost == null ? '—（先填单价）' : `${money(cost)}（估算）`)}
        </div>
        <div className='grid gap-4 sm:grid-cols-3'>
          {numberField('输入价 / 百万 Token（¥）', 'inputPricePerMillion', '如 1')}
          {numberField('输出价 / 百万 Token（¥）', 'outputPricePerMillion', '如 2')}
          {numberField('每月预算（¥）', 'monthlyBudget', '如 5')}
        </div>
        {budget != null && budget > 0 && cost != null && (
          <div>
            <div
              className='bg-base-content/10 h-2 overflow-hidden rounded-full'
              role='progressbar'
              aria-valuenow={Math.min(100, Math.round((cost / budget) * 100))}
              aria-valuemin='0'
              aria-valuemax='100'
              aria-label='本月预算使用率'
            >
              <div
                className={`h-full rounded-full ${over ? 'bg-error' : 'bg-primary'}`}
                style={{ width: `${Math.min(100, (cost / budget) * 100)}%` }}
              />
            </div>
            <p className={`mt-1 text-xs ${over ? 'text-error' : 'text-base-content/70'}`} role={over ? 'alert' : undefined}>
              {over
                ? `已超本月预算：估算 ${money(cost)} / 预算 ${money(budget)}。`
                : `预算使用（估算）${money(cost)} / ${money(budget)}。`}
            </p>
          </div>
        )}
        {unknown && (
          <p className='text-warning text-xs' role='alert'>
            已设预算但未填单价，无法估算费用，超预算警告/阻断暂不生效。
          </p>
        )}
        <label className='flex min-h-11 cursor-pointer items-center justify-between gap-4'>
          <span>
            <span className='block text-sm font-medium'>超预算阻断新请求</span>
            <span className='text-base-content/70 block text-xs'>
              开启后估算费用达到预算时拒绝新的 AI 请求；关闭时只警告。
            </span>
          </span>
          <input
            type='checkbox'
            className='toggle toggle-primary shrink-0'
            checked={Boolean(settings.budgetBlock)}
            onChange={e => update({ budgetBlock: e.currentTarget.checked })}
          />
        </label>
        <p className='text-base-content/70 text-xs leading-relaxed'>
          用量只记在这台设备的浏览器本地，按月分账、跨月自动新账；Token 来自服务商响应。费用始终是按你填的单价算的估算值，以服务商账单为准；服务商未返回用量的请求不计入估算，实际费用可能更高。
        </p>
        {confirmClear ? (
          <div className='flex flex-wrap items-center gap-2'>
            <span className='text-sm'>清空全部月份的用量记录？</span>
            <button
              type='button'
              className='btn btn-error btn-outline min-h-11'
              onClick={() => {
                if (clearAiUsage()) {
                  setConfirmClear(false);
                  onCleared();
                }
              }}
            >
              确认清空
            </button>
            <button type='button' className='btn btn-ghost min-h-11' onClick={() => setConfirmClear(false)}>
              取消
            </button>
          </div>
        ) : (
          <button
            type='button'
            className='btn btn-error btn-outline min-h-11 self-start'
            onClick={() => setConfirmClear(true)}
          >
            清空用量记录
          </button>
        )}
      </div>
    </Section>
  );
}
