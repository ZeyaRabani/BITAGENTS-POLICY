FROM node:20-slim
WORKDIR /app
COPY package.json .
RUN npm install --omit=dev
COPY server.js .
# Confidential Space requires a non-root user for production images, and an
# explicit allowlist of which env vars the launcher may pass through.
RUN useradd -m enclave
USER enclave
LABEL "tee.launch_policy.allow_env_override"="CLAIMED_COUNTRY,WORKLOAD_IDENTITY_AUDIENCE,KMS_KEY_VERSION"
LABEL "tee.launch_policy.nonroot_container"="nonrootonly"
ENTRYPOINT ["node", "server.js"]
