import './style.css';
import { initializeTheme } from './utils/themeManager.js';
import { I18nProvider } from '@lingui/react';
import { activateLocale, i18n } from './i18n.js';
import { isApp } from './app/platform.js';
import { hasConnected, initApp, onAppRendered } from './app/index.js';
import { ConnectionGate } from './app/ConnectionGate.jsx';
import { activeMachine, installMachineApiRewrite, loadMachines, showMachineSetup } from './app/machines.js';
import { MachineSetup } from './app/MachineSetup.jsx';
import { checkSetup, setupNeeded } from './pages/SetupWizard/setupState.js';

if (import.meta.env.DEV) {
  // Dev-only Preact warnings; stripped from production builds.
  import('preact/debug');
}

import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { LocationProvider, Router, Route, ErrorBoundary, useLocation } from 'preact-iso';
import lazy from 'preact-iso/lazy';

import ApiService, { ApiServiceContext } from './services/ApiService.js';
import { Navigation, ThemeCycleButton } from './components/Navigation.jsx';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBars } from '@fortawesome/free-solid-svg-icons/faBars';
import { safeStorage, storagePersistent } from './utils/safeStorage.js';

// Each page lazy-loads as its own Vite chunk so the initial bundle stays small.
// Chart.js, FontAwesome icon sets, and the analyzer/statistics views are too
// large to ship up-front on the ESP32's slow WiFi pipe.
const Home = lazy(() => import('./pages/Home/index.jsx').then(m => m.Home));
const NotFound = lazy(() => import('./pages/_404.jsx').then(m => m.NotFound));
const Settings = lazy(() => import('./pages/Settings/index.jsx').then(m => m.Settings));
const ProfileList = lazy(() => import('./pages/ProfileList/index.jsx').then(m => m.ProfileList));
const ProfileEdit = lazy(() => import('./pages/ProfileEdit/index.jsx').then(m => m.ProfileEdit));
const ShotHistory = lazy(() => import('./pages/ShotHistory/index.jsx').then(m => m.ShotHistory));
const Beans = lazy(() => import('./pages/Beans/index.jsx').then(m => m.Beans));
const ShotAnalyzer = lazy(() => import('./pages/ShotAnalyzer/index.jsx').then(m => m.ShotAnalyzer));
const StatisticsPage = lazy(() =>
  import('./pages/Statistics/index.jsx').then(m => m.StatisticsPage),
);
// PURE lets the firmware build drop this app-only page entirely.
const AppSettings = /* @__PURE__ */ lazy(() =>
  import('./app/AppSettings.jsx').then(m => m.AppSettings),
);
const SetupWizard = lazy(() => import('./pages/SetupWizard/index.jsx').then(m => m.SetupWizard));
const DashboardSettings = lazy(() =>
  import('./pages/DashboardSettings/index.jsx').then(m => m.DashboardSettings),
);

// Created in boot() so the app knows which machine to connect to first.
let apiService;
const DESKTOP_NAV_COLLAPSED_STORAGE_KEY = 'gaggimate.desktopNavCollapsed';

function readInitialDesktopNavCollapsed() {
  // V2: the slim icon rail is the resting state at every width; the
  // labelled drawer is an overlay the user opens on demand. Only an
  // explicit stored expansion from v1 is ignored on purpose.
  return true;
}

const RedirectTo = to =>
  function Redirect() {
    const loc = useLocation();
    useEffect(() => {
      loc.route(to, true);
    }, [loc]);
    return null;
  };

