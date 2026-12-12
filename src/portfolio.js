// A simulated portfolio — separate from the real (fee-only) devnet wallet
// balance. Debited/credited only when a swap actually executes, so the demo
// has something visually honest to show without moving real mainnet funds
// (Jupiter liquidity only exists on mainnet; the wallet lives on devnet).
import { readFileSync, writeFileSync, existsSync } from "fs";

const PORTFOLIO_PATH = new URL("../portfolio.json", import.meta.url);
const STARTING_BALANCES = { SOL: 10, USDC: 0 };

function load() {
  if (!existsSync(PORTFOLIO_PATH)) return { ...STARTING_BALANCES };
  return JSON.parse(readFileSync(PORTFOLIO_PATH, "utf8"));
}

function save(portfolio) {
  writeFileSync(PORTFOLIO_PATH, JSON.stringify(portfolio, null, 2));
}

export function getPortfolio() {
  return load();
}

// Only called when a swap genuinely executes (auto-approved or human-approved).
export function applySwap({ from, to, amount, received }) {
  const portfolio = load();
  portfolio[from] = Number(((portfolio[from] ?? 0) - amount).toFixed(6));
  portfolio[to] = Number(((portfolio[to] ?? 0) + received).toFixed(6));
  save(portfolio);
  return portfolio;
}
