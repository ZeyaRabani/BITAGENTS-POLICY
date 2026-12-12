// Real, live market data from Jupiter's aggregator — no mocks, no API key needed.
const TOKENS = {
  SOL: { mint: "So11111111111111111111111111111111111111112", decimals: 9 },
  USDC: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 },
};

// Returns the real swap outcome for `amount` units of `fromSymbol` -> `toSymbol`,
// quoted live against Jupiter's aggregated liquidity (not a fixed rate).
export async function getQuote(fromSymbol, toSymbol, amount) {
  const from = TOKENS[fromSymbol];
  const to = TOKENS[toSymbol];
  if (!from || !to) throw new Error(`Unsupported token pair: ${fromSymbol}/${toSymbol}`);

  const rawAmount = Math.round(amount * 10 ** from.decimals);
  const url =
    `https://lite-api.jup.ag/swap/v1/quote?inputMint=${from.mint}` +
    `&outputMint=${to.mint}&amount=${rawAmount}&slippageBps=50`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Jupiter quote failed: ${res.status}`);
  const data = await res.json();

  const outAmount = Number(data.outAmount) / 10 ** to.decimals;
  const price = outAmount / amount;
  return { outAmount: Number(outAmount.toFixed(6)), price: Number(price.toFixed(6)) };
}
