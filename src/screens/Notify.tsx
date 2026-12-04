import { useState } from 'react';
import { useStore } from '../store';
import { Sheet } from '../components';
import { AUTO_NOTIFY, PEOPLE, enablePush, getMe, pushState, type Who } from '../push';
import { isStandalone } from '../route';

/** One-time per phone: who am I + allow notifications. */
export function NotifySheet({ onClose }: { onClose: () => void }) {
  const { hid, showToast } = useStore();
  const [who, setWho] = useState<Who | null>(getMe());
  const [busy, setBusy] = useState(false);
  const state = pushState();
  const turnOn = async () => {
    if (!hid || !who) return;
    setBusy(true);
    try {
      const r = await enablePush(hid, who);
      if (r === 'on') { showToast('התראות פעילות בטלפון הזה'); onClose(); }
      else showToast(r === 'denied' ? 'ההתראות חסומות. אפשרו אותן בהגדרות ← התראות ← קניות' : 'הטלפון לא תומך בהתראות כאן');
    } catch (e) { console.warn('[kniot] push', e); showToast('לא הצלחנו להפעיל התראות. נסו שוב.'); }
    finally { setBusy(false); }
  };
  return (
    <Sheet title="התראות" onClose={onClose}>
      <p className="note">כשמסמנים פריט ברשימה השבועית ב־💬, שני הטלפונים מקבלים: ״יובל, צריך לקנות חלב״. {AUTO_NOTIFY.join(' ו')} נשלחים אוטומטית. כשמישהו קונה, ההתראה מתחלפת ב־״✓ נקנה״.</p>
      {!isStandalone() && <p className="err-text">התראות עובדות רק מהאפליקציה שעל מסך הבית.</p>}
      <div className="stack">
        <span className="label">מי אני בטלפון הזה?</span>
        <div className="who-row">
          {PEOPLE.map((p) => (
            <button key={p.id} className={`btn${who === p.id ? ' primary' : ''}`} aria-pressed={who === p.id} onClick={() => setWho(p.id)}>{p.name}</button>
          ))}
        </div>
      </div>
      <div className="btn-row">
        <button className="btn primary" disabled={!who || busy} onClick={() => void turnOn()}>{busy ? 'מפעיל…' : state === 'on' ? 'עדכון' : 'הפעלת התראות'}</button>
        <button className="btn" onClick={onClose}>סגירה</button>
      </div>
      {state === 'on' && <p className="note">✓ התראות פעילות בטלפון הזה.</p>}
    </Sheet>
  );
}
