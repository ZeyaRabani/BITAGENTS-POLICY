// The tool registry. This is the harness's allowlist — if a tool isn't listed
// here, it can never be called, no matter what the AI layer asks for.
// Prices/swaps are mocked for now; real Jupiter wiring comes later.

const MOCK_RATE = { "SOL/USDC": 148.32 };

export const TIER_1_LIMIT_SOL = 1; // swaps at or above this need human approval

export const tools = {
  get_price: {
    // Tier 0 — read-only, always allowed, no risk.
    tier: () => 0,
    run: async ({ from, to }) => {
      const pair = `${from}/${to}`;
      const price = MOCK_RATE[pair];
      if (price === undefined) throw new Error(`No mock price for ${pair}`);
      return { pair, price };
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
      const rate = MOCK_RATE[`${from}/${to}`];
      if (rate === undefined) throw new Error(`No mock rate for ${from}/${to}`);
      const received = Number((amount * rate).toFixed(4));
      return { swapped: amount, from, to, received };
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
};
