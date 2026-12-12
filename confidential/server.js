// Runs ONLY inside a GCP Confidential Space VM. Does the same location check
// as src/enclave.ts, but the signing key is a Cloud KMS key whose IAM policy
// grants access only to this exact container image's attestation identity
// (see ../scripts/gcp-confidential-space-setup.sh) - so the signature really
// does prove "genuine confidential-compute hardware ran this exact code",
// not just "something holding a key signed this."
import { createHash } from "crypto";
import { readFileSync, existsSync } from "fs";
import { ExternalAccountClient } from "google-auth-library";
import { KeyManagementServiceClient } from "@google-cloud/kms";

const ALLOWED_COUNTRIES = new Set(["UK", "UNITED KINGDOM", "GREAT BRITAIN"]);
const CRED_CONFIG_PATH = "/run/container_launcher/attestation_verifier_claims_token";

async function main() {
  const claimedCountry = process.env.CLAIMED_COUNTRY;
  if (!claimedCountry) throw new Error("CLAIMED_COUNTRY env var not set");

  const verified = ALLOWED_COUNTRIES.has(claimedCountry.trim().toUpperCase());
  const verifiedAt = Date.now();
  const verdictHash = createHash("sha256")
    .update(JSON.stringify({ verified, verifiedAt }))
    .digest();

  // The attestation token Confidential Space wrote at boot. Its claims (image
  // digest, hardware model, "disabled-since-boot" debug status) are what the
  // KMS key's IAM policy checked before letting THIS workload authenticate.
  if (!existsSync(CRED_CONFIG_PATH)) {
    throw new Error(
      "No attestation token found - this isn't running inside Confidential Space."
    );
  }

  const authClient = ExternalAccountClient.fromJSON({
    type: "external_account",
    audience: process.env.WORKLOAD_IDENTITY_AUDIENCE, // //iam.googleapis.com/projects/.../workloadIdentityPools/.../providers/attestation-verifier
    subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    token_url: "https://sts.googleapis.com/v1/token",
    credential_source: { file: CRED_CONFIG_PATH },
  });

  const kmsClient = new KeyManagementServiceClient({ authClient });
  const keyVersionName = process.env.KMS_KEY_VERSION; // projects/.../cryptoKeyVersions/1

  const [signResponse] = await kmsClient.asymmetricSign({
    name: keyVersionName,
    digest: { sha256: verdictHash },
  });

  const result = {
    verified,
    verifiedAt,
    keyVersionName,
    signature: Buffer.from(signResponse.signature).toString("base64"),
    attestationClaimsToken: readFileSync(CRED_CONFIG_PATH, "utf8"), // the raw JWT - judges can verify it against Google's JWKS independently
  };

  console.log(JSON.stringify(result));
}

main().catch((err) => {
  console.error("ENCLAVE_ERROR:", err.message);
  process.exit(1);
});
