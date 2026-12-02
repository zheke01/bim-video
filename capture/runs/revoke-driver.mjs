// Run with cwd = a throwaway copy of the product repo, services on 4001/4002 running.
// Prints JSON: one allowed reply with its real signature base, then revoke, then the same call denied.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const R = (p) => import(pathToFileURL(`${process.cwd()}/${p}`).href);
const { signHeaders } = await R('src/client.js');
const { canon } = await R('src/canon.js');
const { signatureBase } = await R('src/sig.js');

const keys = JSON.parse(fs.readFileSync('.data/keys.json', 'utf8'));
const signedMandate = JSON.parse(fs.readFileSync('.data/mandate.json', 'utf8'));
const ctx = { signedMandate: { mandate: signedMandate.mandate, sig: signedMandate.sig },
  agentPrivateKey: crypto.createPrivateKey(keys.agent.priv), agentKeyRaw: keys.agent.pub };

async function send(to, ticket_id) {
  const url = 'http://localhost:4001/replies', body = { to, ticket_id, body: 'Refund issued for the duplicate charge.' };
  const headers = signHeaders(url, { method: 'POST', body }, ctx);
  const params = headers['signature-input'].replace(/^writ=/, '');
  const base = signatureBase([['@method', 'POST'], ['@target-uri', url],
    ['content-digest', headers['content-digest']], ['writ-mandate-digest', headers['writ-mandate-digest']]], params);
  const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: r.status, response: await r.json(), signature_base: base };
}

const out = { allowed: await send('alice.norton@acme-customer.com', 1) };
const id = signedMandate.mandate.id;
const sig = crypto.sign(null, Buffer.from(canon({ revoke: id })), crypto.createPrivateKey(keys.user.priv)).toString('base64');
out.revoke = await Promise.all(['http://localhost:4001', 'http://localhost:4002'].map(async (b) => {
  const r = await fetch(`${b}/writ/revoke`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ revoke: id, sig }) });
  return { service: b, status: r.status, response: await r.json() };
}));
out.after_revoke = await send('ben.okafor@acme-customer.com', 2);
console.log(JSON.stringify(out, null, 2));
