// One-time helper that obtains the Gmail refresh token for the sender account.
//   GMAIL_CLIENT_ID=... GMAIL_CLIENT_SECRET=... npm run gmail-token
// The values are read from your terminal environment and printed ONLY to your terminal.
// They are never written to disk. Store them with `firebase functions:secrets:set` (docs/GMAIL_SETUP.md).
import http from 'node:http';
import { google } from 'googleapis';

const { GMAIL_CLIENT_ID: id, GMAIL_CLIENT_SECRET: secret } = process.env;
if (!id || !secret) { console.error('Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in your shell first (see docs/GMAIL_SETUP.md).'); process.exit(1); }
const PORT = 53682; const redirect = `http://127.0.0.1:${PORT}/oauth2callback`;
const client = new google.auth.OAuth2(id, secret, redirect);
const url = client.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: ['https://www.googleapis.com/auth/gmail.send'] });
console.log('\n1) Sign in as the SENDER Gmail account in your browser and approve:\n\n' + url + '\n');
http.createServer(async (req, res) => {
  const u = new URL(req.url, redirect); if (u.pathname !== '/oauth2callback') { res.writeHead(404).end(); return; }
  try {
    const { tokens } = await client.getToken(u.searchParams.get('code'));
    res.end('Done. You can close this tab and return to the terminal.');
    if (!tokens.refresh_token) { console.error('No refresh token returned. Remove the app at https://myaccount.google.com/permissions and run again.'); process.exit(1); }
    console.log('\n2) REFRESH TOKEN (copy it now, it is not stored anywhere):\n\n' + tokens.refresh_token + '\n\n3) Save it in Secret Manager:\n   firebase functions:secrets:set GMAIL_REFRESH_TOKEN --project <PROJECT_ID>\n');
    process.exit(0);
  } catch (e) { res.end('Failed: ' + e.message); console.error(e.message); process.exit(1); }
}).listen(PORT, '127.0.0.1');
