// The "confidential" step: checks a claimed location against the event's
// residency requirement in plain server code (we have no real attested
// enclave available — see README), but the raw claim is never written to
// disk or published anywhere. Only the verdict (and when it expires) persists.
import { readFileSync, writeFileSync, existsSync } from "fs";

const STATE_PATH = new URL("../location-verification.json", import.meta.url);
const VALID_FOR_MS = 10 * 60 * 1000; // a verification session lasts 10 minutes
const ALLOWED = new Set(["UK", "UNITED KINGDOM", "GREAT BRITAIN"]);

export function checkLocation(claimedCountry) {
  const verified = ALLOWED.has(String(claimedCountry).trim().toUpperCase());
  writeFileSync(STATE_PATH, JSON.stringify({ verified, verifiedAt: Date.now() }));
  return verified;
}

export function isLocationVerified() {
  if (!existsSync(STATE_PATH)) return false;
  const { verified, verifiedAt } = JSON.parse(readFileSync(STATE_PATH, "utf8"));
  return verified && Date.now() - verifiedAt < VALID_FOR_MS;
}
