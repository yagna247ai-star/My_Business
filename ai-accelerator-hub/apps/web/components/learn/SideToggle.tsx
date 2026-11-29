'use client';
/** Show or hide the day page's help panel; when hidden the lesson uses the full width. Remembered on this device. */
import { useEffect, useState } from 'react';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { useT } from '@/components/i18n/I18nProvider';

export function SideToggle() {
  const t = useT();
  const [off, setOff] = useState(false);
  useEffect(() => { try { setOff(localStorage.getItem('daySide') === 'off'); } catch { /* storage blocked: stays open */ } }, []);
  useEffect(() => { document.querySelector('.day-layout')?.setAttribute('data-side', off ? 'off' : 'on'); }, [off]);
  const flip = () => { const n = !off; setOff(n); try { localStorage.setItem('daySide', n ? 'off' : 'on'); } catch { /* ignore */ } };
  return (
    <button type="button" className="btn btn-soft btn-sm day-side-toggle" onClick={flip} aria-pressed={off}>
      {off ? <PanelRightOpen size={15} aria-hidden="true" /> : <PanelRightClose size={15} aria-hidden="true" />} {off ? t('Show help panel') : t('Hide help panel')}
    </button>
  );
}
