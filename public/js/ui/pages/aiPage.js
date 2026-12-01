import { t } from '../../i18n.js';
import { createPageShell } from './pageShell.js';

/** @returns {{ element: HTMLElement, refresh?: () => void }} */
export function createAiPage() {
  return {
    element: createPageShell({ name: 'ai', title: () => t('ai.title'), text: () => t('ai.text') }),
  };
}
