// The policy harness: the deterministic gatekeeper. Never trusts the AI's
// judgment — only ever executes a tool call that's both registered and within
// its tier's rules. Every outcome (auto, approved, rejected, blocked) is
// signed and published via ledger.js, so none of this depends on anyone
// trusting this file.
import { tools } from "./tools.js";
import { recordDecision } from "./ledger.js";
import { applySwap } from "./portfolio.js";
import { readFileSync, writeFileSync, existsSync } from "fs";

const QUEUE_PATH = new URL("../pending-approvals.json", import.meta.url);
const LOG_PATH = new URL("../decision-log.json", import.meta.url);

function loadQueue() {
  return existsSync(QUEUE_PATH) ? JSON.parse(readFileSync(QUEUE_PATH, "utf8")) : [];
}
function saveQueue(queue) {
  writeFileSync(QUEUE_PATH, JSON.stringify(queue, null, 2));
}
function appendLocalLog(entry) {
  const log = existsSync(LOG_PATH) ? JSON.parse(readFileSync(LOG_PATH, "utf8")) : [];
  log.unshift(entry);
  writeFileSync(LOG_PATH, JSON.stringify(log, null, 2));
}

// toolName/args are assumed already-structured (the AI translation layer's job,
// built separately) — this function only ever enforces policy, never interprets intent.
export async function handleRequest(toolName, args) {
  const tool = tools[toolName];

  if (!tool) {
    const record = {
      tool: toolName,
      args,
      tier: null,
      decision: "BLOCKED_UNKNOWN_TOOL",
      timestamp: new Date().toISOString(),
    };
    const { txSignature, explorerUrl } = await recordDecision(record);
    const entry = { ...record, txSignature, explorerUrl, executed: false };
    appendLocalLog(entry);
    return entry;
  }

  const tier = tool.tier(args);

  if (tier <= 1) {
    const result = await tool.run(args);
    if (toolName === "swap") applySwap({ ...args, received: result.received });
    const decision = tier === 0 ? "AUTO_LOGGED" : "AUTO_APPROVED";
    const record = { tool: toolName, args, tier, decision, result, timestamp: new Date().toISOString() };
    const { txSignature, explorerUrl } = await recordDecision(record);
    const entry = { ...record, txSignature, explorerUrl, executed: true };
    appendLocalLog(entry);
    return entry;
  }

  // Tier 2 — pause and wait for a human. Nothing executes yet.
  const pending = {
    id: `pending-${Date.now()}`,
    tool: toolName,
    args,
    tier,
    status: "PENDING_APPROVAL",
    requestedAt: new Date().toISOString(),
  };
  const queue = loadQueue();
  queue.push(pending);
  saveQueue(queue);

  const record = { tool: toolName, args, tier, decision: "PENDING_APPROVAL", timestamp: pending.requestedAt };
  const { txSignature, explorerUrl } = await recordDecision(record);
  appendLocalLog({ ...record, txSignature, explorerUrl, executed: false });

  return { ...pending, decision: "PENDING_APPROVAL", txSignature, explorerUrl };
}

export async function listPending() {
  return loadQueue();
}

export async function resolvePending(id, approved) {
  const queue = loadQueue();
  const idx = queue.findIndex((p) => p.id === id);
  if (idx === -1) throw new Error(`No such pending request: ${id}`);
  const pending = queue[idx];
  queue.splice(idx, 1);
  saveQueue(queue);

  if (approved) {
    const result = await tools[pending.tool].run(pending.args);
    if (pending.tool === "swap") applySwap({ ...pending.args, received: result.received });
    const record = {
      tool: pending.tool,
      args: pending.args,
      tier: pending.tier,
      decision: "HUMAN_APPROVED",
      result,
      timestamp: new Date().toISOString(),
    };
    const { txSignature, explorerUrl } = await recordDecision(record);
    const entry = { ...record, txSignature, explorerUrl, executed: true };
    appendLocalLog(entry);
    return entry;
  }

  const record = {
    tool: pending.tool,
    args: pending.args,
    tier: pending.tier,
    decision: "HUMAN_REJECTED",
    timestamp: new Date().toISOString(),
  };
  const { txSignature, explorerUrl } = await recordDecision(record);
  const entry = { ...record, txSignature, explorerUrl, executed: false };
  appendLocalLog(entry);
  return entry;
}
