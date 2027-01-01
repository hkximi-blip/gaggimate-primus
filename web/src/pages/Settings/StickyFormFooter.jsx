import { Trans } from '@lingui/react/macro';
import { Spinner } from '../../components/Spinner.jsx';

export function StickyFormFooter({ submitting, onRestart, disabled = false }) {
  return (
    <div className='border-base-content/10 bg-base-300/95 sticky bottom-0 z-40 mt-6 border-t pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md'>
      <div className='flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-start sm:gap-4'>
        <div className='flex w-full items-center gap-2 sm:w-auto'>
          <button
            type='submit'
            className='btn btn-primary btn-sm flex-1 sm:flex-none'
            disabled={submitting || disabled}
            title={disabled ? '未连接咖啡机，读取设置后才能保存' : undefined}
          >
            {submitting && <Spinner size={4} className='mr-2' />}
            <Trans>Save Settings</Trans>
          </button>
          <button
            type='submit'
            name='restart'
            className='btn btn-secondary btn-sm flex-1 sm:flex-none'
            disabled={submitting || disabled}
            title={disabled ? '未连接咖啡机，读取设置后才能保存' : undefined}
            onClick={onRestart}
          >
            <Trans>Save & Restart</Trans>
          </button>
        </div>
        <div className='text-base-content/80 hidden text-xs leading-tight sm:block sm:max-w-xs'>
          <Trans>* Restart required for Wi-Fi, Timezone, or Plugin changes.</Trans>
        </div>
        <div className='text-base-content/80 text-center text-xs leading-tight sm:hidden'>
          <Trans>* Restart required for Wi-Fi, Timezone, or Plugin changes.</Trans>
        </div>
      </div>
    </div>
  );
}
