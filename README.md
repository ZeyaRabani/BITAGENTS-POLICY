# TicketGate

**Track 3 — Verifiable AI Agents, powered by Solana.** ComputeWorks Hackathon, Dec 12 2026.

> You can let an AI agent act on sensitive information and real money, and still prove —
> to a total stranger, with zero trust in you — exactly what it did and didn't do.

## The use case

Big tours sell out to resellers and overseas bots within seconds, because anyone,
anywhere, can buy. TicketGate is an AI ticket-buying agent for a real artist's show that
will only sell to buyers who can show they're genuinely in the UK — without ever
publishing *where* they actually are.

- *"What's a VIP ticket cost?"* → instant answer, no friction, nothing to approve or verify.
- *"Verify my location, I'm in the UK"* → the harness checks the claim, but only ever
  publishes the yes/no verdict. The claim itself is never written to the ledger or kept
  anywhere once the verdict is produced.
- *"Buy a standard ticket"* → auto-executes, but **only** if location was verified in the
  last 10 minutes — otherwise the harness blocks it outright, signed and logged, same as
  any other refused action.
- *"Buy a VIP ticket"* → bigger purchase, so it pauses for a human (the venue's anti-bot
  reviewer) to approve, even though location is already verified.

## How it works

```
[Buyer]                                       [Anti-bot reviewer]
  |  "verify my location, I'm in the UK"            |
  v                                                  |
[Gemini — translation only]
  |  verify_location(claimed_country: "UK")
  v
[Policy harness — plain code, not AI, fixed rules]
  |
  +-- Tier 0, just checking -----------------------> verdict only, raw claim never stored/published
  |
  +-- Tier 1, standard ticket, gated --------------> BLOCKED if not verified; else signed + logged
  |
  +-- Tier 2, VIP ticket, gated -------------------> PAUSES ---> appears in reviewer queue
                                                              |
                                                     approved -> executes, signed, logged
                                                     rejected -> nothing executes, still logged
  |
  v
[Solana devnet ledger — permanent, public, independently checkable]
```

The AI's only job is translating a messy sentence into a structured instruction. It has
no knowledge of tiers, gating, or the ledger, and it never decides what's allowed — that's
the harness's job, written in plain deterministic code. Every outcome, including blocked
ones, is hashed, signed with the agent's own key, and published as a Solana transaction —
but a tool can declare which of its own arguments are sensitive (`redactArgs`), and the
harness publishes only what that tool allows. For `verify_location`, that's never the
claimed location itself, only the verdict.

**Example verification evidence (live on Solana devnet):**
- [Blocked: ticket purchase attempted before location was verified](https://explorer.solana.com/tx/YY68mM3utmxqRAR57i2UGqJo1HjyGMkAsneScskHfKuNbRvDgNrJoWtVoFaJL4e9TXrEjbB5WZNfTgtueQXevi1?cluster=devnet)
- [Location verified — note the published record contains no location, only the verdict](https://explorer.solana.com/tx/2v3Rcxt1rDrR9NxTzHXa2bo6unR6LegkLVvpw2C8N8DC57t1GUboDejKm6NQZ2J5gZXEHUpnKube77mipPmDvAdK?cluster=devnet)
- [Standard ticket, auto-executed on devnet](https://explorer.solana.com/tx/tgszmKvwtiwsNHE5SD2x3i3JqGb6t5poS8ewDLnbWjEpQSRZx8CgZcXfnYCJxBJJRYXjhUK2E6H5Qhjw7XACgY2?cluster=devnet)
- [VIP ticket, paused then human-approved](https://explorer.solana.com/tx/2uDtLR9X6ft67P9bHBCa2He5FET4xZaVk4D9ctEf3b9GVvDMnMk5YrbHq9iL5HJgSbabgmQzUv7D8UPHhkzS9uRR?cluster=devnet)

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
the input. We built that property for real, just not with hardware isolation — the
check runs in plain server code (`src/location.js`), but the raw claim is never written
to our own local decision log, never included in the signed Solana record
(`verify_location`'s `redactArgs` strips it before anything is published), and isn't
kept once the verdict is produced. What's missing versus real confidential compute is
the *attestation* that this exact code, unmodified, is what actually ran — today you're
trusting our source code for that, not a hardware proof. The honest upgrade path, once
attestation is usable, is to run `src/location.js` inside an enclave that signs its own
attestation alongside the verdict.

## What's real, not simulated

- **Translation** — Gemini (`gemini-3.8-flash`), function-calling only, no policy knowledge.
- **Location gating** — a real precondition enforced by the harness, not a UI nicety: an
  unverified purchase is genuinely refused and signed as blocked, every time.
- **Ticket purchases actually execute on devnet** — a buyer's real devUSDC (a devnet SPL
  token we mint ourselves, since real USDC has no faucet or liquidity on devnet) is
  really transferred to a treasury wallet, and a real **Ticket** SPL token is really
  minted back to them. Both balances are read live from the chain, nothing bookkept
  locally.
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
node server.js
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

## Stack

Node.js, `@solana/web3.js`, Solana devnet + Memo + Token programs, Gemini API (function
calling), Jupiter aggregator (live quotes, used by the second financial-agent scenario),
Express, vanilla JS/CSS frontend.

## What's not built

- Real hardware-attested confidential compute (see above — not usable by anyone yet).
  Location verification runs as plain, honest server code, not inside an enclave.
- Mainnet execution — this is intentionally devnet-only; no real funds ever move.
- A real geolocation source — the demo takes a self-reported country claim rather than
  a device GPS/IP signal, to keep the live demo reliable; the gating logic downstream
  of that claim (block vs. verify vs. redact) is unaffected by how the claim arrives.
- A real liquidity-routed swap for the financial-agent scenario — Jupiter has no devnet
  pools, so devUSDC is minted/held by a treasury wallet we control.
