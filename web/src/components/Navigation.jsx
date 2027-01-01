import { useLocation } from 'preact-iso';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faHome } from '@fortawesome/free-solid-svg-icons/faHome';
import { faList } from '@fortawesome/free-solid-svg-icons/faList';
import { faTimeline } from '@fortawesome/free-solid-svg-icons/faTimeline';
import { faCog } from '@fortawesome/free-solid-svg-icons/faCog';
import { faMobileScreen } from '@fortawesome/free-solid-svg-icons/faMobileScreen';
import { faMagnifyingGlassChart } from '@fortawesome/free-solid-svg-icons/faMagnifyingGlassChart';
import { faChartSimple } from '@fortawesome/free-solid-svg-icons/faChartSimple';
import { faJar } from '@fortawesome/free-solid-svg-icons/faJar';
import { faAnglesRight } from '@fortawesome/free-solid-svg-icons/faAnglesRight';
import { faAnglesLeft } from '@fortawesome/free-solid-svg-icons/faAnglesLeft';
import { GmLogoIcon } from './GmLogoIcon.jsx';
import { faGithub } from '@fortawesome/free-brands-svg-icons/faGithub';
import { faDiscord } from '@fortawesome/free-brands-svg-icons/faDiscord';
import { useEffect, useRef, useState } from 'preact/hooks';
import { faSun } from '@fortawesome/free-solid-svg-icons/faSun';
import { faMoon } from '@fortawesome/free-solid-svg-icons/faMoon';
import { faCircleHalfStroke } from '@fortawesome/free-solid-svg-icons/faCircleHalfStroke';
import { getStoredTheme, setStoredTheme } from '../utils/themeManager.js';
import { faPencil } from '@fortawesome/free-solid-svg-icons/faPencil';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import {
  DASHBOARD_MODES,
  dashboardModeSignal,
  setDashboardMode,
} from '../utils/dashboardManager.js';
import { machine } from '../services/ApiService.js';
import { computed } from '@preact/signals';
import { isApp } from '../app/platform.js';
import { MachineSwitcher } from '../app/MachineSwitcher.jsx';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';

// V2 navigation: a slim 80px labelled icon rail on md+ screens; expanding opens a
// 260px drawer overlay (the only form on narrow screens, via the floating
// button in index.jsx). No top status bar: device status lives at the rail
// foot (dots) and in the drawer (labelled rows).

const update = computed(() => machine.value.status.update);
const machineConnected = computed(() => machine.value.connected);
const scaleConnected = computed(
  () =>
    !!machine.value.status.bluetoothConnected ||
    (machine.value.status.activeScaleSource &&
      machine.value.status.activeScaleSource !== 'inactive'),
);

function useDevices() {
  const { t } = useLingui();
  return [
    { label: t`Machine`, connected: machineConnected.value },
    { label: '蓝牙秤', connected: scaleConnected.value }, // TODO: i18n entry
    // TODO: no grinder connection signal exists; static placeholder.
    { label: '磨豆机', connected: false }, // TODO: i18n entry
  ];
}

const RAIL_LABELS = {
  '/': '首页',
  '/profiles': '方案',
  '/history': '历史',
  '/beans': '豆仓',
  '/analyzer': '分析',
  '/statistics': '统计',
  '/settings': '设置',
  '/app-settings': '应用',
};

// Theme shortcut (user 2026-12-31): cycle 浅色 -> 深色 -> 跟随系统
// from the rail / drawer / narrow top-right, no trip to settings.
// Shares themeManager storage with the settings select, so both
// stay in sync and the choice persists.
const THEME_CYCLE = [
  { value: 'hoyi-light', label: '浅色', icon: faSun },
  { value: 'hoyi', label: '深色', icon: faMoon },
  { value: 'hoyi-system', label: '跟随', icon: faCircleHalfStroke },
];

