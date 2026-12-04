import { useState } from 'react';
import { useStore } from '../store';
import { Sheet } from '../components';
import { AUTO_NOTIFY, enablePush, getMe, nameOf, pushState, setMe, whoFromPinHash, type Who } from '../push';
import { hashPin } from '../sync';
import { isStandalone } from '../route';

/** One-time per phone: allow notifications. Who's on the phone comes from its PIN. */
export function NotifySheet({ onClose }: { onClose: () => void }) {
  const { hid, showToast } = useStore();
  const [who, setWho] = useState<Who | null>(getMe());
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const state = pushState();

  const turnOn = async () => {
    if (!hid) return;
    setBusy(true); setErr('');
    try {
      let me = who;
      if (!me) {
        me = whoFromPinHash(await hashPin(pin));
        if (!me) { setErr('הקוד לא נכון'); setPin(''); return; }
        setMe(me); setWho(me);
      }
      const r = await enablePush(hid, me);
      if (r === 'on') { showToast(`התראות פעילות, ${nameOf(me)}`); onClose(); }
      else showToast(r === 'denied' ? 'ההתראות חסומות. אפשרו אותן בהגדרות ← התראות ← קניות' : 'הטלפון לא תומך בהתראות כאן');
    } catch (e) { console.warn('[kniot] push', e); showToast('לא הצלחנו להפעיל התראות. נסו שוב.'); }
    finally { setBusy(false); }
  };

  return (
    <Sheet title="התראות" onClose={onClose}>
      <p className="note">כשמסמנים פריט ברשימה השבועית ב־💬, שני הטלפונים מקבלים: ״יובב, צריך לקנות חלב״. {AUTO_NOTIFY.join(' ו')} נשלחים אוטומטית. כשמישהו קונה, ההתראה מתחלפת ב־״✓ נקנה״.</p>
      {!isStandalone() && <p className="err-text">התראות עובדות רק מהאפליקציה שעל מסך הבית.</p>}
      {who ? (
        <p className="note"><b>הטלפון של {nameOf(who)}</b>{state === 'on' ? ' · ✓ התראות פעילות' : ''}</p>
      ) : (
        <div className="stack">
          <label className="label" htmlFor="n-pin">הקוד שלך (פעם אחת, כדי לדעת של מי הטלפון)</label>
          <input id="n-pin" className={`field pin-field${err ? ' err' : ''}`} value={pin} inputMode="numeric" type="password" maxLength={8} placeholder="••••"
            onChange={(e) => { setPin(e.target.value.replace(/\D/g, '')); setErr(''); }} />
          {err && <div className="err-text" role="alert">{err}</div>}
        </div>
      )}
      <div className="btn-row">
        <button className="btn primary" disabled={busy || (!who && pin.length < 4)} onClick={() => void turnOn()}>{busy ? 'מפעיל…' : state === 'on' ? 'עדכון' : 'הפעלת התראות'}</button>
        <button className="btn" onClick={onClose}>סגירה</button>
      </div>
    </Sheet>
  );
}