export function App() {
  const [navCollapsed, setNavCollapsed] = useState(readInitialDesktopNavCollapsed);

  useEffect(() => {
    const storage = safeStorage;
    if (!storage || globalThis.window.innerWidth < 768) return;

    try {
      storage.setItem(DESKTOP_NAV_COLLAPSED_STORAGE_KEY, String(navCollapsed));
    } catch {
      // Ignore storage write failures so the navigation still works in restricted browsers.
    }
  }, [navCollapsed]);

  const machineKey = activeMachine.value?.id;
  useEffect(() => {
    checkSetup({ fresh: isApp });
  }, [machineKey]);

  if (isApp && !activeMachine.value) return <MachineSetup mandatory />;
  if (isApp && !hasConnected.value) {
    return showMachineSetup.value ? <MachineSetup /> : <ConnectionGate />;
  }

  return (
    <LocationProvider url={location.protocol === 'file:' ? location.hash.slice(1) || '/' : undefined}>
      <ApiServiceContext.Provider value={apiService}>
        {isApp && showMachineSetup.value && <MachineSetup />}
        <div className='app-shell bg-base-300 flex h-dvh overflow-hidden pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]'>
          <Navigation
            collapsed={navCollapsed}
            onToggleCollapsed={() => setNavCollapsed(collapsed => !collapsed)}
          />
          {/* No top status bar (removed at the user's request): page
              titles live in each page, machine status at the rail foot.
              Narrow portrait keeps one floating button to open the
              drawer; content top padding reserves its corner at rest,
              and the button itself is translucent with backdrop blur
              so scrolled content stays readable underneath instead of
              being covered by a solid disc. It sits inside the safe
              area on both axes (below/right of any notch inset). */}
          <button
            type='button'
            aria-label='打开导航'
            onClick={() => setNavCollapsed(false)}
            className='border-base-content/15 bg-base-100/65 fixed top-[calc(env(safe-area-inset-top)+0.75rem)] left-[calc(env(safe-area-inset-left)+1rem)] z-40 flex h-11 w-11 items-center justify-center rounded-full border shadow-sm backdrop-blur-md md:hidden landscape:hidden'
          >
            <FontAwesomeIcon icon={faBars} />
          </button>
          <ThemeCycleButton variant='floating' />
          <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto'>
            {!storagePersistent() && (
              <p
                role='alert'
                className='bg-warning/15 text-base-content mx-4 mt-16 rounded-2xl px-4 py-2.5 text-sm md:mx-6 md:mt-4'
              >
                浏览器存储受限（预览/隐私模式）：页面可正常使用，但豆仓、方案草稿、AI
                密钥、分析导入记录等本地数据仅本次打开有效，刷新后不保存。
              </p>
            )}
            <div className='flex min-h-0 w-full flex-1 flex-col p-4 pt-16 md:p-6 lg:p-6 max-md:landscape:p-4'>
              <div className='grid min-h-0 flex-1 grid-cols-1'>
                <div className='min-h-0'>
                  <ErrorBoundary>
                    {setupNeeded.value ? (
                      <SetupWizard />
                    ) : (
                      <Router>
                        <Route path='/' component={Home} />
                        <Route path='/setup' component={SetupWizard} />
                        <Route path='/dashboard-settings' component={DashboardSettings} />
                        <Route path='/profiles' component={ProfileList} />
                        <Route path='/profiles/:id' component={ProfileEdit} />
                        <Route path='/settings/:tab?' component={Settings} />
                        {isApp && <Route path='/app-settings' component={AppSettings} />}
                        {/* Legacy routes now live in settings tabs */}
                        <Route path='/ota' component={RedirectTo('/settings/system')} />
                        <Route path='/scales' component={RedirectTo('/settings/bluetooth')} />
                        <Route path='/pidtune' component={RedirectTo('/settings/calibration')} />
                        <Route path='/history' component={ShotHistory} />
                        <Route path='/beans' component={Beans} />
                        <Route path='/analyzer' component={ShotAnalyzer} />
                        <Route path='/statistics' component={StatisticsPage} />
                        <Route
                          path='/statistics/:sourceAlias/:profileName'
                          component={StatisticsPage}
                        />
                        {/* deep-link route (source and id) */}
                        <Route path='/analyzer/:source/:id' component={ShotAnalyzer} />
                        <Route default component={NotFound} />
                      </Router>
                    )}
                  </ErrorBoundary>
                </div>
              </div>
            </div>
          </div>
        </div>
      </ApiServiceContext.Provider>
    </LocationProvider>
  );
}

// Standalone single-file export opened via file://: pathname is the
// file path (router would 404) and pushState('/x') throws. Keep routes
// in the hash instead; normal http serving is untouched.
if (location.protocol === 'file:') {
  for (const m of ['pushState', 'replaceState']) {
    const orig = history[m].bind(history);
    history[m] = (state, title, url) =>
      orig(state, title, typeof url === 'string' && url.startsWith('/') ? `#${url}` : url);
  }
}

async function boot() {
  if (isApp) await initApp();
  else { await loadMachines(); installMachineApiRewrite(); }
  apiService = new ApiService();
  apiService.connect();
  // Must be called before render
  initializeTheme();
  await activateLocale();
  render(
    <I18nProvider i18n={i18n}>
      <App />
    </I18nProvider>,
    document.getElementById('app'),
  );
  // Boot succeeded: retire the index.html fallback (old-Safari guard).
  window.__gmBooted = true;
  document.getElementById('boot-fallback')?.remove();
  if (isApp) onAppRendered(apiService);
}

boot();

// PWA app-shell cache. Service workers require a secure context
// (https or localhost); on the machine's plain-http LAN address this
// silently does nothing and the page works exactly as before.
if (!isApp && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
