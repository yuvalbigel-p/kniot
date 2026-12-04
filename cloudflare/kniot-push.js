// kniot-push — Cloudflare Worker that sends "heads-up" web push notifications to both phones.
// POST { hid, item, kind: 'need' | 'bought' } -> reads households/{hid}.push (Firestore REST; the hid is the secret)
// and sends "<name>, צריך לקנות <item>" to every saved subscription.
// Secrets/vars: VAPID_PUBLIC (var), VAPID_PRIVATE (secret).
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

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    let hid, item, kind;
    try { ({ hid, item, kind } = await req.json()); } catch { return json({ error: 'bad json' }, 400); }
    item = String(item ?? '').replace(/[‎‏‪-‮⁦-⁩]/g, '').trim().slice(0, 60);
    if (typeof hid !== 'string' || !/^[A-Za-z0-9]{24,64}$/.test(hid) || !item) return json({ error: 'bad request' }, 400);
    const doc = await fetch(`${FIRESTORE}${hid}?key=${API_KEY}&mask.fieldPaths=push`);
    if (!doc.ok) return json({ error: 'household' }, 404);
    const fields = (await doc.json()).fields?.push?.mapValue?.fields ?? {};
    const results = {};
    for (const [who, v] of Object.entries(fields)) {
      try {
        const { name, sub } = JSON.parse(v.stringValue);
        const body = kind === 'bought' ? `✓ ${item} נקנה` : `${name}, צריך לקנות ${item}`;
        // same tag: the 'bought' message replaces the 'need' one on the lock screen
        results[who] = await sendOne(sub, { title: 'קניות', body, tag: `need-${item}` }, env);
      } catch (e) { results[who] = String(e).slice(0, 80); }
    }
    return json({ ok: true, results });
  },
};
