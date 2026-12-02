#!/usr/bin/env bash
# Runs the product's real scripts in the throwaway copy and saves raw output. Usage: run-product.sh <copy> <outdir>
set -u
cd "$1"; R="$2"
rm -f .data/receipts-*.json
node services/email.js > /tmp/email.log 2>&1 & E=$!
node services/crm.js > /tmp/crm.log 2>&1 & C=$!
sleep 2
{ echo "commit $(git rev-parse HEAD)"; date -u +%FT%TZ; } > "$R/run-info.txt"
{ npm run -s attack; echo "exit=$?"; } > "$R/attack.txt" 2>&1
node "$R/revoke-driver.mjs" > "$R/revoke.json"
kill $E $C
{ node bin/writ.js verify .data/receipts-email.json .data/receipts-crm.json; echo "exit=$?"; } > "$R/verify-intact.txt" 2>&1
cp .data/receipts-email.json "$R/receipts-email.json"; cp .data/mandate.json "$R/mandate.json"
node -e '
const fs=require("fs"),r=JSON.parse(fs.readFileSync(".data/receipts-email.json"));
const i=r.findIndex(x=>x.reason==="mandate revoked"); r[i].reason="mandate revokeD";
fs.writeFileSync(process.argv[1],JSON.stringify(r,null,2)); console.log("tampered receipt index",i,"of",r.length,": reason \"mandate revoked\" -> \"mandate revokeD\"")' "$R/receipts-email-tampered.json" > "$R/tamper-note.txt"
{ node bin/writ.js verify "$R/receipts-email-tampered.json"; echo "exit=$?"; } > "$R/verify-tampered.txt" 2>&1
