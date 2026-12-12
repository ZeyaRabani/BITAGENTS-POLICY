// The policy harness: the deterministic gatekeeper. Never trusts the AI's
// judgment — only ever executes a tool call that's both registered and within
// its tier's rules. Every outcome (auto, approved, rejected, blocked) is
// signed and published via ledger.js, so none of this depends on anyone
// trusting this file.
import { tools } from "./tools.js";
import { recordDecision } from "./ledger.js";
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
// What a tool is called with isn't always safe to publish (e.g. a claimed
// location) — redactArgs lets a tool say what goes in the signed record instead.
function redact(tool, args) {
  return tool?.redactArgs ? tool.redactArgs(args) : args;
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

  if (tool.precondition && !(await tool.precondition(args))) {
    const record = {
      tool: toolName,
      args: redact(tool, args),
      tier: tool.tier(args),
      decision: "BLOCKED_PRECONDITION_FAILED",
      reason: tool.preconditionMessage?.(),
      timestamp: new Date().toISOString(),
    };
    const { txSignature, explorerUrl } = await recordDecision(record);
    const entry = { ...record, txSignature, explorerUrl, executed: false };
    appendLocalLog(entry);
    return entry;
  }

  const tier = tool.tier(args);

  if (tier <= 1) {
    const decision = tier === 0 ? "AUTO_LOGGED" : "AUTO_APPROVED";

    // A tool whose own run() already submits a real on-chain transaction
    // (a purchase, a swap) can fold the harness's signed decision into
    // THAT transaction instead of this function publishing a second,
    // separate one — one action, one transaction, one proof to check.
    if (tool.selfRecords) {
      const recordMeta = { tool: toolName, args: redact(tool, args), tier, decision, timestamp: new Date().toISOString() };
      const { txSignature, explorerUrl, result } = await tool.run(args, recordMeta);
      const entry = { ...recordMeta, result, txSignature, explorerUrl, executed: true };
      appendLocalLog(entry);
      return entry;
    }

    const result = await tool.run(args);
    const record = { tool: toolName, args: redact(tool, args), tier, decision, result, timestamp: new Date().toISOString() };

    // Purely informational tools (price lookups, status checks) have no
    // real-world effect worth proving on-chain — publishing a devnet tx for
    // every one makes basic chat questions needlessly slow and fragile
    // under RPC rate limits. Only tools that change something real, or that
    // ARE the thing being proven (verify_location), get a signed record.
    if (tool.recordOnChain === false) {
      const entry = { ...record, executed: true };
      appendLocalLog(entry);
      return entry;
    }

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

  const record = { tool: toolName, args: redact(tool, args), tier, decision: "PENDING_APPROVAL", timestamp: pending.requestedAt };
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

  const tool = tools[pending.tool];

  if (approved) {
    const result = await tool.run(pending.args);
    const record = {
      tool: pending.tool,
      args: redact(tool, pending.args),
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
    args: redact(tool, pending.args),
    tier: pending.tier,
    decision: "HUMAN_REJECTED",
    timestamp: new Date().toISOString(),
  };
  const { txSignature, explorerUrl } = await recordDecision(record);
  const entry = { ...record, txSignature, explorerUrl, executed: false };
  appendLocalLog(entry);
  return entry;
}
