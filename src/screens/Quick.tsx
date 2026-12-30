import { useRef, useState } from 'react';
import { mergeItems } from '../logic/merge';
import { VoiceSheet } from './Voice';
import { pushState } from '../push';
import { useStore } from '../store';
import { addOneOff, asNewest, finishShop, progress, weeklyOrder } from '../logic/shopping';
import { FinishButton } from './Shop';
import { go } from '../route';
import { HomeButton, Menu, Stepper, Svg } from '../components';

/** Weekly (bodega) list: an ongoing list both partners add to. Independent of the should list and the monthly list. */
export function QuickScreen() {
  const { quick, setQuick, askConfirm, showToast } = useStore();
  const [scanning, setScanning] = useState(false);
  const [voice, setVoice] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const onPhoto = async (file: File | undefined) => {
    if (!file || scanning) return;
    setScanning(true);
    try {
      const { scanList } = await import('../ai');
      const items = await scanList(file);
      let added = 0;
      setQuick((p) => { const r = mergeItems(p, items); added = r.added; return r.list; });
      showToast(items.length === 0 ? 'לא נמצאו פריטים בתמונה' : added ? `נוספו ${added} פריטים מהתמונה` : 'כל הפריטים כבר ברשימה');
    } catch (e) {
      console.warn('[kniot] scan', e);
      showToast(!navigator.onLine ? 'אין חיבור לאינטרנט' : String(e).includes('timeout') ? 'לוקח יותר מדי זמן. נסו שוב.' : 'לא הצלחנו לקרוא את התמונה. נסו שוב.');
    } finally {
      setScanning(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const [menu, setMenu] = useState(false);
  const [val, setVal] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const { done, total, ratio } = progress(quick);

  const toggle = (id: string) => setQuick((p) => ({ ...p, lines: p.lines.map((l) => (l.id === id ? { ...l, checked: !l.checked } : l)) }));
  const setQty = (id: string, qty: number) => setQuick((p) => ({ ...p, lines: p.lines.map((l) => (l.id === id ? { ...l, qty } : l)) }));
  const [editing, setEditing] = useState<string | null>(null);
  const sendHeadsUp = (id: string) => {
    if (pushState() !== 'on') { showToast('קודם מפעילים התראות במסך הבית ← התראות'); return; }
    setQuick((p) => ({ ...p, lines: p.lines.map((l) => (l.id === id ? { ...l, sent: true, sentAt: Date.now() } : l)) }));
    showToast('נשלחה התראה לשני הטלפונים');
  };
  const cancelEdit = useRef(false);
  const rename = (id: string, raw: string) => {
    const name = raw.trim().replace(/\s+/g, ' ');
    if (!cancelEdit.current && name) setQuick((p) => ({ ...p, lines: p.lines.map((l) => (l.id === id && l.name !== name ? { ...l, name } : l)) }));
    cancelEdit.current = false;
    setEditing(null);
  };
  const remove = (id: string) => setQuick((p) => ({ ...p, lines: p.lines.filter((l) => l.id !== id) }));
  const add = () => {
    const r = addOneOff(quick, val);
    if (r.outcome === 'ignored') return;
    if (r.outcome !== 'highlight') {
      setQuick(r.outcome === 'unchecked' && r.lineId ? asNewest(r.list, r.lineId) : r.list);
      scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (r.lineId && r.outcome !== 'added') {
      setFlash(r.lineId);
      window.setTimeout(() => setFlash(null), 1200);
      if (r.outcome === 'highlight') document.getElementById(`line-${r.lineId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    setVal('');
    inputRef.current?.focus();
  };
  const finish = () => {
    const left = total - done;
    setQuick((p) => finishShop(p));
    showToast(left ? `הקנייה הסתיימה · ${left === 1 ? 'פריט אחד נשאר' : `${left} פריטים נשארו`} ברשימה` : 'הקנייה הסתיימה');
    go('welcome');
  };
  const clearAll = () =>
    askConfirm({ title: 'לנקות את כל הרשימה?', confirmLabel: 'ניקוי', destructive: true, onConfirm: () => setQuick((p) => ({ ...p, lines: [] })) });

  return (
    <div className="screen">
      <header className="head">
        <div className="head-top">
          <div className="head-start"><span className="eyebrow">שבועי · מכולת</span></div>
          <div className="head-actions"><button className="text-btn" disabled={!total} onClick={clearAll}>ניקוי</button><HomeButton />
            <button className="icon-btn" aria-label="עוד פעולות" aria-haspopup="menu" onClick={() => setMenu(true)}>
              <Svg size={20}><circle cx="5" cy="12" r="1.4" fill="currentColor" /><circle cx="12" cy="12" r="1.4" fill="currentColor" /><circle cx="19" cy="12" r="1.4" fill="currentColor" /></Svg>
            </button></div>
        </div>
        <h1 className="title">לקנייה</h1>
        <p className="sub" aria-live="polite">{done} מתוך {total} נקנה</p>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}><div style={{ inlineSize: `${ratio * 100}%` }} /></div>
      </header>
      <Menu open={menu} onClose={() => setMenu(false)}>
        <button role="menuitem" className="danger" disabled={!total} onClick={() => { setMenu(false); clearAll(); }}>ניקוי הרשימה</button>
      </Menu>
      <form className="quick top" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <div className="field-wrap">
          <input ref={inputRef} className="field" value={val} onChange={(e) => setVal(e.target.value)} placeholder="הוספת פריט…" aria-label="פריט חדש" />
          <div className="field-icons">
            <button type="button" className={scanning ? 'busy' : ''} aria-label="הוספה מתמונה של רשימה" disabled={scanning} onPointerDown={(e) => e.preventDefault()} onClick={() => fileRef.current?.click()}>
              <Svg size={21}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></Svg>
            </button>
            <button type="button" aria-label="הוספה בקול" disabled={scanning} onPointerDown={(e) => e.preventDefault()} onClick={() => setVoice(true)}>
              <Svg size={21}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></Svg>
            </button>
          </div>
        </div>
        <button className="add" type="submit" aria-label="הוספה" onPointerDown={(e) => e.preventDefault()}>+</button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void onPhoto(e.target.files?.[0])} />
      </form>
      <div className="scroll" ref={scrollRef}>
        {scanning && (
          <div className="scan-loading" role="status" aria-live="polite">
            <span className="spinner" aria-hidden="true" />
            <div><b>קורא את הרשימה מהתמונה…</b><span>כמה שניות…</span></div>
          </div>
        )}
        {total === 0 && !scanning && <div className="empty"><h2>הרשימה ריקה</h2><p>הוסיפו פריטים בשדה למעלה. כל מה שחסר במהלך השבוע.</p></div>}
        <section className={quick.lines.length ? "list-card" : ""} aria-label="פריטים">
          {weeklyOrder(quick.lines).map((l) => (
            <div id={`line-${l.id}`} className={`line${l.checked ? ' done' : ''}${flash === l.id ? ' flash' : ''}`} key={l.id}>
              <div className="lrow">
                <label className="chk-hit"><input type="checkbox" className="chk" aria-label={`סימון ${l.name}`} checked={l.checked} onChange={() => toggle(l.id)} /></label>
                {editing === l.id ? (
                  <input
                    className="lname-edit" defaultValue={l.name} autoFocus aria-label={`שינוי שם ${l.name}`}
                    onFocus={(e) => e.currentTarget.select()}
                    onBlur={(e) => rename(l.id, e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') { cancelEdit.current = true; e.currentTarget.blur(); }
                    }}
                  />
                ) : (
                  <button type="button" className="lname" aria-label={`עריכת ${l.name}`} onClick={() => setEditing(l.id)}>{l.name}</button>
                )}
                {l.sent && !l.checked && <span className="sent-chip" aria-label="נשלחה התראה"><Svg size={13}><path d="M4 5h16v11H9l-5 4z" /></Svg>נשלח</span>}
              </div>
              {!l.sent && !l.checked && (
                <button className="icon-btn send-btn" aria-label={`שליחת התראה על ${l.name}`} onClick={() => sendHeadsUp(l.id)}>
                  <Svg size={19}><path d="M4 5h16v11H9l-5 4z" /></Svg>
                </button>
              )}
              <Stepper compact value={l.qty} min={1} label={`כמות ${l.name}`} onChange={(n) => setQty(l.id, n)} />
              <button className="icon-btn" style={{ margin: 0 }} aria-label={`הסרת ${l.name}`} onClick={() => remove(l.id)}>
                <Svg size={18}><path d="M6 6l12 12M18 6L6 18" /></Svg>
              </button>
            </div>
          ))}
        </section>
        {scanning && [0, 1, 2].map((i) => <div key={i} className="line skeleton" aria-hidden="true"><i /><i /></div>)}
      </div>
      {done > 0 && <FinishButton done={done} total={total} onClick={finish} />}
      {voice && <VoiceSheet onClose={() => setVoice(false)} />}
    </div>
  );
}
