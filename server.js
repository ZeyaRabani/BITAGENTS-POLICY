// Thin web layer over the existing backend — no policy/ledger logic lives here,
// it only exposes what cli/user.js and cli/approver.js already do.
import "dotenv/config";
import express from "express";
import { readFileSync, existsSync } from "fs";
import { handleRequest, listPending, resolvePending } from "./src/policy.js";
import { translate } from "./src/translate.js";
import { getAgentPublicKey, getAgentBalance } from "./src/ledger.js";
import { getAgentTokenBalance, getAgentTicketBalance } from "./src/onchain.js";
import { verifyRecord } from "./src/verifyRecord.js";

const EVIDENCE_PATH = new URL("./gcp-confidential-space-evidence.json", import.meta.url);

const app = express();
app.use(express.json());
app.use(express.static(new URL("./public", import.meta.url).pathname));

const LOG_PATH = new URL("./decision-log.json", import.meta.url);

// Cached briefly so rapid polling (or several open tabs) doesn't each fire
// 3 fresh RPC calls at devnet's public endpoint, which rate-limits hard.
let agentCache = null;
const AGENT_CACHE_MS = 10_000;
app.get("/api/agent", async (req, res) => {
  if (!req.query.fresh && agentCache && Date.now() - agentCache.at < AGENT_CACHE_MS) {
    return res.json(agentCache.data);
  }
  const [pubkey, balance, usdcBalance, tickets] = await Promise.all([
    getAgentPublicKey(),
    getAgentBalance(),
    getAgentTokenBalance(),
    getAgentTicketBalance(),
  ]);
  agentCache = { at: Date.now(), data: { pubkey, balance, usdcBalance, tickets } };
  res.json(agentCache.data);
});

app.get("/api/log", (req, res) => {
  const log = existsSync(LOG_PATH) ? JSON.parse(readFileSync(LOG_PATH, "utf8")) : [];
  res.json(log);
});

app.get("/api/pending", async (req, res) => {
  res.json(await listPending());
});

app.post("/api/ask", async (req, res) => {
  try {
    const { message } = req.body;
    const { tool, args, raw } = await translate(message);
    if (!tool) {
      return res.json({ translated: null, raw: raw ?? "No matching tool." });
    }
    const entry = await handleRequest(tool, args);
    res.json({ translated: { tool, args }, entry });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Called directly by the "Verify my location" button with real coordinates
// from the browser's Geolocation API — bypasses the NL translation layer
// since this is a direct UI action, not a typed sentence.
app.post("/api/verify-location", async (req, res) => {
  try {
    const { lat, lng } = req.body;
    const entry = await handleRequest("verify_location", { lat, lng });
    res.json({ entry });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Called directly by the "Buy ticket" button — a direct UI action, not a
// typed sentence, so it skips the NL translation layer too.
app.post("/api/buy-ticket", async (req, res) => {
  try {
    const entry = await handleRequest("purchase_ticket", {});
    res.json({ entry });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/attack", async (req, res) => {
  try {
    const entry = await handleRequest("withdraw_to_unknown_wallet", { amount: 10 });
    res.json({ entry });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/resolve", async (req, res) => {
  try {
    const { id, approved } = req.body;
    const entry = await resolvePending(id, approved);
    res.json({ entry });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Powers the "Independent verify" tab — re-derives everything from devnet
// itself (not this server's own files), exactly like scripts/verify.js.
app.post("/api/verify-tx", async (req, res) => {
  try {
    let { txSignature } = req.body;
    if (!txSignature) {
      const log = existsSync(LOG_PATH) ? JSON.parse(readFileSync(LOG_PATH, "utf8")) : [];
      txSignature = log[0]?.txSignature;
      if (!txSignature) throw new Error("No ledger entries yet to verify.");
    }
    const pubkey = await getAgentPublicKey();
    const result = await verifyRecord(txSignature, pubkey);
    res.json({ txSignature, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Powers the "Confidential Space" tab — the real, captured GCP result.
app.get("/api/confidential-space-evidence", (req, res) => {
  if (!existsSync(EVIDENCE_PATH)) return res.status(404).json({ error: "No evidence file yet." });
  res.json(JSON.parse(readFileSync(EVIDENCE_PATH, "utf8")));
});

// Also for the "Confidential Space" tab — every real location check the
// enclave has signed, one row per buyer, GPS never included (redacted at
// the source — see tools.js's redactArgs for verify_location).
app.get("/api/location-verifications", (req, res) => {
  const log = existsSync(LOG_PATH) ? JSON.parse(readFileSync(LOG_PATH, "utf8")) : [];
  const verifications = log
    .filter((e) => e.tool === "verify_location")
    .map((e) => ({
      timestamp: e.timestamp,
      verified: e.result?.verified,
      enclavePublicKey: e.result?.enclaveAttestation?.enclavePublicKey,
      signature: e.result?.enclaveAttestation?.signature,
      txSignature: e.txSignature,
      explorerUrl: e.explorerUrl,
    }));
  res.json(verifications);
});

const PORT = process.env.PORT || 4100;
app.listen(PORT, () => console.log(`Agents Policy demo running at http://localhost:${PORT}`));
