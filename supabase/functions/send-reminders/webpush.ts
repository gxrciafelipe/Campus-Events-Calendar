// Web push with WebCrypto only, no library: the payload is encrypted for the browser
// (RFC 8291, aes128gcm content coding from RFC 8188) and the request is signed with the
// server's VAPID key (RFC 8292).

type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();

/** One record holds the whole payload; push services accept at least 4096 bytes. */
const RECORD_SIZE = 4096;
/** Payload bytes that fit one record: the record minus the delimiter and the AES-GCM tag. */
export const MAX_PAYLOAD_BYTES = RECORD_SIZE - 1 - 16;
/** A digest is about today, so a push service may hold it for half a day at most. */
const DEFAULT_TTL_SECONDS = 12 * 60 * 60;
/** VAPID tokens may live up to 24 hours; a fresh one is made per send. */
const TOKEN_LIFETIME_SECONDS = 12 * 60 * 60;
const REQUEST_TIMEOUT_MS = 10_000;

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Accepts base64url or base64, with or without padding. Throws on anything else. */
export function base64UrlDecode(text: string): Bytes {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function concat(...parts: Uint8Array[]): Bytes {
  const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/** An uncompressed P-256 point: 0x04, then 32 bytes of x and 32 of y. */
function decodePublicPoint(text: string, name: string): Bytes {
  const point = base64UrlDecode(text);
  if (point.length !== 65 || point[0] !== 4) {
    throw new Error(`${name} is not an uncompressed P-256 public key`);
  }
  return point;
}

export interface EncryptOptions {
  /** Fixed values for tests (RFC 8291 appendix A). Random when left out. */
  salt?: Bytes;
  senderKeys?: CryptoKeyPair;
}

/**
 * Encrypts a payload for one browser subscription. `p256dh` and `auth` are the subscription's
 * keys as the browser gives them (base64url). Returns the request body.
 */
export async function encryptPayload(
  payload: Uint8Array,
  p256dh: string,
  auth: string,
  options: EncryptOptions = {},
): Promise<Bytes> {
  if (payload.length > MAX_PAYLOAD_BYTES) throw new RangeError('Push payload is too large');
  const receiverPublic = decodePublicPoint(p256dh, 'p256dh');
  const authSecret = base64UrlDecode(auth);
  if (authSecret.length !== 16) throw new Error('auth is not a 16-byte secret');

  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const senderKeys =
    options.senderKeys ??
    (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']));
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey('raw', senderKeys.publicKey));

  const receiverKey = await crypto.subtle.importKey(
    'raw',
    receiverPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: receiverKey },
      senderKeys.privateKey,
      256,
    ),
  );

  const keyInfo = concat(encoder.encode('WebPush: info\0'), receiverPublic, senderPublic);
  const ikm = await hkdf(authSecret, sharedSecret, keyInfo, 32);
  const contentKey = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);

  const aesKey = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  // A single, last record: the payload followed by the 0x02 delimiter and no padding.
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce },
      aesKey,
      concat(payload, Uint8Array.of(2)),
    ),
  );

  // Header: salt (16), record size (4, big-endian), key id length (1), key id (sender key).
  const header = new Uint8Array(16 + 4 + 1 + senderPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = senderPublic.length;
  header.set(senderPublic, 21);
  return concat(header, ciphertext);
}

export interface VapidConfig {
  /** Base64url uncompressed P-256 public key; the same value as VITE_VAPID_PUBLIC_KEY. */
  publicKey: string;
  /** Base64url 32-byte private scalar. */
  privateKey: string;
  /** Contact for push services: a mailto: or https: URL. */
  subject: string;
}

interface VapidSigner {
  publicKey: string;
  key: CryptoKey;
  subject: string;
}

async function importVapid(config: VapidConfig): Promise<VapidSigner> {
  const point = decodePublicPoint(config.publicKey, 'VAPID public key');
  const scalar = base64UrlDecode(config.privateKey);
  if (scalar.length !== 32) throw new Error('VAPID private key is not a 32-byte P-256 key');
  if (!/^(mailto:|https:\/\/)\S+$/.test(config.subject)) {
    throw new Error('VAPID subject must be a mailto: or https:// URL');
  }
  const key = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: base64UrlEncode(point.subarray(1, 33)),
      y: base64UrlEncode(point.subarray(33, 65)),
      d: base64UrlEncode(scalar),
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  return { publicKey: base64UrlEncode(point), key, subject: config.subject };
}

/** The `Authorization` header value for one push service origin. */
async function vapidAuthorization(signer: VapidSigner, endpoint: string, now: Date) {
  const encode = (value: unknown) => base64UrlEncode(encoder.encode(JSON.stringify(value)));
  const unsigned = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.getTime() / 1000) + TOKEN_LIFETIME_SECONDS,
    sub: signer.subject,
  })}`;
  // WebCrypto signs ECDSA as raw r||s, which is the JWS ES256 format.
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      signer.key,
      encoder.encode(unsigned),
    ),
  );
  return `vapid t=${unsigned}.${base64UrlEncode(signature)}, k=${signer.publicKey}`;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  authKey: string;
}

/** Sends one payload to one subscription and returns the push service's HTTP status. */
export type SendPush = (target: PushTarget, payload: string) => Promise<number>;

export interface SenderOptions {
  fetch?: typeof fetch;
  now?: () => Date;
  ttlSeconds?: number;
}

/** Checks the VAPID keys once and returns a sender. Throws when they are missing or invalid. */
export async function createWebPushSender(
  config: VapidConfig,
  options: SenderOptions = {},
): Promise<SendPush> {
  const signer = await importVapid(config);
  const send = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());
  const ttl = String(options.ttlSeconds ?? DEFAULT_TTL_SECONDS);

  return async (target, payload) => {
    const body = await encryptPayload(encoder.encode(payload), target.p256dh, target.authKey);
    const response = await send(target.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await vapidAuthorization(signer, target.endpoint, now()),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: ttl,
        Urgency: 'normal',
      },
      body,
      // A push service answers directly. Never follow an endpoint somewhere else.
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    // Release the connection; the body is never needed.
    await response.body?.cancel();
    return response.status;
  };
}

export type PushOutcome = 'delivered' | 'expired' | 'failed';

/** 2xx is accepted; 404 and 410 mean the subscription is gone for good; anything else failed. */
export function pushOutcome(status: number): PushOutcome {
  if (status >= 200 && status < 300) return 'delivered';
  if (status === 404 || status === 410) return 'expired';
  return 'failed';
}