export function ThemeCycleButton({ variant = 'rail' }) {
  const [theme, setTheme] = useState(getStoredTheme);
  useEffect(() => {
    const onChange = event => setTheme(event.detail || getStoredTheme());
    window.addEventListener('gaggimate-theme-change', onChange);
    return () => window.removeEventListener('gaggimate-theme-change', onChange);
  }, []);
  const current = THEME_CYCLE.find(item => item.value === theme) || THEME_CYCLE[0];
  const next = THEME_CYCLE[(THEME_CYCLE.indexOf(current) + 1) % THEME_CYCLE.length];
  const cycle = () => setStoredTheme(next.value);
  if (variant === 'floating') {
    return (
      <button
        type='button'
        onClick={cycle}
        aria-label={`主题：${current.label}，点按切换到${next.label}`}
        title={`主题：${current.label}`}
        className='border-base-content/15 bg-base-100/65 fixed top-[calc(env(safe-area-inset-top)+0.75rem)] right-[calc(env(safe-area-inset-right)+1rem)] z-40 flex h-11 w-11 items-center justify-center rounded-full border shadow-sm backdrop-blur-md md:hidden landscape:hidden'
      >
        <FontAwesomeIcon icon={current.icon} />
      </button>
    );
  }
  if (variant === 'drawer') {
    return (
      <button
        type='button'
        onClick={cycle}
        aria-label={`主题：${current.label}，点按切换到${next.label}`}
        className='btn btn-md text-base-content hover:text-base-content hover:bg-base-content/10 h-12 w-full justify-start gap-3 border-none bg-transparent px-3'
      >
        <FontAwesomeIcon icon={current.icon} />
        <span>主题 · {current.label}</span>
      </button>
    );
  }
  return (
    <button
      type='button'
      onClick={cycle}
      aria-label={`主题：${current.label}，点按切换到${next.label}`}
      title={`主题：${current.label}`}
      className='text-base-content/70 hover:bg-base-content/10 hover:text-base-content flex h-[52px] w-14 flex-col items-center justify-center gap-1 rounded-2xl'
    >
      <FontAwesomeIcon icon={current.icon} />
      <span className='text-[10px] leading-none font-medium'>{current.label}</span>
    </button>
  );
}

