import { useTranslation } from 'react-i18next';
import { useShortcutPreferences } from '../hooks/useAppShortcuts';
import { shortcutAria, shortcutCommands, shortcutLabels } from '../utils/appShortcuts';

const labels = { search: 'shortcuts.search', sync: 'shortcuts.sync', settings: 'preferences.title',
  'clear-completed': 'message_list.clear_completed' };

/** Read-only reference shared with the fixed command dispatcher. */
export function KeyboardShortcuts() {
  const { t } = useTranslation();
  const { config } = useShortcutPreferences();
  const desktop = window.syncaDesktop;
  const mac = desktop ? desktop.platform === 'macOS' : /Mac/.test(navigator.platform);
  const rows = [
    ...shortcutCommands.map(action => ({ label: labels[action], chord: config[action]! })),
    ...(desktop ? [{ label: 'shortcuts.close', chord: mac ? 'Meta+KeyW' : 'Control+KeyW' }] : []),
    ...(desktop?.platform === 'macOS' ? [{ label: 'shortcuts.hide', chord: 'Meta+KeyH' }] : []),
  ];
  return <section className="settings-shortcuts" aria-labelledby="keyboard-shortcuts-heading" aria-describedby="keyboard-shortcuts-note">
    <h3 id="keyboard-shortcuts-heading">{t('shortcuts.title')}</h3>
    <p id="keyboard-shortcuts-note">{t('shortcuts.fixed')}</p>
    <dl>{rows.map(row => <div className="settings-shortcut-row" key={row.label}>
      <dt>{t(row.label)}</dt>
      <dd><span className="shortcut-keys" aria-label={shortcutAria(row.chord)}>{shortcutLabels(row.chord, mac).map(key => <kbd key={key} aria-hidden="true">{key}</kbd>)}</span></dd>
    </div>)}</dl>
  </section>;
}
