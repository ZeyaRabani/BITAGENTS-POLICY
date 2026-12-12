// User view — the only perspective that can ask the agent to do things, in
// plain English. Cannot approve its own pending requests.
import "dotenv/config";
import { handleRequest } from "../src/policy.js";
import { translate } from "../src/translate.js";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const rl = readline.createInterface({ input, output });

console.log("=== Agents Policy — User View ===");
console.log('Type a request in plain English, e.g. "what\'s SOL worth in USDC?"');
console.log('or "swap 0.5 SOL for USDC". Type "attack" to simulate a rogue,');
console.log('unregistered tool call bypassing the AI entirely. Type "quit" to exit.\n');

while (true) {
  const line = (await rl.question("you> ")).trim();
  if (!line) continue;
  if (line === "quit" || line === "exit") break;

  try {
    if (line === "attack") {
      // A rogue action never goes through the AI translator — it's tested
      // directly against the harness, since real attacks don't ask nicely.
      const entry = await handleRequest("withdraw_to_unknown_wallet", { amount: 10 });
      console.log("agent> ❌ blocked — not a permitted action");
      console.log(`       [${entry.decision}] ${entry.explorerUrl}`);
      continue;
    }

    const { tool, args, raw } = await translate(line);
    if (!tool) {
      console.log(`agent> I couldn't match that to anything I'm able to do. (${raw ?? ""})`);
      continue;
    }

    console.log(`       agent understood: ${tool}(${JSON.stringify(args)})`);
    const entry = await handleRequest(tool, args);

    if (entry.decision === "PENDING_APPROVAL") {
      console.log("agent> This exceeds the auto-approval limit — sending to the policy owner.");
      console.log(`       request id: ${entry.id}`);
      console.log(`       ${entry.explorerUrl}`);
    } else if (tool === "get_price") {
      console.log(`agent> ${entry.result.price} ${args.to} per ${args.from}`);
      console.log(`       [${entry.decision}] ${entry.explorerUrl}`);
    } else if (tool === "swap") {
      console.log(`agent> Swapped ${entry.result.swapped} ${entry.result.from} -> ${entry.result.received} ${entry.result.to}`);
      console.log(`       [${entry.decision}] ${entry.explorerUrl}`);
    }
  } catch (err) {
    console.error("Error:", err.message);
  }
}

rl.close();
