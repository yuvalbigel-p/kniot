import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { mergeItems } from '../logic/merge';
import { Svg } from '../components';

const MAX_SECONDS = 30;

/** Tap the mic, say the items in Hebrew, tap to stop -> Gemini turns the recording into weekly items. */
export function VoiceSheet({ onClose }: { onClose: () => void }) {
  const { setQuick, showToast } = useStore();
  const [phase, setPhase] = useState<'starting' | 'recording' | 'processing'>('starting');
  const [secs, setSecs] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const cancelled = useRef(false);
  const stream = useRef<MediaStream | null>(null);

  const stopTracks = () => stream.current?.getTracks().forEach((t) => t.stop());

  useEffect(() => {
    let timer = 0;
    (async () => {
      try {
        stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled.current) { stopTracks(); return; }
        const type = ['audio/mp4', 'audio/webm', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported?.(t));
        const r = new MediaRecorder(stream.current, type ? { mimeType: type } : undefined);
        rec.current = r;
        r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
        r.onstop = () => { stopTracks(); if (!cancelled.current) void process(new Blob(chunks.current, { type: r.mimeType })); };
        r.start();
        setPhase('recording');
        timer = window.setInterval(() => setSecs((s) => {
          if (s + 1 >= MAX_SECONDS) r.state === 'recording' && r.stop();
          return s + 1;
        }), 1000);
      } catch (e) {
        console.warn('[kniot] mic', e);
        showToast('אין גישה למיקרופון. אפשרו אותה בהגדרות.');
        onClose();
      }
    })();
    return () => { window.clearInterval(timer); cancelled.current = true; if (rec.current?.state === 'recording') rec.current.stop(); stopTracks(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const process = async (blob: Blob) => {
    setPhase('processing');
    try {
      const { listenList } = await import('../ai');
      const items = await listenList(blob);
      let added = 0;
      setQuick((p) => { const r = mergeItems(p, items); added = r.added; return r.list; });
      showToast(items.length === 0 ? 'לא נשמעו פריטים' : added ? `נוספו ${added === 1 ? 'פריט אחד' : `${added} פריטים`} לרשימה השבועית: ${items.map((i) => i.name).join(', ')}` : 'כל הפריטים כבר ברשימה');
    } catch (e) {
      console.warn('[kniot] voice', e);
      showToast(!navigator.onLine ? 'אין חיבור לאינטרנט' : String(e).includes('timeout') ? 'לוקח יותר מדי זמן. נסו שוב.' : 'לא הצלחנו להבין את ההקלטה. נסו שוב.');
    } finally { onClose(); }
  };

  const stop = () => { if (rec.current?.state === 'recording') rec.current.stop(); };
  const cancel = () => { cancelled.current = true; stop(); stopTracks(); onClose(); };

  return (
    <>
      <div className="backdrop" onClick={phase === 'processing' ? undefined : cancel} />
      <div className="voice-sheet" role="dialog" aria-label="הוספה בקול">
        {phase === 'processing' ? (
          <>
            <span className="spinner big" aria-hidden="true" />
            <b>מוסיף לרשימה…</b>
            <span>כמה שניות…</span>
          </>
        ) : (
          <>
            <button className={`voice-btn${phase === 'recording' ? ' on' : ''}`} aria-label="סיום הקלטה" onClick={stop} disabled={phase !== 'recording'}>
              <Svg size={30}><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none" /></Svg>
            </button>
            <b>{phase === 'recording' ? `מקשיב… 0:${String(secs).padStart(2, '0')}` : 'מפעיל מיקרופון…'}</b>
            <span>אמרו את הפריטים בעברית, ולחצו לסיום</span>
            <button className="link-btn" onClick={cancel}>ביטול</button>
          </>
        )}
      </div>
    </>
  );
}

/** Blocking "working on it" sheet (photo scan started from the home screen). */
export function BusySheet({ text }: { text: string }) {
  return (
    <>
      <div className="backdrop" />
      <div className="voice-sheet" role="status" aria-live="polite">
        <span className="spinner big" aria-hidden="true" />
        <b>{text}</b>
        <span>כמה שניות…</span>
      </div>
    </>
  );
}
