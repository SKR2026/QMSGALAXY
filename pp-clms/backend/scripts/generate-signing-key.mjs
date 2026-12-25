// Creates the response-signing key pair. Run once per environment.
import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
writeFileSync('signing-key.pem', privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
writeFileSync('verify-key.json', JSON.stringify(publicKey.export({ format: 'jwk' })), { flag: 'wx' });
console.log('signing-key.pem  -> firebase functions:secrets:set CLMS_SIGNING_KEY --data-file signing-key.pem  (then delete the file)');
console.log('verify-key.json  -> public; paste into each application\'s CLMS.init');
