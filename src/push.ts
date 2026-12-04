/* Heads-up notifications: each phone saves its Web Push subscription in the household
   (households/{hid}.push.<who> = JSON {name, sub}); the Cloudflare Worker `kniot-push`
   sends "<name>, צריך לקנות X" (or "✓ X נקנה", same tag, replacing it) to every saved phone. */
import { doc, updateDoc } from 'firebase/firestore';
import { db } from './sync';

export const WORKER = 'https://kniot-push.yuvalbigel.workers.dev/';
const VAPID_PUBLIC = 'BBifw5e7kwtIn_dALABgGr-nXbtEqAgyryXouCwx_tKCwS6N9Zb6y1mMVsYKv3NiAKW_89lqTWH_IEinUlz56g8';
export const PEOPLE = [{ id: 'yuval', name: 'יובל' }, { id: 'ayelet', name: 'איולת' }] as const;
export type Who = (typeof PEOPLE)[number]['id'];

/** Items that always send a heads-up when added. */
export const AUTO_NOTIFY = ['חלב', 'לחם'];
const norm = (s: string) => s.replace(/[‎‏‪-‮⁦-⁩]/g, '').trim().replace(/\s+/g, ' ');
export const isAuto = (name: string) => AUTO_NOTIFY.includes(norm(name));

const ME = 'kaniyot.me.v1';
/** Who is on this phone, from the PIN it used (sha256("kniot:"+pin), as in sync.ts). Hashes only, never PINs. */
const PIN_OWNER: Record<string, Who> = {
  d6431c827664cbd47c217b64982b085109966b6abaad0a0189df3b8c650c42b2: 'yuval',
  '27f6d3dee0e05a47ead78251f47a207a9d8828ebd3ae2da99ef9e31a95531522': 'ayelet',
};
export const whoFromPinHash = (hash: string): Who | null => PIN_OWNER[hash] ?? null;
export const setMe = (who: Who) => { try { localStorage.setItem(ME, who); } catch { /* ignore */ } };
export const nameOf = (who: Who) => PEOPLE.find((p) => p.id === who)!.name;
export const getMe = (): Who | null => { try { const v = localStorage.getItem(ME); return v === 'yuval' || v === 'ayelet' ? v : null; } catch { return null; } };

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const pushState = (): 'unsupported' | 'off' | 'denied' | 'on' =>
  !pushSupported() ? 'unsupported' : Notification.permission === 'denied' ? 'denied' : Notification.permission === 'granted' && getMe() ? 'on' : 'off';

const key = (b64: string) => { const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4)); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };

/** Must run from a tap. Asks permission, subscribes, saves this phone under `who`. */
export async function enablePush(hid: string, who: Who): Promise<'on' | 'denied' | 'unsupported'> {
  if (!pushSupported()) return 'unsupported';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(VAPID_PUBLIC) });
  const name = PEOPLE.find((p) => p.id === who)!.name;
  await updateDoc(doc(db(), 'households', hid), { [`push.${who}`]: JSON.stringify({ name, sub: sub.toJSON() }) });
  setMe(who);
  return 'on';
}

/** Fire-and-forget heads-up to both phones. */
export function notify(hid: string, item: string, kind: 'need' | 'bought' = 'need') {
  void fetch(WORKER, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hid, item: norm(item), kind }) })
    .catch((e) => console.warn('[kniot] notify', e));
}
