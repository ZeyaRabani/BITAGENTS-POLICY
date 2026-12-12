// Demonstrates the actual guarantee: fetches a real on-chain record, then
// shows that changing even one field breaks verification. This is what
// "can't leave the harness without it showing" means in practice — not that
// the record is secret, but that it can't be silently rewritten afterward.
import { Connection, PublicKey } from "@solana/web3.js";
import { createHash } from "crypto";
import nacl from "tweetnacl";

const AGENT_PUBKEY = "HgLVsPLBv2MYZC1PWXU57stMiasa3dh8Q4M7vdrsNC2H";
const txSignature = process.argv[2];

if (!txSignature) {
  console.error("Usage: node scripts/tamper-demo.js <transaction-signature>");
  process.exit(1);
}

const connection = new Connection("https://api.devnet.solana.com", "confirmed");
const tx = await connection.getTransaction(txSignature, { maxSupportedTransactionVersion: 0 });
const memoLog = tx.meta.logMessages.find((l) => l.includes("Memo (len"));
const raw = memoLog.slice(memoLog.indexOf('"') + 1, memoLog.lastIndexOf('"'));
const record = JSON.parse(raw.replace(/\\"/g, '"'));
const { hash, sig, ...originalFields } = record;
const pubkeyBytes = new PublicKey(AGENT_PUBKEY).toBytes();

function check(fields, label) {
  const recomputed = createHash("sha256").update(JSON.stringify(fields)).digest();
  const valid = nacl.sign.detached.verify(recomputed, Uint8Array.from(Buffer.from(sig, "hex")), pubkeyBytes);
  console.log(`${label}: ${valid ? "✅ signature still valid" : "❌ signature invalid"}`);
}

console.log("Original, untouched record:");
check(originalFields, "  real decision: " + originalFields.decision);

console.log("\nNow suppose someone tried to rewrite history — flip a BLOCKED to an APPROVED:");
const tampered = { ...originalFields, decision: "HUMAN_APPROVED" };
check(tampered, "  tampered decision: " + tampered.decision);

console.log("\nThe signature was made over the ORIGINAL bytes — any edit, however small, breaks it.");
console.log("That's the proof: not that nobody saw it, but that nobody can quietly change it after the fact.");
