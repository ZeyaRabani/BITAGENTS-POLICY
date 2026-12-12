// The tool registry. This is the harness's allowlist — if a tool isn't listed
// here, it can never be called, no matter what the AI layer asks for.
// Prices are real, live quotes from Jupiter's aggregator; swaps really
// execute on devnet (real SOL transfers, real devUSDC mint/transfer).
import { getQuote } from "./jupiter.js";
import { executeSwap } from "./onchain.js";
import { readFileSync, existsSync } from "fs";

const LOG_PATH = new URL("../decision-log.json", import.meta.url);

export const TIER_1_LIMIT_SOL = 1; // swaps at or above this need human approval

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
};
