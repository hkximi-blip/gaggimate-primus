import { t } from '@lingui/core/macro';
import { safeStorage } from './safeStorage.js';

const THEME_STORAGE_KEY = 'gaggimate-daisyui-theme';
const AVAILABLE_THEMES = [
  'system',
  'light',
  'dark',
  'coffee',
  'nord',
  'hoyi',
  'hoyi-light',
  'hoyi-system',
];

const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

export function getSystemTheme() {
  return mediaQuery.matches ? 'dark' : 'light';
}

export function getHoyiSystemTheme() {
  return mediaQuery.matches ? 'hoyi' : 'hoyi-light';
}

export function getStoredTheme() {
  try {
    const stored = safeStorage.getItem(THEME_STORAGE_KEY);
    // V2 default: light HOYI. Dark (hoyi) and follow-system
    // (hoyi-system / system) remain selectable in settings.
    return stored && AVAILABLE_THEMES.includes(stored) ? stored : 'hoyi-light';
  } catch (error) {
    console.warn('Failed to get stored theme:', error);
    return 'hoyi-light';
  }
}

export function setStoredTheme(theme) {
  try {
    if (AVAILABLE_THEMES.includes(theme)) {
      safeStorage.setItem(THEME_STORAGE_KEY, theme);
      applyTheme(theme);
      // Keep every theme control (rail button, settings select)
      // in sync without a reload.
      window.dispatchEvent(new CustomEvent('gaggimate-theme-change', { detail: theme }));
      return true;
    }
    return false;
  } catch (error) {
    console.warn('Failed to set stored theme:', error);
    return false;
  }
}

export function applyTheme(theme) {
  if (!AVAILABLE_THEMES.includes(theme)) {
    return;
  }
  const actualTheme =
    theme === 'system' ? getSystemTheme() : theme === 'hoyi-system' ? getHoyiSystemTheme() : theme;
  document.documentElement.setAttribute('data-theme', actualTheme);
}

export function getAvailableThemes() {
  const labels = {
    system: t({ message: 'System', context: 'theme' }),
    light: t({ message: 'Light', context: 'theme' }),
    dark: t({ message: 'Dark', context: 'theme' }),
    coffee: t({ message: 'Coffee', context: 'theme' }),
    hoyi: 'HOYI',
    'hoyi-light': 'HOYI Light',
    // TODO: move to i18n catalogs with the other theme labels.
    'hoyi-system': 'HOYI System',
  };
  return AVAILABLE_THEMES.map(theme => ({
    value: theme,
    label: labels[theme] ?? theme.charAt(0).toUpperCase() + theme.slice(1),
  }));
}

function onSystemThemeChange() {
  const stored = getStoredTheme();
  if (stored === 'system' || stored === 'hoyi-system') {
    applyTheme(stored);
  }
}

// Initialize theme on load
export function initializeTheme() {
  const theme = getStoredTheme();
  mediaQuery.addEventListener('change', onSystemThemeChange);
  applyTheme(theme);
}

// Simple function to handle theme change from select element
export function handleThemeChange(event) {
  const theme = event.target.value;
  setStoredTheme(theme);
}
