/**
 * EmptyState.jsx
 * * Empty state component for Shot Analyzer.
 * Explains the dual-source system to users.
 */
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { Trans } from '@lingui/react/macro';
import { faEye } from '@fortawesome/free-solid-svg-icons/faEye';
import { faFileImport } from '@fortawesome/free-solid-svg-icons/faFileImport';
import { Spinner } from '../../../components/Spinner.jsx';
import { SourceMarker } from './SourceMarker.jsx';

export function EmptyState({ loading }) {
  if (loading) {
    return (
      <div className='flex min-h-[20vh] items-center justify-center p-8'>
        <Spinner />
      </div>
    );
  }
  return (
    <div className='flex items-start justify-center pb-2'>
      <div className='w-full text-center'>
        {/* Info Box */}
        <div className='app-card-surface w-full space-y-6 rounded-xl p-8 text-left'>
          <div className='border-base-content/10 space-y-2 border-b pb-4 text-center'>
            <h2 className='text-base-content text-2xl font-bold'>
              选一次萃取来分析
            </h2>
            <p className='text-base-content text-sm opacity-70'>
              从记录库选择，或导入萃取文件。
            </p>
            <div className='mt-4 flex flex-wrap items-center justify-center gap-2'>
              <button
                type='button'
                className='btn btn-primary min-h-11 rounded-full px-6'
                onClick={() =>
                  document.querySelector('[data-import-target="shot"] button')?.click()
                }
              >
                选择萃取
              </button>
              <button
                type='button'
                className='btn btn-outline h-11 min-h-11 rounded-full border px-6'
                style={{ borderColor: '#D9D7CF', borderWidth: '1px' }}
                onClick={() => document.querySelector('[data-analyzer-import-input]')?.click()}
              >
                <FontAwesomeIcon icon={faFileImport} aria-hidden='true' />
                导入文件
              </button>
            </div>
          </div>

          <details className='group'>
            <summary className='text-base-content cursor-pointer text-sm font-bold'>
              关于数据来源
            </summary>
            <div className='mt-4 space-y-6'>
              {/* GM Section */}
              <div className='flex items-start gap-4'>
                <div className='flex h-8 w-10 flex-shrink-0 items-center justify-center'>
                  <SourceMarker source='gaggimate' variant='large' />
                </div>

                <div className='flex-1'>
                  {/* REMOVED HOVER EFFECT */}
                  <h3 className='text-base-content mb-1 text-sm font-bold'>
                    <Trans>GaggiMate (GM)</Trans>
                  </h3>
                  <p className='text-base-content text-xs leading-relaxed'>
                    <Trans>
                      Your saved shots and profiles directly from the GaggiMate internal storage.
                    </Trans>
                  </p>
                </div>
              </div>

              {/* Divider - Subtle */}
              <div className='bg-base-content/5 h-px w-full' />

              {/* VIEW Section */}
              <div className='flex items-start gap-4'>
                <div className='text-base-content/45 flex h-8 w-10 flex-shrink-0 items-center justify-center'>
                  <FontAwesomeIcon icon={faEye} className='text-lg' />
                </div>

                <div className='flex-1'>
                  <h3 className='text-base-content mb-1 text-sm font-bold'>
                    <Trans>Temporary View (VIEW)</Trans>
                  </h3>
                  <p className='text-base-content text-xs leading-relaxed'>
                    <Trans>
                      Opens imported external shots and profiles temporarily without saving them to
                      the browser library.
                    </Trans>
                  </p>
                </div>
              </div>

              {/* Divider - Subtle */}
              <div className='bg-base-content/5 h-px w-full' />

              {/* WEB Section */}
              <div className='flex items-start gap-4'>
                <div className='flex h-8 w-10 flex-shrink-0 items-center justify-center'>
                  <SourceMarker source='browser' variant='large' />
                </div>

                <div className='flex-1'>
                  {/* REMOVED HOVER EFFECT */}
                  <h3 className='text-base-content mb-1 text-sm font-bold'>
                    <Trans>Local Browser Storage (WEB)</Trans>
                  </h3>
                  <div className='text-base-content text-xs leading-relaxed'>
                    <Trans>
                      Stores imported external shots and profiles locally in this browser on this
                      device. They are not automatically available in other browsers or on other
                      devices.
                    </Trans>
                  </div>
                </div>
              </div>

              <div className='text-base-content text-xs leading-relaxed'>
                <span className='block'>点‘导入文件’选择萃取或方案。</span>
                <span className='mt-1 block'>
                  <Trans>
                    Use the status bar toggle to switch between{' '}
                    <span className='text-base-content font-bold'>View temporarily</span> and{' '}
                    <span className='text-base-content font-bold'>Save to Browser</span> before
                    importing.
                  </Trans>
                </span>
                <span className='mt-1 block'>
                  <Trans>Bulk upload and download are supported.</Trans>
                </span>
              </div>
            </div>
          </details>

          <div className='bg-base-content/5 h-px w-full' />

          <div className='analyzer-keyboard-hints grid gap-2 text-xs leading-relaxed sm:grid-cols-3'>
            <div className='text-base-content'>
              <span className='bg-base-content/8 border-base-content/10 mr-2 inline-flex min-w-6 items-center justify-center rounded-md border px-1.5 py-0.5 font-bold'>
                X
              </span>{' '}
              <Trans>Open or close the library.</Trans>
            </div>
            <div className='text-base-content'>
              <span className='bg-base-content/8 border-base-content/10 mr-2 inline-flex min-w-6 items-center justify-center rounded-md border px-1.5 py-0.5 font-bold'>
                C
              </span>{' '}
              <Trans>Start or end compare mode.</Trans>
            </div>
            <div className='text-base-content'>
              <span className='bg-base-content/8 border-base-content/10 mr-2 inline-flex min-w-12 items-center justify-center rounded-md border px-1.5 py-0.5 font-bold'>
                ← →
              </span>{' '}
              <Trans>Switch between shots.</Trans>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
