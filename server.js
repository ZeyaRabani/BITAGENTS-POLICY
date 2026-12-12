// Thin web layer over the existing backend — no policy/ledger logic lives here,
// it only exposes what cli/user.js and cli/approver.js already do.
import "dotenv/config";
import express from "express";
import { readFileSync, existsSync } from "fs";
import { handleRequest, listPending, resolvePending } from "./src/policy.js";
import { translate } from "./src/translate.js";
import { getAgentPublicKey, getAgentBalance } from "./src/ledger.js";
import { getAgentTokenBalance, getAgentTicketBalance } from "./src/onchain.js";

const app = express();
app.use(express.json());
app.use(express.static(new URL("./public", import.meta.url).pathname));

const LOG_PATH = new URL("./decision-log.json", import.meta.url);

app.get("/api/agent", async (req, res) => {
  const [pubkey, balance, usdcBalance, tickets] = await Promise.all([
    getAgentPublicKey(),
    getAgentBalance(),
    getAgentTokenBalance(),
    getAgentTicketBalance(),
  ]);
  res.json({ pubkey, balance, usdcBalance, tickets });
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

const PORT = process.env.PORT || 4100;
app.listen(PORT, () => console.log(`Agents Policy demo running at http://localhost:${PORT}`));
