// End-to-end sealed cards, from poker. Each page makes a P-256 key pair (kept for the tab, so a reload keeps it) and publishes the public
// half as a player value. The dealing page derives a shared AES-GCM key with each page (ECDH) and seals what that seat may see with it,
// so whoever runs the p3p2 server sees only ciphertext. WebCrypto needs a secure context: https, or localhost.

const KEY_STORE = 'card-net-key';
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

let mine = null;

/** This tab's key pair, and its public key as base64 */
export async function myKeys() {
  if (mine) return mine;
  let pair = null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY_STORE));
    if (saved?.priv && saved?.pub) {
      pair = {
        privateKey: await crypto.subtle.importKey('jwk', saved.priv, ECDH, false, ['deriveKey']),
        publicKey: await crypto.subtle.importKey('jwk', saved.pub, ECDH, true, [])
      };
    }
  } catch { pair = null; }
  if (!pair) {
    pair = await crypto.subtle.generateKey(ECDH, true, ['deriveKey']);
    try {
      sessionStorage.setItem(KEY_STORE, JSON.stringify({ priv: await crypto.subtle.exportKey('jwk', pair.privateKey), pub: await crypto.subtle.exportKey('jwk', pair.publicKey) }));
    } catch { /* storage off: a reload makes a new key, and asks for its cards again */ }
  }
  const pub = b64(await crypto.subtle.exportKey('raw', pair.publicKey));
  mine = { ...pair, pub };
  return mine;
}

const shared = new Map();
/** The AES key this page shares with the holder of `theirPub` */
export async function sharedKey(theirPub) {
  if (shared.has(theirPub)) return shared.get(theirPub);
  const { privateKey } = await myKeys();
  const pub = await crypto.subtle.importKey('raw', unb64(theirPub), ECDH, false, []);
  const key = await crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  shared.set(theirPub, key);
  return key;
}

/** JSON → iv + ciphertext */
export async function seal(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(value));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return out;
}

/** iv + ciphertext → JSON, or null if it doesn't open */
export async function unseal(key, bytes) {
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return null;
  }
}
