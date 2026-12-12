# Agents Policy

**Track 3 — Verifiable AI Agents, powered by Solana.** ComputeWorks Hackathon, Dec 12 2026.

> You can let an AI agent act with real money, and still prove — to a total stranger, with zero trust in you — exactly what it did and didn't do.

## The use case

Acme Ops gives every team member their own AI trading agent, with its own Solana wallet
and a small operating balance. It works like a normal chat assistant:

- *"What's SOL trading at?"* → instant answer, no friction, nothing to approve.
- *"Swap 0.5 SOL for USDC so I can pay a vendor"* → under the threshold, so the agent
  just does it — but it still writes a permanent, public receipt every time, so finance
  has a complete paper trail without trusting anyone's word for it.
- *"Swap 5 SOL for USDC"* → over the threshold. The agent can't just do this — it
  pauses and sends it to whoever owns that budget. They approve or reject, and *that*
  decision is permanently recorded too.

It's a corporate card with a built-in spending limit and an unfalsifiable audit trail —
except the "card" is an AI agent.

## How it works

```
[User]                                        [Approver]
  |  "swap some SOL for USDC, not too much"         |
  v                                                  |
[Gemini — translation only]
  |  swap(amount: 0.5, from: SOL, to: USDC)
  v
[Policy harness — plain code, not AI, fixed rules]
  |
  +-- Tier 0, just looking -----------------> happens instantly
  |
  +-- Tier 1, small & bounded ---------------> happens instantly, signed + logged
  |
  +-- Tier 2, big or unusual ----------------> PAUSES ---> appears in Approver queue
                                                              |
                                                     approved -> executes, signed, logged
                                                     rejected -> nothing executes, still logged
  |
  v
[Solana devnet ledger — permanent, public, independently checkable]
```

The AI's only job is translating a messy sentence into a structured instruction. It has
no knowledge of tiers, approval, or the ledger, and it never decides what's allowed —
that's the harness's job, written in plain deterministic code. Every outcome, including
blocked and rejected ones, is hashed, signed with the agent's own key, and published as
a Solana transaction, so the record doesn't depend on anyone trusting this repo's backend.

**Example verification evidence (live on Solana devnet):**
- [Auto-logged price lookup](https://explorer.solana.com/tx/3SUmbmxrXPqqRr3EE8VZxASfAkCsZ2eao9fody6ZrPWyuqGR1fxsMHefcQyHZeADmawvAfpiD1vmptf4tPkir43H?cluster=devnet)
- [Blocked, unregistered tool call](https://explorer.solana.com/tx/56opch7Mfvh2mpjiQtMptNai8ue6PkzgyEEYZRYmWdhkGqRo4v5cvUfhSjjZ2btr47qQ3GyvH3VL8ZDxPKJTqh1Z?cluster=devnet)
- [Human-approved large swap](https://explorer.solana.com/tx/5cWBCAuroyEhWfDu76kybsZyZEsEjrdk9uds5864zoztzdffywpQ33kGwX6eZjtDMUyUkFex8M2E595doPFG3Mth?cluster=devnet)

Open any link above: the memo field contains the tool, arguments, tier, decision, a
SHA-256 hash of the record, and the agent's own signature over that hash — checkable by
anyone, against the agent's public key (`HgLVsPLBv2MYZC1PWXU57stMiasa3dh8Q4M7vdrsNC2H`),
without trusting this server at all.

## On "Solana confidential compute," honestly

The track names hardware-attested confidential compute (TEEs that prove code ran
untampered). We read the Solana Foundation's own repo and the hackathon's starter kit
before building: both describe it as "not audited, not for production," and the starter
kit's own README states its sidecar "cannot currently sign an agent's tool calls" — this
isn't usable by anyone at this event yet, including the organizers.

What we built instead is the layer that *is* fully real today: the agent's own signature
over every decision, published to Solana, checkable independently. It protects the
*record* (nobody can edit it after the fact) rather than the *live execution* (nobody
could peek inside while it ran) — a lighter but fully working version of the same idea.
The honest upgrade path, once hardware attestation is usable, is to have the enclave
itself hold the signing key instead of a process-local one.

## What's real, not simulated

- **Translation** — Gemini (`gemini-3.8-flash`), function-calling only, no policy knowledge.
- **Prices** — live quotes from Jupiter's aggregator (`lite-api.jup.ag`), not a fixed rate.
- **Swaps actually execute on devnet** — real SOL leaves the agent's wallet and real
  **devUSDC** (a devnet SPL token we mint ourselves, since real USDC has no faucet or
  liquidity on devnet) is really minted or transferred back. Nothing is bookkept in a
  local file — both balances are read live from the chain. Jupiter has no devnet
  liquidity, so this is our own minimal counterparty (a treasury wallet) rather than a
  routed Jupiter swap; the price used is still Jupiter's real mainnet quote.
- **Policy tiers, approval queue, ledger** — real logic, no mocks.
- **The ledger itself** — real, signed Solana **devnet** transactions via the Memo program.

## Running it

```bash
npm install
cp .env.example .env   # add your own GEMINI_API_KEY
node scripts/setup-wallet.js   # generates the agent's devnet wallet (test-only keys)
# fund it with devnet SOL (faucet.solana.com, or ask a human to run the faucet form)
node scripts/setup-token.js    # creates the devUSDC mint + treasury wallet, one time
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

Node.js, `@solana/web3.js`, Solana devnet + Memo program, Gemini API (function calling),
Jupiter aggregator (live quotes), Express, vanilla JS/CSS frontend.

## What's not built

- Real hardware-attested confidential compute (see above — not usable by anyone yet).
- Mainnet execution — this is intentionally devnet-only; no real funds ever move.
- A real liquidity-routed swap — Jupiter has no devnet pools, so devUSDC is minted/held
  by a treasury wallet we control rather than traded against independent liquidity.