function DeviceDots() {
  const { t } = useLingui();
  const devices = useDevices();
  const short = { Machine: '机器', 咖啡机: '机器', 蓝牙秤: '蓝牙秤', 磨豆机: '磨豆机' };
  return (
    <div className='flex flex-col items-center gap-2.5' aria-label='设备状态'>
      {devices.map(d => (
        <span
          key={d.label}
          className='flex flex-col items-center gap-0.5'
          title={`${d.label}: ${d.connected ? t`Connected` : t`Not connected`}`}
        >
          <span className='flex items-center gap-1'>
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${d.connected ? 'bg-success' : 'bg-base-content/25'}`}
            />
            <span className='text-xs leading-none font-medium whitespace-nowrap'>
              {short[d.label] ?? d.label}
            </span>
          </span>
          <span
            className={`text-xs leading-none whitespace-nowrap ${d.connected ? 'text-success' : 'text-base-content/70'}`}
          >
            {d.connected ? t`Connected` : t`Not connected`}
          </span>
        </span>
      ))}
    </div>
  );
}

function DeviceStatusList() {
  const { t } = useLingui();
  const devices = useDevices();
  return (
    <div className='border-base-content/10 flex flex-col gap-3 border-t pt-4'>
      {devices.map(d => (
        <div key={d.label} className='flex items-center justify-between gap-2 text-base'>
          <span className='font-medium'>{d.label}</span>
          <span className='flex items-center gap-1.5'>
            <span
              className={`h-2 w-2 rounded-full ${d.connected ? 'bg-success' : 'bg-base-content/25'}`}
            />
            <span
              className={`text-sm ${d.connected ? 'text-success font-medium' : 'text-base-content/70'}`}
            >
              {d.connected ? t`Connected` : t`Not connected`}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

const NAVIGATION_SECTIONS = [
  {
    id: 'dashboard',
    items: [
      {
        label: msg`Dashboard`,
        link: '/',
        icon: faHome,
        editLink: '/dashboard-settings',
        editIcon: faPencil,
      },
    ],
  },
  {
    id: 'analysis',
    items: [
      { label: msg`Profiles`, link: '/profiles', icon: faList },
      { label: msg`Shot History`, link: '/history', icon: faTimeline },
      // TODO: i18n entry; bean stock is browser-local (no machine API).
      { label: '豆仓', link: '/beans', icon: faJar },
      { label: msg`Shot Analyzer`, link: '/analyzer', icon: faMagnifyingGlassChart },
      { label: msg`Statistics`, link: '/statistics', icon: faChartSimple },
    ],
  },
  {
    id: 'settings',
    items: [
      { label: isApp ? msg`Device Settings` : msg`Settings`, link: '/settings', icon: faCog },
    ],
  },
];

function DashboardModeDropdown({ editLink, editIcon, editActive, isActive }) {
  const { t } = useLingui();
  const mode = dashboardModeSignal.value;

  // daisyUI dropdowns are focus-driven — blur to close after a selection.
  const selectMode = value => {
    setDashboardMode(value);
    document.activeElement?.blur();
  };

  const options = [
    { value: DASHBOARD_MODES.SIMPLE, label: t({ message: 'Simple', context: 'dashboard view' }) },
    {
      value: DASHBOARD_MODES.ADVANCED,
      label: t({ message: 'Advanced', context: 'dashboard view' }),
    },
  ];

  return (
    <div className='dropdown dropdown-end h-full'>
      {/* div+tabindex instead of <button>: Safari doesn't focus buttons on click,
          which daisyUI's focus-driven dropdown relies on. */}
      <div
        tabIndex={0}
        role='button'
        aria-label={t`Dashboard view`}
        title={t`Dashboard view`}
        className={`flex h-full cursor-pointer items-center justify-center rounded-r-full px-2.5 ${
          editActive || isActive
            ? 'bg-primary text-primary-content'
            : 'text-base-content/70 hover:bg-base-content/10 hover:text-base-content bg-transparent'
        }`}
      >
        <FontAwesomeIcon icon={editIcon} className='h-3 w-3' />
      </div>
      <ul
        tabIndex={0}
        className='dropdown-content menu bg-base-100 rounded-box border-base-content/10 z-10 mt-2 w-44 border p-2'
      >
        {options.map(option => (
          <li key={option.value}>
            <button type='button' onClick={() => selectMode(option.value)}>
              <span className='flex-grow'>{option.label}</span>
              {mode === option.value && <FontAwesomeIcon icon={faCheck} className='h-3 w-3' />}
            </button>
          </li>
        ))}
        <li>
          <a href={editLink} onClick={() => selectMode(DASHBOARD_MODES.CUSTOM)}>
            <span className='flex-grow'>
              <Trans>Customize</Trans>
            </span>
            {mode === DASHBOARD_MODES.CUSTOM && (
              <FontAwesomeIcon icon={faCheck} className='h-3 w-3' />
            )}
          </a>
        </li>
      </ul>
    </div>
  );
}

function RailItem({ icon, label, link, isUnread = false }) {
  const { path } = useLocation();
  const isActive = link === '/' ? path === link : path === link || path.startsWith(`${link}/`);
  return (
    <a
      href={link}
      aria-label={label}
      aria-current={isActive ? 'page' : undefined}
      title={label}
      className={`relative flex h-[52px] w-14 flex-col items-center justify-center gap-1 rounded-2xl transition-colors ${
        isActive
          ? 'bg-primary text-primary-content'
          : 'text-base-content/70 hover:bg-base-content/10 hover:text-base-content'
      }`}
    >
      <FontAwesomeIcon size='md' icon={icon} />
      <span className='text-[10px] leading-none font-medium'>{RAIL_LABELS[link] ?? label}</span>
      {isUnread && <span className='status status-warning absolute top-1.5 right-1.5' />}
    </a>
  );
}

function DrawerItem({ icon, label, link, editLink, editIcon, isUnread = false }) {
  const { path } = useLocation();
  const isActive = path === link;
  const editActive = path === editLink;
  const editLinkEnabled = editLink && editIcon;
  const commonClasses = `btn btn-md h-12 border-none ${editLinkEnabled ? 'rounded-l-full rounded-r-none' : 'rounded-full'}`;
  const className = `${commonClasses} ${
    isActive
      ? 'bg-primary text-primary-content hover:bg-primary hover:text-primary-content justify-start gap-3 px-3'
      : 'text-base-content hover:text-base-content hover:bg-base-content/10 justify-start gap-3 bg-transparent px-3'
  }`;
  return (
    <div className='flex h-12 w-full flex-row'>
      <a
        href={link}
        className={`relative flex-grow ${className}`}
        aria-current={isActive ? 'page' : undefined}
      >
        <FontAwesomeIcon size='md' icon={icon} />
        {isUnread && <span className='status status-warning absolute top-1.5 right-3' />}
        <span>{label}</span>
      </a>
      {editLinkEnabled && (
        <DashboardModeDropdown
          editLink={editLink}
          editIcon={editIcon}
          editActive={editActive}
          isActive={isActive}
        />
      )}
    </div>
  );
}

export function Navigation({ collapsed = true, onToggleCollapsed }) {
  const { t, i18n } = useLingui();
  const loc = useLocation();

  // Close the drawer when the route changes (any width: it is an overlay).
  const previousPathRef = useRef(loc.path);
  useEffect(() => {
    const pathChanged = previousPathRef.current !== loc.path;
    previousPathRef.current = loc.path;
    if (pathChanged && !collapsed) onToggleCollapsed();
  }, [loc.path, collapsed, onToggleCollapsed]);

  const items = NAVIGATION_SECTIONS.flatMap(section => section.items);

  return (
    <>
      {/* Slim icon rail (md+). On narrow screens the FAB opens the drawer. */}
      <aside
        className='sidebar border-base-content/10 bg-base-100 hidden w-20 shrink-0 flex-col items-center gap-1.5 border-r px-2 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] md:flex landscape:flex'
        aria-label='导航'
      >
        {/* TODO: project name TBD; keep existing GaggiMate logo for now. */}
        <a
          href='/'
          aria-label='GaggiMate'
          title='GaggiMate'
          className='mb-2 flex h-12 w-14 items-center justify-center'
        >
          <GmLogoIcon width={30} height={30} />
        </a>
        <nav className='flex flex-col items-center gap-1.5'>
          {items.map(item => (
            <RailItem
              key={item.link}
              icon={item.icon}
              link={item.link}
              label={typeof item.label === 'string' ? item.label : i18n._(item.label)}
              isUnread={item.link === '/settings' && update.value}
            />
          ))}
          {isApp && <RailItem icon={faMobileScreen} link='/app-settings' label={t`App Settings`} />}
        </nav>
        <div className='flex-grow' />
        <ThemeCycleButton />
        <DeviceDots />
        <button
          type='button'
          onClick={onToggleCollapsed}
          className='text-base-content/70 hover:bg-base-content/10 hover:text-base-content mt-2 flex h-[52px] w-14 flex-col items-center justify-center gap-1 rounded-2xl'
          aria-label={t`Expand navigation`}
          title={t`Expand navigation`}
        >
          <FontAwesomeIcon icon={faAnglesRight} />
          <span className='text-[10px] leading-none font-medium'>展开</span>
        </button>
      </aside>

      {/* Drawer overlay: labelled navigation + device status. */}
      {!collapsed && (
        <>
          <div
            className='fixed inset-0 z-9998 cursor-pointer backdrop-blur-sm backdrop-brightness-50'
            onClick={onToggleCollapsed}
          />
          <aside className='sidebar border-base-content/10 bg-base-100 fixed top-0 left-0 z-9999 flex h-dvh w-[260px] flex-col overflow-y-auto border-r px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]'>
            <div className='mb-4 flex h-12 items-center gap-3'>
              <GmLogoIcon width={30} height={30} />
              <span className='text-lg font-semibold tracking-tight'>GaggiMate</span>
            </div>
            <nav className='space-y-2'>
              {items.map(item => (
                <DrawerItem
                  key={item.link}
                  {...item}
                  label={typeof item.label === 'string' ? item.label : i18n._(item.label)}
                  isUnread={item.link === '/settings' && update.value}
                />
              ))}
              {isApp && (
                <>
                  <DrawerItem icon={faMobileScreen} label={t`App Settings`} link='/app-settings' />
                  <MachineSwitcher collapsed={false} />
                </>
              )}
            </nav>
            <div className='flex-grow' />
            <div className='mb-2 flex flex-row items-center gap-2'>
              <a
                aria-label='github'
                rel='noopener noreferrer'
                href='https://github.com/jniebuhr/gaggimate'
                target='_blank'
                className='btn btn-circle text-base-content/70 hover:bg-base-content/10 hover:text-base-content h-11 w-11 border-none bg-transparent'
              >
                <FontAwesomeIcon icon={faGithub} />
              </a>
              <a
                aria-label='discord'
                rel='noopener noreferrer'
                href='https://discord.gaggimate.eu/'
                target='_blank'
                className='btn btn-circle text-base-content/70 hover:bg-base-content/10 hover:text-base-content h-11 w-11 border-none bg-transparent'
              >
                <FontAwesomeIcon icon={faDiscord} />
              </a>
            </div>
            <DeviceStatusList />
            <ThemeCycleButton variant='drawer' />
            <button
              type='button'
              onClick={onToggleCollapsed}
              className='btn btn-md text-base-content hover:text-base-content hover:bg-base-content/10 mt-4 h-12 w-full justify-start gap-3 border-none bg-transparent px-3'
              aria-label={t`Collapse navigation`}
              title={t`Collapse navigation`}
            >
              <FontAwesomeIcon icon={faAnglesLeft} />
              <span>
                <Trans>Collapse</Trans>
              </span>
            </button>
          </aside>
        </>
      )}
    </>
  );
}
