import assert from 'node:assert/strict';
import {
  base64UrlDecode,
  base64UrlEncode,
  createWebPushSender,
  encryptPayload,
  MAX_PAYLOAD_BYTES,
  pushOutcome,
} from './webpush.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: string,
  length: number,
) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode(info) },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/** What a browser does with the body: the receiving side of RFC 8291. */
async function decrypt(
  body: Uint8Array<ArrayBuffer>,
  receiver: CryptoKeyPair,
  auth: Uint8Array<ArrayBuffer>,
) {
  const salt = body.slice(0, 16);
  const recordSize = new DataView(body.buffer, body.byteOffset).getUint32(16);
  const keyIdLength = body[20] ?? 0;
  const senderPublic = body.slice(21, 21 + keyIdLength);
  const ciphertext = body.slice(21 + keyIdLength);

  const receiverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', receiver.publicKey));
  const senderKey = await crypto.subtle.importKey(
    'raw',
    senderPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: senderKey }, receiver.privateKey, 256),
  );
  const keyInfo = new Uint8Array([
    ...encoder.encode('WebPush: info\0'),
    ...receiverPublic,
    ...senderPublic,
  ]);
  const ikmKey = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits']);
  const ikm = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: auth, info: keyInfo },
      ikmKey,
      256,
    ),
  );
  const contentKey = await hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = await hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12);
  const aesKey = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['decrypt']);
  const record = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aesKey, ciphertext),
  );
  assert.equal(record.at(-1), 2, 'a single record ends with the last-record delimiter');
  return { recordSize, keyIdLength, text: decoder.decode(record.slice(0, -1)) };
}

async function browserSubscription() {
  const receiver = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const p256dh = base64UrlEncode(
    new Uint8Array(await crypto.subtle.exportKey('raw', receiver.publicKey)),
  );
  return { receiver, auth, p256dh, authKey: base64UrlEncode(auth) };
}

async function vapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const publicKey = base64UrlEncode(
    new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)),
  );
  return { pair, publicKey, privateKey: jwk.d ?? '' };
}

Deno.test('base64url round trip, with and without padding', () => {
  const bytes = Uint8Array.from([0, 251, 255, 62, 63, 1, 2]);
  const text = base64UrlEncode(bytes);
  assert.ok(!/[+/=]/.test(text));
  assert.deepStrictEqual(base64UrlDecode(text), bytes);
  assert.deepStrictEqual(base64UrlDecode(btoa(String.fromCharCode(...bytes))), bytes);
});

Deno.test('encryption matches the RFC 8291 appendix A example', async () => {
  const senderPublic =
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const senderPrivate = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
  const point = base64UrlDecode(senderPublic);
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: base64UrlEncode(point.subarray(1, 33)),
    y: base64UrlEncode(point.subarray(33, 65)),
  };
  const senderKeys: CryptoKeyPair = {
    publicKey: await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      [],
    ),
    privateKey: await crypto.subtle.importKey(
      'jwk',
      { ...jwk, d: senderPrivate },
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    ),
  };

  const body = await encryptPayload(
    encoder.encode('When I grow up, I want to be a watermelon'),
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    'BTBZMqHH6r4Tts7J_aSIgg',
    { salt: base64UrlDecode('DGv6ra1nlYgDCS1FRnbzlw'), senderKeys },
  );

  assert.equal(
    base64UrlEncode(body),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  );
});

Deno.test('a browser can decrypt what is sent', async () => {
  const subscription = await browserSubscription();
  const payload = JSON.stringify({ title: 'Today: Movie night', body: 'Starts at 7:30 PM' });

  const body = await encryptPayload(
    encoder.encode(payload),
    subscription.p256dh,
    subscription.authKey,
  );
  const result = await decrypt(body, subscription.receiver, subscription.auth);

  assert.equal(result.text, payload);
  assert.equal(result.recordSize, 4096);
  assert.equal(result.keyIdLength, 65);
});

