// The "confidential" step. The actual check + signing now happens inside
// enclave.ts — a separate signing boundary this file calls but can't see
// into. This module just persists the resulting attestation (never the raw
// claim) and checks it's still fresh and valid.
import { readFileSync, writeFileSync, existsSync } from "fs";
import { runLocationCheckInEnclave, verifyEnclaveAttestation } from "./enclave.ts";

const STATE_PATH = new URL("../location-verification.json", import.meta.url);
const VALID_FOR_MS = 10 * 60 * 1000; // a verification session lasts 10 minutes

export function checkLocation(lat, lng) {
  const attestation = runLocationCheckInEnclave(lat, lng);
  writeFileSync(STATE_PATH, JSON.stringify(attestation));
  return attestation;
}

export function isLocationVerified() {
  if (!existsSync(STATE_PATH)) return false;
  const attestation = JSON.parse(readFileSync(STATE_PATH, "utf8"));
  return (
    attestation.verified &&
    Date.now() - attestation.verifiedAt < VALID_FOR_MS &&
    verifyEnclaveAttestation(attestation) // re-checked every time, not just trusted from disk
  );
}

// A verification is single-use: once a purchase goes through, it's consumed,
// so the next purchase (by anyone, in any tab) needs a fresh GPS check again
// instead of silently riding on a verification someone else already spent.
export function consumeLocationVerification() {
  if (existsSync(STATE_PATH)) writeFileSync(STATE_PATH, JSON.stringify({ verified: false }));
}
