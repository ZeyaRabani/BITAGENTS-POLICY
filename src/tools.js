// The tool registry. This is the harness's allowlist — if a tool isn't listed
// here, it can never be called, no matter what the AI layer asks for.
// Prices are real, live quotes from Jupiter's aggregator; swaps really
// execute on devnet (real SOL transfers, real devUSDC mint/transfer).
import { getQuote } from "./jupiter.js";
import { executeSwap, purchaseTicket } from "./onchain.js";
import { checkLocation, isLocationVerified } from "./location.js";
import { readFileSync, existsSync } from "fs";

const LOG_PATH = new URL("../decision-log.json", import.meta.url);

export const TIER_1_LIMIT_SOL = 1; // swaps at or above this need human approval
export const STANDARD_TICKET_PRICE = 10; // devUSDC
export const VIP_TICKET_PRICE = 50; // devUSDC — requires human approval

export const tools = {
  get_price: {
    // Tier 0 — read-only, always allowed, no risk.
    tier: () => 0,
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
    // Tier 0 — just reading history back, no risk, always allowed.
    tier: () => 0,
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

  verify_location: {
    // Tier 0 — the "confidential" step. We have no real attested enclave
    // available (see README), so this runs as plain server code — but the
    // raw claim is never written to the signed record (see redactArgs
    // below) or kept anywhere once the verdict is produced.
    tier: () => 0,
    run: async ({ claimed_country }) => {
      const { verified, enclavePublicKey, signature } = checkLocation(claimed_country);
      // enclavePublicKey/signature are safe to publish — they prove the
      // verdict came from the enclave boundary, without revealing the claim.
      return { verified, enclaveAttestation: { enclavePublicKey, signature } };
    },
    redactArgs: () => ({ claimed_country: "[not published]" }),
    schema: {
      name: "verify_location",
      description: "Verify the buyer's location meets this event's UK-residency requirement, without exposing or storing where they actually are.",
      parameters: {
        type: "object",
        properties: { claimed_country: { type: "string", description: "The country the buyer says they're in" } },
        required: ["claimed_country"],
      },
    },
  },

  purchase_ticket: {
    // Tier 1 for a standard ticket, Tier 2 (human approval) for VIP.
    // Also gated by a precondition: no execution without a fresh, verified
    // location check — see policy.js.
    tier: ({ type }) => (type === "vip" ? 2 : 1),
    precondition: () => isLocationVerified(),
    preconditionMessage: () => "Location not verified (or verification expired) — buyer must verify residency first.",
    run: async ({ type }) => {
      const price = type === "vip" ? VIP_TICKET_PRICE : STANDARD_TICKET_PRICE;
      const { txSignature, explorerUrl } = await purchaseTicket({ price });
      return { type, price, ticketTxSignature: txSignature, ticketExplorerUrl: explorerUrl };
    },
    schema: {
      name: "purchase_ticket",
      description: "Buy a ticket for the event. 'standard' auto-executes once location is verified; 'vip' additionally requires human approval.",
      parameters: {
        type: "object",
        properties: { type: { type: "string", enum: ["standard", "vip"], description: "Ticket type" } },
        required: ["type"],
      },
    },
  },
};
