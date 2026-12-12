// The tool registry. This is the harness's allowlist — if a tool isn't listed
// here, it can never be called, no matter what the AI layer asks for.
// Prices are real, live quotes from Jupiter's aggregator; swaps really
// execute on devnet (real SOL transfers, real devUSDC mint/transfer).
import { getQuote } from "./jupiter.js";
import { executeSwap, purchaseTicket, getAgentStatus } from "./onchain.js";
import { checkLocation, isLocationVerified, consumeLocationVerification } from "./location.js";
import { readFileSync, existsSync } from "fs";

const LOG_PATH = new URL("../decision-log.json", import.meta.url);

export const TIER_1_LIMIT_SOL = 1; // swaps at or above this need human approval
export const TICKET_PRICE_SOL = 0.01; // flat price, one ticket type

export const tools = {
  get_price: {
    // Tier 0 — read-only, always allowed, no risk. No on-chain record: a
    // price lookup has no real-world effect worth proving, and shouldn't
    // depend on devnet's RPC to answer quickly.
    tier: () => 0,
    recordOnChain: false,
    run: async ({ from, to }) => {
      const { price } = await getQuote(from, to, 1);
      return { pair: `${from}/${to}`, price };
    },
    // Schema the AI translation layer uses — this is the ONLY thing the AI
    // is allowed to see as "available tools." It never sees policy tiers.
    schema: {
      name: "get_price",
      description: "Look up the current exchange price between two tokens.",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string", description: "Token being priced, e.g. SOL" },
          to: { type: "string", description: "Quote token, e.g. USDC" },
        },
        required: ["from", "to"],
      },
    },
  },

  swap: {
    // Tier 1 if small/bounded, Tier 2 if it exceeds the auto-approval limit.
    tier: ({ amount }) => (amount >= TIER_1_LIMIT_SOL ? 2 : 1),
    run: async ({ amount, from, to }) => {
      const { outAmount } = await getQuote(from, to, amount);
      const { txSignature, explorerUrl } = await executeSwap({ amount, from, to, receivedAmount: outAmount });
      return { swapped: amount, from, to, received: outAmount, swapTxSignature: txSignature, swapExplorerUrl: explorerUrl };
    },
    schema: {
      name: "swap",
      description: "Swap one token for another.",
      parameters: {
        type: "object",
        properties: {
          amount: { type: "number", description: "Amount of `from` token to swap" },
          from: { type: "string", description: "Token to swap from, e.g. SOL" },
          to: { type: "string", description: "Token to swap to, e.g. USDC" },
        },
        required: ["amount", "from", "to"],
      },
    },
  },

  check_status: {
    // Tier 0 — just reading history back, no risk, always allowed. No
    // on-chain record, for the same reason as get_price.
    tier: () => 0,
    recordOnChain: false,
    run: async () => {
      const log = existsSync(LOG_PATH) ? JSON.parse(readFileSync(LOG_PATH, "utf8")) : [];
      // Skip the check_status call about to be logged for this very request.
      return { recent: log.slice(0, 5).map(({ tool, args, decision, timestamp }) => ({ tool, args, decision, timestamp })) };
    },
    schema: {
      name: "check_status",
      description: "Check the status of recent or pending requests, e.g. whether something was approved, rejected, or is still waiting.",
      parameters: { type: "object", properties: {} },
    },
  },

  get_wallet_status: {
    // Tier 0 — read-only, no risk, no on-chain record (same reason as
    // get_price/check_status). Lets the chat answer "what's my balance /
    // how many tickets do I have" directly from the agent's real devnet wallet.
    tier: () => 0,
    recordOnChain: false,
    run: async () => getAgentStatus(),
    schema: {
      name: "get_wallet_status",
      description: "Check the agent's own Solana wallet: its address, real SOL balance, devUSDC balance, and how many event tickets it currently holds.",
      parameters: { type: "object", properties: {} },
    },
  },

  verify_location: {
    // Tier 0 — the "confidential" step. The check + signing happens inside
    // the enclave boundary (src/enclave.ts) on the buyer's real GPS
    // coordinates (the browser's Geolocation API, not an IP lookup a VPN
    // could fake) — the raw coordinates are never written to the signed
    // record (see redactArgs below) or kept anywhere once the verdict is
    // produced.
    tier: () => 0,
    run: async ({ lat, lng }) => {
      const { verified, verifiedAt, enclavePublicKey, signature } = checkLocation(lat, lng);
      // enclavePublicKey/signature are safe to publish — they prove the
      // verdict came from the enclave boundary, without revealing where
      // the buyer actually is. verifiedAt is published too so anyone can
      // recompute the exact hash the enclave signed and check it against
      // the enclave's own key — independently of the harness.
      return { verified, verifiedAt, enclaveAttestation: { enclavePublicKey, signature } };
    },
    redactArgs: () => ({ lat: "[not published]", lng: "[not published]" }),
    schema: {
      name: "verify_location",
      description: "Verify the buyer's real GPS location meets this event's UK-residency requirement, without exposing or storing where they actually are.",
      parameters: {
        type: "object",
        properties: {
          lat: { type: "number", description: "Buyer's latitude" },
          lng: { type: "number", description: "Buyer's longitude" },
        },
        required: ["lat", "lng"],
      },
    },
  },

  purchase_ticket: {
    // Tier 1 — auto-executes, but only once a fresh, verified location
    // check exists (the precondition below, enforced by the harness, not
    // by the UI).
    tier: () => 1,
    selfRecords: true, // folds the harness's decision memo into this same purchase tx
    precondition: () => isLocationVerified(),
    preconditionMessage: () => "Location not verified (or verification expired) — buyer must verify residency first.",
    run: async (_args, recordMeta) => {
      const result = { price: TICKET_PRICE_SOL };
      const { txSignature, explorerUrl } = await purchaseTicket({
        priceSol: TICKET_PRICE_SOL,
        record: { ...recordMeta, result },
      });
      consumeLocationVerification();
      return { txSignature, explorerUrl, result };
    },
    schema: {
      name: "purchase_ticket",
      description: "Buy a ticket for the event. Auto-executes once location is verified.",
      parameters: { type: "object", properties: {} },
    },
  },
};
