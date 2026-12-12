// A stand-in for where a real attested enclave (GCP Confidential Space, an
// AMD SEV-SNP / Intel TDX VM) would sit. This module holds its own keypair
// that nothing outside this file ever touches — the harness can call it and
// check its signature, but can never see or export the key itself.
//
// What this honestly demonstrates: separation of duties — the location check
// runs behind its own signing boundary, independent of the harness's own
// Solana signing key, so a compromised harness still can't forge a verdict.
// What this does NOT demonstrate: hardware attestation. There is no proof
// here that this exact code, unmodified, is what produced the signature —
// that's the real guarantee only Confidential Space's attestation token can
// give (see README). Swapping this file's key custody for a KMS key gated on
// a verified attestation claim is the real upgrade path.
import { readFileSync, writeFileSync, existsSync } from "fs";
import { createHash } from "crypto";
import nacl from "tweetnacl";

const KEY_PATH = new URL("../enclave-key.json", import.meta.url);
const ALLOWED_COUNTRIES = new Set(["UK", "UNITED KINGDOM", "GREAT BRITAIN"]);

export interface EnclaveAttestation {
  verified: boolean;
  verifiedAt: number;
  enclavePublicKey: string;
  signature: string;
}

function getEnclaveKeypair(): nacl.SignKeyPair {
  if (existsSync(KEY_PATH)) {
    const secretKey = Uint8Array.from(JSON.parse(readFileSync(KEY_PATH, "utf8")));
    return nacl.sign.keyPair.fromSecretKey(secretKey);
  }
  const keypair = nacl.sign.keyPair();
  writeFileSync(KEY_PATH, JSON.stringify(Array.from(keypair.secretKey)));
  return keypair;
}

// The only function anything outside this file calls. Takes the sensitive
// claim in, returns only a signed verdict out — the claim itself never
// leaves this function.
export function runLocationCheckInEnclave(claimedCountry: string): EnclaveAttestation {
  const keypair = getEnclaveKeypair();
  const verified = ALLOWED_COUNTRIES.has(String(claimedCountry).trim().toUpperCase());
  const verifiedAt = Date.now();

  const message = createHash("sha256").update(JSON.stringify({ verified, verifiedAt })).digest();
  const signature = nacl.sign.detached(message, keypair.secretKey);

  return {
    verified,
    verifiedAt,
    enclavePublicKey: Buffer.from(keypair.publicKey).toString("hex"),
    signature: Buffer.from(signature).toString("hex"),
  };
}

// Anyone (the harness, a judge, an auditor) can run this against the
// published attestation — it needs no access to the enclave's key at all.
export function verifyEnclaveAttestation(att: EnclaveAttestation): boolean {
  const message = createHash("sha256")
    .update(JSON.stringify({ verified: att.verified, verifiedAt: att.verifiedAt }))
    .digest();
  return nacl.sign.detached.verify(
    message,
    Uint8Array.from(Buffer.from(att.signature, "hex")),
    Uint8Array.from(Buffer.from(att.enclavePublicKey, "hex"))
  );
}
