import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { starterShould } from '../logic/starter';
import type { ShouldList } from '../logic/types';
import { isIOSBrowser } from '../route';
import { ShareIcon, Svg } from '../components';
import { progress } from '../logic/shopping';
import { when } from '../logic/when';
import { BusySheet, VoiceSheet } from './Voice';
import { NotifySheet } from './Notify';
import { pushState } from '../push';
import { mergeItems } from '../logic/merge';

const Chev = () => <Svg size={18}><path d="M15 6l-6 6 6 6" /></Svg>;
import { THEMES, applyTheme, loadTheme, saveTheme } from '../theme';

export function WelcomeScreen() {
  const { should, quick, setQuick, counts, shop, checkMeta, setShould, showToast, sync } = useStore();
  const [theme, setTheme] = useState(loadTheme);
  const [skinsOpen, setSkinsOpen] = useState(false);
  const [voice, setVoice] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!quickOpen) return; const t = window.setTimeout(() => setQuickOpen(false), 6000); return () => window.clearTimeout(t); }, [quickOpen]);
  const photoRef = useRef<HTMLInputElement>(null);
  const onPhoto = async (file: File) => {
    setBusy(true);
    try {
      const { scanList } = await import('../ai');
      const items = await scanList(file);
      let added = 0;
      setQuick((p) => { const r = mergeItems(p, items); added = r.added; return r.list; });
      showToast(items.length === 0 ? 'לא נמצאו פריטים בתמונה' : added ? `נוספו ${added} פריטים לרשימה השבועית` : 'כל הפריטים כבר ברשימה');
    } catch (e) {
      console.warn('[kniot] scan', e);
      showToast(!navigator.onLine ? 'אין חיבור לאינטרנט' : String(e).includes('timeout') ? 'לוקח יותר מדי זמן. נסו שוב.' : 'לא הצלחנו לקרוא את התמונה. נסו שוב.');
    } finally { setBusy(false); }
  };

  const apply = (s: ShouldList, msg: string) => { setShould(s); showToast(msg); };
  const fresh = (s: ShouldList): ShouldList => ({ ...s, updatedAt: new Date().toISOString() });
  const pick = (id: string) => { setTheme(applyTheme(id)); saveTheme(id); };

  const wk = progress(quick);
  const mo = progress(shop);
  const counted = Object.keys(counts).length > 0;
  const step1 = checkMeta.dirty && counted
    ? { text: 'יש שינויים שלא נשמרו', cls: 'st-warn' }
    : checkMeta.savedAt
      ? { text: `נשמרה ${when(checkMeta.savedAt)}`, cls: 'st-ok' }
      : { text: counted ? 'בתהליך' : 'התחלת בדיקה חדשה', cls: '' };
  const step2 = mo.total === 0 ? 'אין רשימה פתוחה'
    : mo.done ? `נשארו ${mo.total - mo.done} מתוך ${mo.total}`
      : checkMeta.savedAt ? `${mo.total} לקנייה` : `${mo.total} נשארו מהפעם הקודמת`;

  return (
    <div className="screen">
      <div className="center home">
        <div className="home-head">
          <h1>קניות</h1>
          <span className={`sync-dot ${sync}`} role="status">{sync === 'live' ? 'מסונכרן' : sync === 'connecting' ? 'מתחבר…' : 'לא מחובר'}</span>
        </div>
        {sync === 'offline' && <p className="offline-note">השינויים נשמרים בטלפון ויסתנכרנו כשיחזור החיבור.</p>}
        <div className="stack" style={{ gap: 14 }}>
          <div className="home-card primary">
            <a className="hc-link" href="#/quick">
            <span className="hc-icon" aria-hidden="true"><Svg size={24}><path d="M5 10h14l-1.5 9.2a1.5 1.5 0 01-1.5 1.3H8a1.5 1.5 0 01-1.5-1.3z" /><path d="M9 10l3-6 3 6" /></Svg></span>
            <span className="hc-text"><b>שבועי · מכולת</b><span>{wk.total === 0 ? 'הרשימה ריקה' : wk.done ? `${wk.done} כבר בעגלה` : 'מה שחסר במהלך השבוע'}</span></span>
            {wk.total > 0 && !quickOpen && <span className="hc-count"><strong>{wk.total - wk.done}</strong><small>לקנות</small></span>}
            </a>
            {quickOpen ? (
              <div className="hc-actions">
                <button className="hc-mic" aria-label="הוספה מתמונה של רשימה" onClick={() => { setQuickOpen(false); photoRef.current?.click(); }}>
                  <Svg size={22}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></Svg>
                </button>
                <button className="hc-mic" aria-label="הוספה בקול" onClick={() => { setQuickOpen(false); setVoice(true); }}>
                  <Svg size={22}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></Svg>
                </button>
              </div>
            ) : (
              <button className="hc-mic" aria-label="הוספה מהירה לרשימה השבועית" aria-expanded={false} onClick={() => setQuickOpen(true)}>
                <Svg size={24}><path d="M12 5v14M5 12h14" /></Svg>
              </button>
            )}
            <input ref={photoRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onPhoto(f); }} />
          </div>
          <div className="home-card month">
            <div className="hc-title">
              <span className="hc-icon" aria-hidden="true"><Svg size={24}><path d="M4 9l1.5-5h13L20 9" /><path d="M4 9h16v2a2.7 2.7 0 01-5.3 0 2.7 2.7 0 01-5.4 0A2.7 2.7 0 014 11z" /><path d="M5 12.5V20h14v-7.5" /><path d="M10 20v-4h4v4" /></Svg></span>
              <b>חודשי · סופר</b>
            </div>
            {should ? (
              <>
                <div className="hc-progress" aria-hidden="true"><i className={checkMeta.savedAt || mo.total ? 'on' : ''} /><i className={mo.total && mo.done === mo.total ? 'on' : mo.done ? 'half' : ''} /></div>
                <a className="step-row" href="#/check">
                  <div><em>1. בדיקת מלאי</em><span className={step1.cls}>{step1.cls === 'st-ok' && '✓ '}{step1.text}</span></div>
                  <Chev />
                </a>
                <a className="step-row" href="#/shop">
                  <div><em>2. רשימת קניות</em><span>{step2}</span></div>
                  <Chev />
                </a>
              </>
            ) : (
              <button className="step-row" onClick={() => apply(fresh(starterShould()), 'נטענה רשימת התחלה')}>
                <div><em>להתחלה: רשימת ״מה צריך״</em><span>5 קטגוריות ו־20 פריטים בסיסיים, אפשר לערוך אחר כך</span></div>
                <Chev />
              </button>
            )}
          </div>
        </div>
        <div className="home-links">
          {should && <a className="link-btn" href="#/should">עריכת מה צריך</a>}
          <button className="link-btn" onClick={() => setNotifyOpen(true)}>התראות{pushState() === 'on' ? ' ✓' : ''}</button>
          <button className="link-btn" aria-expanded={skinsOpen} aria-controls="skin-grid" onClick={() => setSkinsOpen((v) => !v)}>{skinsOpen ? 'הסתרת עיצובים' : 'עיצוב'}</button>
        </div>
        <div className="skins">
          {skinsOpen && (
            <div className="skin-grid" id="skin-grid">
              {THEMES.map((t) => (
                <button key={t.id} className="skin" aria-pressed={theme === t.id} onClick={() => pick(t.id)}>
                  <span className="swatch" style={{ background: t.bg }} aria-hidden="true">
                    <i style={{ background: t.card, border: `1px solid ${t.ink}33` }} />
                    <i style={{ background: t.accent }} />
                    <i className="bar" style={{ background: t.ink }} />
                  </span>
                  {t.name}
                </button>
              ))}
            </div>
          )}
        </div>
        {isIOSBrowser() && (
          <div className="hint"><ShareIcon size={18} /><span>להוספה למסך הבית: שיתוף ← הוסף למסך הבית</span></div>
        )}
      </div>
      {voice && <VoiceSheet onClose={() => setVoice(false)} />}
      {notifyOpen && <NotifySheet onClose={() => setNotifyOpen(false)} />}
      {busy && <BusySheet text="קורא את הרשימה מהתמונה…" />}
    </div>
  );
}
