import { useAppStore } from '../../store/index.js';
import { selectSettingsTab } from '../Settings/settingsTabs.js';
import { Kiosk } from './index.jsx';

/**
 * The hidden `kiosk` page: the kiosk screen inside the normal app, for a
 * manager to try it before turning a computer into the kiosk (Settings → Network & Sync →
 * Attendance Kiosk → Preview). Nothing is locked; "Close preview" goes back.
 */
export function KioskPreview() {
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  return (
    <div className="kiosk-preview-page">
      <Kiosk preview onExitPreview={() => { selectSettingsTab('network'); setActiveModule('settings'); }} />
    </div>
  );
}
