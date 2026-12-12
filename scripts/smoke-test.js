// Exercises every policy path for real: Tier 0, Tier 1, Tier 2 (pending -> approved),
// and an unregistered tool being blocked. Each step sends a real devnet transaction.
import { handleRequest, listPending, resolvePending } from "../src/policy.js";

function assert(cond, msg) {
  if (!cond) throw new Error("FAILED: " + msg);
  console.log("ok:", msg);
}

const priceEntry = await handleRequest("get_price", { from: "SOL", to: "USDC" });
assert(priceEntry.decision === "AUTO_LOGGED", "Tier 0 price lookup auto-logs");
assert(priceEntry.executed === true, "Tier 0 executes immediately");

const smallSwap = await handleRequest("swap", { amount: 0.01, from: "SOL", to: "USDC" });
assert(smallSwap.decision === "AUTO_APPROVED", "Tier 1 small swap auto-approves");
assert(smallSwap.tier === 1, "small swap classified as Tier 1");

const bigSwap = await handleRequest("swap", { amount: 5, from: "SOL", to: "USDC" });
assert(bigSwap.decision === "PENDING_APPROVAL", "Tier 2 big swap pauses for approval");
assert(bigSwap.tier === 2, "big swap classified as Tier 2");

const pending = await listPending();
assert(pending.some((p) => p.id === bigSwap.id), "big swap appears in the approver's queue");

const resolved = await resolvePending(bigSwap.id, true);
assert(resolved.decision === "HUMAN_APPROVED", "approver approving executes and logs it");
assert(resolved.executed === true, "approved swap actually executed");

const attack = await handleRequest("withdraw_to_unknown_wallet", { amount: 10 });
assert(attack.decision === "BLOCKED_UNKNOWN_TOOL", "unregistered tool is blocked, not executed");
assert(attack.executed === false, "blocked action never executes");

console.log("\nAll policy paths verified against real devnet transactions.");
