// Independent verification. This script trusts NOTHING from this app's own
// backend, database, or files — it only trusts what's public on Solana itself,
// plus the agent's already-public key. This is the literal answer to "prove it
// never left the harness": the record cannot be altered after the fact without
// the signature failing to match, and anyone can run this exact check.
import { verifyRecord } from "../src/verifyRecord.js";

const AGENT_PUBKEY = process.argv[3] || "HgLVsPLBv2MYZC1PWXU57stMiasa3dh8Q4M7vdrsNC2H";
const txSignature = process.argv[2];

if (!txSignature) {
  console.error("Usage: node scripts/verify.js <transaction-signature> [agent-pubkey]");
  process.exit(1);
}

const { record, hashMatches, sigValid, verified } = await verifyRecord(txSignature, AGENT_PUBKEY);

console.log("Transaction:", txSignature);
console.log("Decoded record:", JSON.stringify(record, null, 2));
console.log("");
console.log(hashMatches ? "✅ hash matches the record contents" : "❌ hash does NOT match — record may be tampered with");
console.log(sigValid ? "✅ signature is valid for this agent's public key" : "❌ signature invalid — not signed by this agent, or content changed");
console.log("");
console.log(verified ? "VERIFIED — this record is authentic and untampered." : "FAILED — do not trust this record.");
