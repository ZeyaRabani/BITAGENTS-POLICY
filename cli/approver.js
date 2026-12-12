// Approver view — the only perspective that can approve or reject Tier 2
// requests. Has no chat box; only ever reviews what the agent is asking permission for.
import { listPending, resolvePending } from "../src/policy.js";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const rl = readline.createInterface({ input, output });

console.log("=== Agents Policy — Approver View ===");
console.log("Commands: list | approve <id> | reject <id> | quit\n");

while (true) {
  const line = (await rl.question("approver> ")).trim();
  if (!line) continue;
  const [cmd, id] = line.split(/\s+/);
  if (cmd === "quit" || cmd === "exit") break;

  if (cmd === "list") {
    const pending = await listPending();
    if (pending.length === 0) console.log("No actions awaiting approval.");
    for (const p of pending) {
      console.log(`${p.id}  ${p.tool}(${JSON.stringify(p.args)})  tier ${p.tier}  requested ${p.requestedAt}`);
    }
  } else if (cmd === "approve" || cmd === "reject") {
    try {
      const entry = await resolvePending(id, cmd === "approve");
      console.log(`[${entry.decision}] ${entry.explorerUrl}`);
    } catch (err) {
      console.error("Error:", err.message);
    }
  } else {
    console.log("Unknown command.");
  }
}

rl.close();
