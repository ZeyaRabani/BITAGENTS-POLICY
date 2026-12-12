#!/usr/bin/env bash
# Real GCP Confidential Space deployment for the enclave in confidential/.
# Run top to bottom. Fill in PROJECT_ID and BILLING_ACCOUNT_ID first.
set -euo pipefail

PROJECT_ID="ticketgate-confidential"      # change if you want to reuse an existing project
BILLING_ACCOUNT_ID="XXXXXX-XXXXXX-XXXXXX" # from: gcloud billing accounts list
REGION="us-central1"
ZONE="us-central1-a"
REPO="ticketgate-repo"
KEYRING="ticketgate-ring"
KEY="enclave-signing-key"
POOL="ticketgate-pool"
PROVIDER="attestation-verifier"
SA_NAME="enclave-workload"

# --- 1. Project + billing ---
gcloud projects create "$PROJECT_ID" --set-as-default || true
gcloud config set project "$PROJECT_ID"
gcloud billing projects link "$PROJECT_ID" --billing-account="$BILLING_ACCOUNT_ID"

# --- 2. APIs ---
gcloud services enable compute.googleapis.com confidentialcomputing.googleapis.com \
  artifactregistry.googleapis.com cloudkms.googleapis.com iamcredentials.googleapis.com

PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format="value(projectNumber)")

# --- 3. KMS signing key ---
gcloud kms keyrings create "$KEYRING" --location=global || true
gcloud kms keys create "$KEY" --location=global --keyring="$KEYRING" \
  --purpose=asymmetric-signing --default-algorithm=ec-sign-p256-sha256 || true
KEY_VERSION="projects/$PROJECT_ID/locations/global/keyRings/$KEYRING/cryptoKeys/$KEY/cryptoKeyVersions/1"

# --- 4. Build + push the container ---
gcloud artifacts repositories create "$REPO" --repository-format=docker --location="$REGION" || true
gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet
IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/enclave"
docker build -t "${IMAGE}:latest" "$(dirname "$0")/../confidential"
docker push "${IMAGE}:latest"
DIGEST=$(docker inspect --format='{{index .RepoDigests 0}}' "${IMAGE}:latest" | sed 's/.*@//')
echo "Image digest: $DIGEST"

# --- 5. Workload service account ---
gcloud iam service-accounts create "$SA_NAME" || true
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${SA_EMAIL}" --role="roles/confidentialcomputing.workloadUser" --quiet
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${SA_EMAIL}" --role="roles/logging.logWriter" --quiet

# --- 6. Workload Identity Pool + attestation-gated provider ---
gcloud iam workload-identity-pools create "$POOL" --location=global || true
gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" \
  --location=global --workload-identity-pool="$POOL" \
  --issuer-uri="https://confidentialcomputing.googleapis.com/" \
  --allowed-audiences="https://sts.googleapis.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.image_digest=assertion.submods.container.image_digest" \
  --attribute-condition="assertion.swname == 'CONFIDENTIAL_SPACE' && assertion.submods.container.image_digest == '${DIGEST}'" \
  || echo "Provider exists - update it manually if the digest changed: gcloud iam workload-identity-pools providers update-oidc"

AUDIENCE="//iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}"

# --- 7. Grant ONLY that attested image's identity sign access on the KMS key ---
gcloud kms keys add-iam-policy-binding "$KEY" --location=global --keyring="$KEYRING" \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/attribute.image_digest/${DIGEST}" \
  --role="roles/cloudkms.signerVerifier"

# --- 8. Launch the Confidential Space VM (one-shot job) ---
gcloud compute instances create ticketgate-enclave-vm \
  --confidential-compute-type=SEV --maintenance-policy=TERMINATE --shielded-secure-boot \
  --scopes=cloud-platform --zone="$ZONE" --min-cpu-platform="AMD Milan" \
  --image-project=confidential-space-images --image-family=confidential-space \
  --service-account="$SA_EMAIL" \
  --metadata="^~^tee-image-reference=${IMAGE}@${DIGEST}~tee-container-log-redirect=true~tee-env-CLAIMED_COUNTRY=UK~tee-env-WORKLOAD_IDENTITY_AUDIENCE=${AUDIENCE}~tee-env-KMS_KEY_VERSION=${KEY_VERSION}"

echo "Waiting 60s for the VM to boot and the container to run..."
sleep 60
echo "--- serial console output (look for the JSON result line, or ENCLAVE_ERROR) ---"
gcloud compute instances get-serial-port-output ticketgate-enclave-vm --zone="$ZONE" | grep -E "ENCLAVE|verified" || true

echo "Done. To avoid ongoing cost, delete the VM when you're finished demoing:"
echo "  gcloud compute instances delete ticketgate-enclave-vm --zone=$ZONE --quiet"
