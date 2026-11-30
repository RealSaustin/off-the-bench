"""Local stand-in for a browser push service (FCM/Mozilla/Apple) used to test the worker end to end.
- makes a real P-256 subscription keypair + auth secret (like a browser does)
- receives the worker's Web Push POSTs, checks the VAPID JWT signature, decrypts aes128gcm
  independently (RFC 8291) with the `cryptography` library and logs the plaintext
- path /gone/* answers 410 to test subscription cleanup
Writes the subscription JSON to argv[2]; logs to argv[3]."""
import base64, json, os, sys, struct
from http.server import BaseHTTPRequestHandler, HTTPServer
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

PORT = int(sys.argv[1]); SUB_OUT = sys.argv[2]; LOG = sys.argv[3]; VAPID_PUB = sys.argv[4]
b64d = lambda s: base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))
b64e = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=').decode()
ua_priv = ec.generate_private_key(ec.SECP256R1())
ua_pub = ua_priv.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
auth = os.urandom(16)
subs = {k: {'endpoint': f'http://127.0.0.1:{PORT}/{k}/{b64e(os.urandom(8))}', 'keys': {'p256dh': b64e(ua_pub), 'auth': b64e(auth)}} for k in ('ok', 'gone')}
json.dump(subs, open(SUB_OUT, 'w'))

def hkdf(salt, ikm, info, n):
    return HKDF(hashes.SHA256(), n, salt, info).derive(ikm)

def decrypt(body):
    salt, rs, idlen = body[:16], struct.unpack('>I', body[16:20])[0], body[20]
    as_pub = body[21:21 + idlen]; ct = body[21 + idlen:]
    shared = ua_priv.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_pub))
    ikm = hkdf(auth, shared, b'WebPush: info\x00' + ua_pub + as_pub, 32)
    cek = hkdf(salt, ikm, b'Content-Encoding: aes128gcm\x00', 16)
    nonce = hkdf(salt, ikm, b'Content-Encoding: nonce\x00', 12)
    pt = AESGCM(cek).decrypt(nonce, ct, None)
    assert pt.rstrip(b'\x00').endswith(b'\x02') or b'\x02' in pt, 'bad padding delimiter'
    return pt[:pt.rindex(b'\x02')].decode()

def check_vapid(h):
    a = h.get('Authorization', '')
    parts = dict(p.strip().split('=', 1) for p in a[len('vapid '):].split(','))
    if parts['k'] != VAPID_PUB: return 'wrong k'
    head, claims, sig = parts['t'].split('.')
    raw = b64d(sig); der = encode_dss_signature(int.from_bytes(raw[:32], 'big'), int.from_bytes(raw[32:], 'big'))
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), b64d(parts['k']))
    pub.verify(der, f'{head}.{claims}'.encode(), ec.ECDSA(hashes.SHA256()))
    c = json.loads(b64d(claims)); return f"ok aud={c['aud']} sub={c['sub']}"

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        rec = {'path': self.path.split('/')[1], 'ttl': self.headers.get('TTL'), 'topic': self.headers.get('Topic'), 'urgency': self.headers.get('Urgency'), 'encoding': self.headers.get('Content-Encoding'), 'bytes': len(body)}
        try: rec['vapid'] = check_vapid(self.headers)
        except Exception as e: rec['vapid'] = f'FAIL {e!r}'
        try: rec['payload'] = json.loads(decrypt(body))
        except Exception as e: rec['payload'] = f'DECRYPT FAIL {e!r}'
        open(LOG, 'a').write(json.dumps(rec, ensure_ascii=False) + '\n')
        self.send_response(410 if self.path.startswith('/gone') else 201); self.end_headers()

HTTPServer(('127.0.0.1', PORT), H).serve_forever()
