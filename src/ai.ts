/* Photo of a handwritten list, or a spoken recording -> items, via Firebase AI Logic (Gemini Developer API, free tier).
   App Check (reCAPTCHA Enterprise / Fraud Defense key registered for yuvalbigel-p.github.io) is
   enforced on AI Logic, so calls only work from the live site. Loaded lazily to keep startup light. */
import { app } from './sync';

const SITE_KEY = '6LdcES8uAAAAAKFk6fJhaqzfNjMp75SEEdg9yJ95';
export const MODEL = 'gemini-3.5-flash'; // full flash: ~5s on free tier (3.6-flash ~25-60s; flash-lite invented items)

const PROMPT = `זו תמונה של רשימת קניות בכתב יד, בעברית. כל שורה היא פריט נפרד.
המשימה: תמלול מדויק בלבד.
- העתק כל שורה אות באות, בדיוק כפי שנכתבה. אל תנחש, אל תשלים ואל תחליף מילה במילה אחרת, גם אם נראה לך שהתכוונו למשהו אחר.
- אל תוסיף פריטים שלא כתובים, ואל תשמיט שורות.
- אם מספר כתוב בשורה (למשל "2 חלב" או "חלב x2"), שים אותו ב-qty והשאר את שם הפריט בלי המספר. אחרת qty = 1.
- דלג על כיתובים כמו בס״ד / ב״ה בראש הדף, על תאריכים ועל שורות מחוקות.
- אם אין רשימה בתמונה, החזר רשימה ריקה.`;

const VOICE_PROMPT = `זו הקלטה קולית בעברית של פריטים לרשימת קניות.
- החזר כל פריט שנאמר כפריט נפרד, בדיוק במילים שנאמרו. אל תנחש ואל תחליף מוצר במוצר אחר.
- אם נאמרה כמות (למשל "שני חלב", "שלוש עגבניות", "חלב פעמיים"), שים אותה ב-qty והשאר את שם הפריט בלי הכמות. אחרת qty = 1.
- התעלם ממילות פתיחה וקישור כמו "תוסיף", "צריך", "גם", "ו־" בתחילת מילה, "אממ".
- אל תוסיף פריטים שלא נאמרו. אם לא נאמרו פריטים, החזר רשימה ריקה.`;

export interface ScannedItem { name: string; qty: number }

let ready: Promise<(prompt: string, media: { data: string; mimeType: string }) => Promise<ScannedItem[]>> | null = null;

function init() {
  return (ready ??= (async () => {
    const [{ initializeAppCheck, ReCaptchaEnterpriseProvider }, ai] = await Promise.all([import('firebase/app-check'), import('firebase/ai')]);
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(SITE_KEY), isTokenAutoRefreshEnabled: true });
    const { getAI, getGenerativeModel, GoogleAIBackend, Schema } = ai;
    const model = getGenerativeModel(getAI(app, { backend: new GoogleAIBackend() }), {
      model: MODEL,
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: Schema.array({ items: Schema.object({ properties: { name: Schema.string(), qty: Schema.integer() } }) }),
      },
    });
    return async (prompt, media) => {
      const once = () => Promise.race([
        model.generateContent([prompt, { type: 'inlineData', inlineData: media }]),
        new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 45000)),
      ]);
      // The free tier sometimes answers "high demand" (500/503): wait a moment and try once more.
      const r = await once().catch(async (e) => {
        if (!/high demand|\[50[03]/i.test(String(e))) throw e;
        await new Promise((ok) => setTimeout(ok, 2500));
        return once();
      });
      const parsed: unknown = JSON.parse(r.response.text());
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((x) => ({ name: String(x?.name ?? '').trim(), qty: Math.max(1, Math.min(99, Math.round(Number(x?.qty) || 1))) }))
        .filter((x) => x.name);
    };
  })());
}

/** Downscale to keep uploads small (handwriting stays legible at ~2048px). */
async function toJpeg(file: File): Promise<{ data: string; mimeType: string }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.85);
  return { data: url.slice(url.indexOf(',') + 1), mimeType: 'image/jpeg' };
}

export async function scanList(file: File): Promise<ScannedItem[]> {
  const [run, img] = await Promise.all([init(), toJpeg(file)]);
  return run(PROMPT, img);
}

/** Recorded audio -> 16 kHz mono WAV (a format Gemini always accepts, whatever iOS recorded). */
async function toWav(blob: Blob): Promise<{ data: string; mimeType: string }> {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  void ctx.close();
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const buf = new ArrayBuffer(44 + pcm.length * 2); const v = new DataView(buf);
  const w = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  let bin = ''; const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { data: btoa(bin), mimeType: 'audio/wav' };
}

export async function listenList(audio: Blob): Promise<ScannedItem[]> {
  const [run, wav] = await Promise.all([init(), toWav(audio)]);
  return run(VOICE_PROMPT, wav);
}
