// Independently re-checks the enclave's signed verdict — same idea as
// verify.js, but for the enclave boundary instead of the Solana ledger.
// Run after a "verify my location" request: node scripts/verify-enclave.js
import { readFileSync } from "fs";
import { verifyEnclaveAttestation } from "../src/enclave.ts";

const path = new URL("../location-verification.json", import.meta.url);
const attestation = JSON.parse(readFileSync(path, "utf8"));

console.log("Attestation:", attestation);
console.log(verifyEnclaveAttestation(attestation) ? "✅ signature valid — verdict is genuinely from the enclave boundary" : "❌ invalid — do not trust this verdict");
