// kniot-push — Cloudflare Worker that sends "heads-up" web push notifications to both phones.
// POST { hid, item, kind: 'need' | 'bought' | 'remind-dry' } -> reads households/{hid}.push (Firestore REST; the hid is the secret)
// and sends "<name>, צריך לקנות <item>" to every saved subscription.
// Secrets/vars: VAPID_PUBLIC (var), VAPID_PRIVATE (secret), HIDS (var, comma-separated household ids for the daily 16:30 reminders).
// Cron triggers: "30 13 * * *" and "30 14 * * *" (UTC).
const ORIGIN = 'https://yuvalbigel-p.github.io';
const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/kniot-e1108/databases/(default)/documents/households/';
const API_KEY = 'AIzaSyChrqSUy8npbv4o5Ea7z0byad1IcnmE1Oo';

const enc = (s) => new TextEncoder().encode(s);
const b64u = (buf) => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const ub64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

// RFC 8291 (aes128gcm) payload encryption
async function encrypt(sub, plaintext) {
  const uaPub = ub64u(sub.keys.p256dh);
  const authSecret = ub64u(sub.keys.auth);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc(plaintext), new Uint8Array([2]))));
  const head = new Uint8Array(86);
  head.set(salt, 0); new DataView(head.buffer).setUint32(16, 4096); head[20] = 65; head.set(asPub, 21);
  return concat(head, ct);
}

// RFC 8292 VAPID header
async function vapid(endpoint, pubB64, privB64) {
  const pub = ub64u(pubB64);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: privB64, ext: true };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const h = b64u(enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const p = b64u(enc(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://yuvalbigel-p.github.io/kniot/' })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc(`${h}.${p}`));
  return `vapid t=${h}.${p}.${b64u(sig)}, k=${pubB64}`;
}

async function sendOne(sub, payload, env) {
  const body = await encrypt(sub, JSON.stringify(payload));
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { TTL: '86400', Urgency: 'normal', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: await vapid(sub.endpoint, env.VAPID_PUBLIC, env.VAPID_PRIVATE) },
    body,
  });
  return r.status;
}

const cors = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const clean = (s) => String(s ?? '').replace(/[‎‏‪-‮⁦-⁩]/g, '').trim().slice(0, 60);

async function phones(hid) {
  const doc = await fetch(`${FIRESTORE}${hid}?key=${API_KEY}&mask.fieldPaths=push`);
  if (!doc.ok) return null;
  const fields = (await doc.json()).fields?.push?.mapValue?.fields ?? {};
  return Object.entries(fields).map(([who, v]) => ({ who, ...JSON.parse(v.stringValue) }));
}

/** Send to every phone; `text(name)` builds each phone's message. */
async function sendAll(hid, item, text, env) {
  const list = await phones(hid);
  if (!list) return null;
  const results = {};
  for (const { who, name, sub } of list) {
    try { results[who] = await sendOne(sub, { title: 'קניות', body: text(name), tag: `need-${item}` }, env); }
    catch (e) { results[who] = String(e).slice(0, 80); }
  }
  return results;
}

/* ---- daily reminders (16:30 Israel time) for sent items nobody ticked yet ---- */
// day 1 is the original "צריך לקנות"; each later day gets harsher, the last line repeats.
const LADDER = [
  (n, i) => `${n}, עדיין צריך לקנות ${i}`, // day 2
  (n, i) => `${n}, תזכורת שלישית: ${i}`, // day 3
  (n, i) => `${n}, כבר 4 ימים בלי ${i}`, // day 4
  (n, i) => `${n}, נו באמת. ${i}.`, // day 5
  (n, i) => `${n}, זה כבר לא מצחיק. ${i}.`, // day 6
  (n, i) => `${n}!!! ${i}!!! היום!!!`, // day 7+
];
const ilDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(d); // YYYY-MM-DD
const ilHourMin = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
const dayNumber = (sentMs, now) => Math.round((Date.parse(ilDate(now)) - Date.parse(ilDate(new Date(sentMs)))) / 86400000) + 1;

async function pending(hid) {
  const r = await fetch(`${FIRESTORE}${hid}/lines?key=${API_KEY}&pageSize=300`);
  if (!r.ok) return [];
  const docs = (await r.json()).documents ?? [];
  return docs.map((d) => {
    const f = d.fields ?? {};
    const sentAt = Number(f.sentAt?.integerValue ?? f.sentAt?.doubleValue ?? NaN);
    return {
      name: clean(f.name?.stringValue), list: f.list?.stringValue, sent: f.sent?.booleanValue === true, checked: f.checked?.booleanValue === true,
      sentAt: Number.isFinite(sentAt) ? sentAt : Date.parse(d.updateTime ?? d.createTime),
    };
  }).filter((l) => l.list === 'weekly' && l.sent && !l.checked && l.name);
}

async function remind(hid, env, now, dry) {
  const out = [];
  for (const l of await pending(hid)) {
    const day = dayNumber(l.sentAt, now);
    if (day < 2) continue;
    const msg = LADDER[Math.min(day - 2, LADDER.length - 1)];
    out.push({ item: l.name, day, example: msg('יובב', l.name), results: dry ? 'dry-run' : await sendAll(hid, l.name, (n) => msg(n, l.name), env) });
  }
  return out;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    let hid, item, kind;
    try { ({ hid, item, kind } = await req.json()); } catch { return json({ error: 'bad json' }, 400); }
    if (typeof hid !== 'string' || !/^[A-Za-z0-9]{24,64}$/.test(hid)) return json({ error: 'bad request' }, 400);
    if (kind === 'remind-dry') return json({ ok: true, now: ilHourMin(new Date()), reminders: await remind(hid, env, new Date(), true) });
    item = clean(item);
    if (!item) return json({ error: 'bad request' }, 400);
    // same tag: the 'bought' message replaces the 'need' one on the lock screen
    const results = await sendAll(hid, item, (name) => (kind === 'bought' ? `✓ ${item} נקנה` : `${name}, צריך לקנות ${item}`), env);
    return results ? json({ ok: true, results }) : json({ error: 'household' }, 404);
  },
  // Cron runs at 13:30 and 14:30 UTC; only the one that is 16:30 in Israel (DST-proof) sends.
  async scheduled(event, env, ctx) {
    const now = new Date(event.scheduledTime);
    if (!ilHourMin(now).startsWith('16:')) return;
    for (const hid of String(env.HIDS ?? '').split(',').map((s) => s.trim()).filter(Boolean)) ctx.waitUntil(remind(hid, env, now, false));
  },
};
