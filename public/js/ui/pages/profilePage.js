import { t } from '../../i18n.js';
import { createPageShell } from './pageShell.js';

/** @returns {{ element: HTMLElement, refresh?: () => void }} */
export function createProfilePage() {
  return {
    element: createPageShell({ name: 'profile', title: () => t('profile.title'), text: () => t('profile.text') }),
  };
}
