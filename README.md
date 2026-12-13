# BITAGENTS TicketGate

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Solana](https://img.shields.io/badge/Solana-devnet-9945FF.svg)](https://explorer.solana.com/?cluster=devnet)

**Track 3 — Verifiable AI Agents, powered by Solana.** Built for the ComputeWorks Hackathon
(Dec 12 2026), now open source under the MIT License for anyone to run, fork, or build on.

**Demo video:** [Loom walkthrough](https://www.loom.com/share/fbf4ed5712b148329a5f50a55ec6bebd)

> You can let an AI agent act on sensitive information and real money, and still prove —
> to a total stranger, with zero trust in you — exactly what it did and didn't do.

## The use case

Big tours sell out to resellers and overseas bots within seconds, because anyone,
anywhere, can buy. TicketGate is a static, Ticketmaster-style listing page with one real,
buyable show — a fictional artist's "final show, ever" — that will only sell to buyers who
can prove they're genuinely in the UK, using their actual GPS location (not an IP lookup a
VPN can spoof), without ever publishing *where* they actually are.

- Click **Verify my location** → the browser's real Geolocation API supplies GPS
  coordinates, checked against the UK's bounds inside an isolated signing boundary. Only
  the yes/no verdict is ever published or logged — the coordinates themselves never are.
- Click **Buy ticket (0.01 SOL)** → auto-executes, but **only** if location was verified in
  the last 10 minutes — otherwise the harness blocks it outright, signed and logged, same
  as any other refused action.
- The **"simulate a rogue, unregistered tool call"** button shows a second, distinct kind
  of block: an action that never goes through the harness's own tool registry at all —
  caught and rejected before it's even tiered.

## How it works

```
[Buyer]
  |  clicks "Verify my location" -> browser Geolocation API -> real lat/lng
  v
[Policy harness — plain code, not AI, fixed rules]
  |
  +-- Tier 0, verify_location --------> enclave signs a verdict; raw coordinates never
  |                                     stored or published, only the verdict is
  |
  +-- Tier 1, purchase_ticket, gated -> BLOCKED if not verified; else signed + logged,
  |                                     0.01 SOL transferred, 1 Ticket token minted
  |
  +-- unregistered tool call ---------> rejected outright, before tiering even runs
  |
  v
[Solana devnet ledger — permanent, public, independently checkable]
```

The buy/verify buttons call the harness directly — no AI in that path, since a button
click is already a structured action, not a sentence to interpret. A second, free-text
input still exists (and a separate, untouched financial-agent scenario, see below) where
Gemini's only job is translating a messy sentence into a structured instruction; it has no
knowledge of tiers, gating, or the ledger, and never decides what's allowed — that's the
harness's job. Every outcome, including blocked ones, is hashed, signed with the agent's
own key, and published as a Solana transaction — but a tool can declare which of its own
arguments are sensitive (`redactArgs`), and the harness publishes only what that tool
allows. For `verify_location`, that's never the raw coordinates themselves, only the
verdict.

**Example verification evidence (live on Solana devnet):**
- [Blocked: an unregistered tool call, rejected outside the harness entirely](https://explorer.solana.com/tx/3haUjcpUx7FAABfjcoV5wsQPN3kRRLzFfd69nxKnFQHmTum3vovt66tUKXRwYnXHS25RydM9kyzDFLkGm7kMJsWa?cluster=devnet)
- [Blocked: ticket purchase attempted before location was verified](https://explorer.solana.com/tx/5ir2QaFuisA2d4DRsMf3ozG6vT6zaRQh5CbPjhhPgYZ2d7ZDw548FfmcvmqLyuDPgGeBxf26QKqyKwCdFW7WqD5S?cluster=devnet)
- [Location verified from real GPS coordinates — note the published record contains no coordinates, only the verdict](https://explorer.solana.com/tx/4UbTtRkRAUjqimJzgTXrUDaRNxgNjPz72S5hH2gE3p7TW2xbBMsDN2CVotU9EwJ8efSDMr68RE5ZD4sNKcF6MnWr?cluster=devnet)
- [Ticket purchased, auto-executed on devnet for 1 real SOL](https://explorer.solana.com/tx/5WWnbBZB16uweUsrqUKfJngyjysBRNyxatjaD1No4aT6EYap66WZbw9qSEb7yMmG6nAtKtMHfF1NQXjm2hMxNXqs?cluster=devnet)

Open any link above: the memo field contains the tool, (redacted, where sensitive)
arguments, tier, decision, a SHA-256 hash of the record, and the agent's own signature
over that hash — checkable by anyone, against the agent's public key
(`HgLVsPLBv2MYZC1PWXU57stMiasa3dh8Q4M7vdrsNC2H`), without trusting this server at all.
Run `node scripts/verify.js <tx-signature>` to check that independently yourself.

## On "Solana confidential compute," honestly

The track names hardware-attested confidential compute (TEEs that prove code ran
untampered, on private data, without even the operator seeing it). We read the Solana
Foundation's own repo and the hackathon's starter kit before building: both describe it
as "not audited, not for production," and the starter kit's own README states its
sidecar "cannot currently sign an agent's tool calls" — this isn't usable by anyone at
this event yet, including the organizers.

What confidential compute is *for*, though, is exactly this use case: computing on a
piece of private data (a buyer's real location) and only ever exposing the verdict, not
the input. We built that property for real, just not with hardware isolation.

**The enclave boundary, simulated (`src/enclave.ts`).** The location check and its
signing key live in one isolated module. Nothing outside it — not the harness, not the
Solana ledger code, not this README's author — can read that key or the raw claim once
`runLocationCheckInEnclave()` returns. It takes the sensitive input in and returns only
a signed verdict out: `{ verified, verifiedAt, enclavePublicKey, signature }`. Anyone can
independently re-check that signature (`node scripts/verify-enclave.js`) without ever
touching the key — the same "sign once, verify forever, by anyone" pattern as the Solana
ledger, just for a second, independent trust boundary. That claim is also never written
to our own local decision log or the signed Solana record — `verify_location`'s
`redactArgs` strips it before anything is published.

**What this does and doesn't prove.** It proves separation of duties: even a compromised
harness process can't forge a verdict, because it never held the enclave's key. It does
*not* prove hardware attestation — there's no proof here that this exact code, unmodified,
is what produced the signature; today you're trusting our source code for that, not a
chip's signed word. The real missing piece is attestation, and GCP Confidential Space can
supply it today: a Confidential VM (AMD SEV-SNP / Intel TDX) runs this exact check as a
container with a registered image digest, and on boot, Workload Identity Federation grants
it access to a Cloud KMS signing key *only if* Google's own Attestation Verifier confirms
genuine confidential hardware and a matching image hash. Swap `enclave.ts`'s local key for
that gated KMS key, and the same signature now carries a hardware-backed guarantee anyone
can check against Google's and AMD/Intel's public roots of trust, not just ours.

**We actually built and ran this, not just described it.** `confidential/` holds the real
container; `scripts/gcp-confidential-space-setup.sh` is the full deployment — a real AMD
SEV Confidential VM, a Cloud KMS key whose IAM policy grants sign access *only* to a
Workload Identity Federation principal matching our exact image digest, confirmed via a
genuine Google attestation token. The result, captured live and saved at
`gcp-confidential-space-evidence.json`:

```json
{
  "verified": true,
  "signature": "MEYCIQC2vwWhJb38+nberGe7Svxt4fj4d7YFov+iO9ION5r1zgIhAJqODM33pEXzmA7HFC1aEiFuOHoAIUpYgEfHIv8MqRTV",
  "attestationTokenClaims": { "hwmodel": "GCP_AMD_SEV", "swname": "CONFIDENTIAL_SPACE", "secboot": true,
    "image_digest": "sha256:45521f1ea0201994ba4c1c3866779fa26c9823313a70170d6d045cc503f2cc29" }
}
```

That KMS signature only exists because Google's Attestation Verifier confirmed genuine SEV
hardware running exactly that image digest — not source code we're asking you to trust.
We ran this on the debug image family for console visibility while testing (`dbgstat:
"enabled"` in the token reflects that); the production image family is a one-flag swap
(`--image-family=confidential-space`) and disables that flag for a stricter guarantee, at
the cost of losing stdout visibility. The live demo itself still runs the local, simulated
`enclave.ts` boundary — this GCP deployment is additional, independently-verifiable proof
that the harder, hardware-backed version is real and already working, not just a slide.

## What's real, not simulated

- **Translation** — Gemini (`gemini-3.8-flash`), function-calling only, no policy knowledge.
- **Location gating** — a real precondition enforced by the harness, not a UI nicety: an
  unverified purchase is genuinely refused and signed as blocked, every time.
- **Ticket purchases actually execute on devnet** — a buyer's real SOL (0.01 SOL per ticket)
  is really transferred to a treasury wallet, and a real **Ticket** SPL token is really
  minted back to them. Both balances are read live from the chain, nothing bookkept
  locally.
- **Location verification uses real GPS** — the browser's actual Geolocation API, not a
  self-reported claim or an IP lookup a VPN could fake.
- **Policy tiers, gating, approval queue, ledger** — real logic, no mocks.
- **The ledger itself** — real, signed Solana **devnet** transactions via the Memo program.
- **A second agent, same unmodified harness** — `get_price`/`swap`/`check_status` (a
  financial trading-agent scenario, swapping real SOL for devUSDC via live Jupiter
  quotes) still works end-to-end, proving the harness isn't hardcoded to one use case.

## Running it

```bash
npm install
cp .env.example .env   # add your own GEMINI_API_KEY
node scripts/setup-wallet.js   # generates the agent's devnet wallet (test-only keys)
# fund it with devnet SOL (faucet.solana.com, or ask a human to run the faucet form)
node scripts/setup-token.js    # creates the devUSDC mint + treasury wallet, one time
node scripts/setup-ticket-mint.js   # creates the real devnet Ticket mint, one time
npm start   # = node --import tsx server.js (tsx runs src/enclave.ts directly, no build step)
```

Open `http://localhost:4100`. Toggle between **User view** (ask the agent things in
plain English) and **Approver view** (review and resolve anything paused). A CLI version
of each exists too, for scripting: `node cli/user.js` / `node cli/approver.js`.

`node scripts/smoke-test.js` exercises every policy path — auto-logged, auto-approved,
pending → approved, and blocked — against real devnet transactions.

`node scripts/verify.js <tx-signature>` independently re-verifies any ledger entry
straight from devnet — no trust in this app's backend, just the public chain and the
agent's known public key. `node scripts/tamper-demo.js <tx-signature>` shows what
happens if a record is altered after the fact: the signature check fails immediately.

`node scripts/verify-enclave.js` independently re-checks the enclave's last signed
location verdict, against the enclave's own public key — no trust in the harness needed.

## Stack

Node.js, TypeScript (`src/enclave.ts`, run directly via `tsx`, no build step),
`@solana/web3.js`, Solana devnet + Memo + Token programs, Gemini API (function calling),
Jupiter aggregator (live quotes, used by the second financial-agent scenario), Express,
vanilla JS/CSS frontend.

## What's not built

- Real hardware-attested confidential compute (see above — not usable by anyone yet).
  `src/enclave.ts` simulates the *isolation boundary* (separate signing key, verdict-only
  output) but runs as a plain Node module, not inside real confidential-compute hardware.
- Mainnet execution — this is intentionally devnet-only; no real funds ever move.
- A real country-boundary check — the enclave uses a simple UK lat/lng bounding box, not
  an actual coastline polygon, so a few border-adjacent coordinates near the edge of the
  box could misclassify; good enough to prove the "real GPS, redacted, signed" pattern.
- A real liquidity-routed swap for the financial-agent scenario — Jupiter has no devnet
  pools, so devUSDC is minted/held by a treasury wallet we control.

## Contributing

Issues and PRs welcome — the gaps listed above (`What's not built`) are the most useful
places to start, especially swapping the simulated enclave boundary for the GCP
Confidential Space deployment end-to-end. Keep devnet-only behavior unless a PR explicitly
adds mainnet support behind its own flag.

## License

MIT — see [LICENSE](LICENSE). Use it, fork it, ship it.
