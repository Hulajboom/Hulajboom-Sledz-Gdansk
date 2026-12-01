import { t } from '../../i18n.js';
import { createPageShell } from './pageShell.js';

/** @returns {{ element: HTMLElement, refresh?: () => void }} */
export function createSettingsPage() {
  return {
    element: createPageShell({ name: 'settings', title: () => t('settings.title'), text: () => t('settings.text') }),
  };
}
