// Shared by scripts/verify.js (CLI) and server.js (the in-app Verify tab) so
// there's exactly one implementation of "trust nothing but the public chain."
import { Connection, PublicKey } from "@solana/web3.js";
import { createHash } from "crypto";
import nacl from "tweetnacl";
import { withRetry } from "./ledger.js";
import { verifyEnclaveAttestation } from "./enclave.ts";

const connection = new Connection("https://api.devnet.solana.com", "confirmed");

export async function verifyRecord(txSignature, agentPubkey) {
  const tx = await withRetry(() => connection.getTransaction(txSignature, { maxSupportedTransactionVersion: 0 }));
  if (!tx) throw new Error("Transaction not found on devnet.");

  const memoLog = tx.meta.logMessages.find((l) => l.includes("Memo (len"));
  if (!memoLog) throw new Error("No memo found in this transaction — it isn't one of ours.");

  const raw = memoLog.slice(memoLog.indexOf('"') + 1, memoLog.lastIndexOf('"'));
  const record = JSON.parse(raw.replace(/\\"/g, '"'));
  const { hash, sig, ...originalFields } = record;

  const recomputedHash = createHash("sha256").update(JSON.stringify(originalFields)).digest();
  const hashMatches = recomputedHash.toString("hex") === hash;

  const pubkeyBytes = new PublicKey(agentPubkey).toBytes();
  const sigValid = nacl.sign.detached.verify(
    recomputedHash,
    Uint8Array.from(Buffer.from(sig, "hex")),
    pubkeyBytes
  );

  // verify_location carries a SECOND, independent signature layer: the
  // enclave's own, over just {verified, verifiedAt} — proof the GPS check
  // ran inside an isolated signing boundary the harness itself can't forge.
  // No other tool call has this; a plain purchase only has the harness layer.
  let enclave = null;
  const att = originalFields.result?.enclaveAttestation;
  if (originalFields.tool === "verify_location" && att) {
    const enclaveSigValid = verifyEnclaveAttestation({
      verified: originalFields.result.verified,
      verifiedAt: originalFields.result.verifiedAt,
      enclavePublicKey: att.enclavePublicKey,
      signature: att.signature,
    });
    enclave = { enclavePublicKey: att.enclavePublicKey, enclaveSigValid };
  }

  return { record: originalFields, hashMatches, sigValid, enclave, verified: hashMatches && sigValid && (enclave ? enclave.enclaveSigValid : true) };
}