Deno.test('payloads and keys that cannot be sent are refused', async () => {
  const subscription = await browserSubscription();
  await assert.rejects(
    encryptPayload(
      new Uint8Array(MAX_PAYLOAD_BYTES + 1),
      subscription.p256dh,
      subscription.authKey,
    ),
    RangeError,
  );
  await assert.rejects(encryptPayload(new Uint8Array(1), 'AAAA', subscription.authKey), Error);
  await assert.rejects(encryptPayload(new Uint8Array(1), subscription.p256dh, 'AAAA'), Error);
});

Deno.test('the sender posts an encrypted body with a valid VAPID signature', async () => {
  const vapid = await vapidKeys();
  const subscription = await browserSubscription();
  const now = new Date('2026-12-18T13:00:00Z');
  const requests: Array<{ url: string; init: RequestInit }> = [];
  const send = await createWebPushSender(
    {
      publicKey: vapid.publicKey,
      privateKey: vapid.privateKey,
      subject: 'https://calendar.example.test',
    },
    {
      now: () => now,
      fetch: (input, init) => {
        requests.push({ url: String(input), init: init ?? {} });
        return Promise.resolve(new Response(null, { status: 201 }));
      },
    },
  );

  const status = await send(
    {
      endpoint: 'https://push.example.test/send/abc',
      p256dh: subscription.p256dh,
      authKey: subscription.authKey,
    },
    '{"title":"Today: Movie night"}',
  );

  assert.equal(status, 201);
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.ok(request);
  assert.equal(request.url, 'https://push.example.test/send/abc');
  assert.equal(request.init.method, 'POST');
  assert.equal(request.init.redirect, 'manual');
  const headers = new Headers(request.init.headers);
  assert.equal(headers.get('content-encoding'), 'aes128gcm');
  assert.equal(headers.get('ttl'), '43200');

  const decrypted = await decrypt(
    request.init.body as Uint8Array<ArrayBuffer>,
    subscription.receiver,
    subscription.auth,
  );
  assert.equal(decrypted.text, '{"title":"Today: Movie night"}');

  const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(\S+)$/.exec(
    headers.get('authorization') ?? '',
  );
  assert.ok(match, 'Authorization is a VAPID header');
  const [, header, claims, signature, key] = match;
  assert.equal(key, vapid.publicKey);
  assert.deepStrictEqual(JSON.parse(decoder.decode(base64UrlDecode(header ?? ''))), {
    typ: 'JWT',
    alg: 'ES256',
  });
  assert.deepStrictEqual(JSON.parse(decoder.decode(base64UrlDecode(claims ?? ''))), {
    aud: 'https://push.example.test',
    exp: now.getTime() / 1000 + 12 * 60 * 60,
    sub: 'https://calendar.example.test',
  });
  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    vapid.pair.publicKey,
    base64UrlDecode(signature ?? ''),
    encoder.encode(`${header}.${claims}`),
  );
  assert.ok(valid, 'the token is signed with the VAPID private key');
});

Deno.test('a bad VAPID setup is refused before anything is sent', async () => {
  const vapid = await vapidKeys();
  await assert.rejects(
    createWebPushSender({
      publicKey: vapid.publicKey,
      privateKey: vapid.privateKey,
      subject: 'someone',
    }),
    Error,
  );
  await assert.rejects(
    createWebPushSender({
      publicKey: 'AAAA',
      privateKey: vapid.privateKey,
      subject: 'mailto:a@b.test',
    }),
    Error,
  );
  await assert.rejects(
    createWebPushSender({
      publicKey: vapid.publicKey,
      privateKey: 'AAAA',
      subject: 'mailto:a@b.test',
    }),
    Error,
  );
});

Deno.test('push service answers are sorted into delivered, expired and failed', () => {
  const cases: Array<[number, string]> = [
    [200, 'delivered'],
    [201, 'delivered'],
    [202, 'delivered'],
    [404, 'expired'],
    [410, 'expired'],
    [301, 'failed'],
    [400, 'failed'],
    [403, 'failed'],
    [413, 'failed'],
    [429, 'failed'],
    [500, 'failed'],
    [503, 'failed'],
  ];
  for (const [status, outcome] of cases) assert.equal(pushOutcome(status), outcome, String(status));
});
