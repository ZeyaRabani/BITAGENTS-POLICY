// Independent verification. This script trusts NOTHING from this app's own
// backend, database, or files — it only trusts what's public on Solana itself,
// plus the agent's already-public key. This is the literal answer to "prove it
// never left the harness": the record cannot be altered after the fact without
// the signature failing to match, and anyone can run this exact check.
import { Connection, PublicKey } from "@solana/web3.js";
import { createHash } from "crypto";
import nacl from "tweetnacl";

const AGENT_PUBKEY = process.argv[3] || "HgLVsPLBv2MYZC1PWXU57stMiasa3dh8Q4M7vdrsNC2H";
const txSignature = process.argv[2];

if (!txSignature) {
  console.error("Usage: node scripts/verify.js <transaction-signature> [agent-pubkey]");
  process.exit(1);
}

const connection = new Connection("https://api.devnet.solana.com", "confirmed");

const tx = await connection.getTransaction(txSignature, { maxSupportedTransactionVersion: 0 });
if (!tx) {
  console.error("Transaction not found on devnet.");
  process.exit(1);
}

const memoLog = tx.meta.logMessages.find((l) => l.includes("Memo (len"));
if (!memoLog) {
  console.error("No memo found in this transaction — it isn't one of ours.");
  process.exit(1);
}

// Pull the JSON out of: Program log: Memo (len 385): "<json, with escaped quotes>"
const raw = memoLog.slice(memoLog.indexOf('"') + 1, memoLog.lastIndexOf('"'));
const memoText = raw.replace(/\\"/g, '"');
const record = JSON.parse(memoText);

const { hash, sig, ...originalFields } = record;

// 1. Recompute the hash from everything except the hash/signature fields themselves.
const recomputedHash = createHash("sha256").update(JSON.stringify(originalFields)).digest();
const hashMatches = recomputedHash.toString("hex") === hash;

// 2. Check the signature against the agent's known public key — not against
//    anything this app told us, just the raw Ed25519 math.
const pubkeyBytes = new PublicKey(AGENT_PUBKEY).toBytes();
const sigValid = nacl.sign.detached.verify(
  recomputedHash,
  Uint8Array.from(Buffer.from(sig, "hex")),
  pubkeyBytes
);

console.log("Transaction:", txSignature);
console.log("Decoded record:", JSON.stringify(originalFields, null, 2));
console.log("");
console.log(hashMatches ? "✅ hash matches the record contents" : "❌ hash does NOT match — record may be tampered with");
console.log(sigValid ? "✅ signature is valid for this agent's public key" : "❌ signature invalid — not signed by this agent, or content changed");
console.log("");
console.log(hashMatches && sigValid ? "VERIFIED — this record is authentic and untampered." : "FAILED — do not trust this record.");
