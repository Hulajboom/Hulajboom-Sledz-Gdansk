import { t } from '../../i18n.js';
import { createPageShell } from './pageShell.js';

/** @returns {{ element: HTMLElement, refresh?: () => void }} */
export function createCalendarPage() {
  return {
    element: createPageShell({ name: 'calendar', title: () => t('calendar.title'), text: () => t('calendar.text') }),
  };
}
