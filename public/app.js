const consoleEl = document.getElementById("console");
const askForm = document.getElementById("ask-form");
const askInput = document.getElementById("ask-input");
const attackBtn = document.getElementById("attack-btn");
const pendingList = document.getElementById("pending-list");
const pendingCount = document.getElementById("pending-count");
const ledgerBody = document.getElementById("ledger-body");
const walletBadge = document.getElementById("wallet-badge");

// --- view toggle ---
document.querySelectorAll(".toggle-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".toggle-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`view-${btn.dataset.view}`).classList.add("active");
    if (btn.dataset.view === "approver") refreshApprover();
    if (btn.dataset.view === "confidential") loadConfidentialSpaceEvidence();
  });
});

// --- independent verify tab ---
const verifyForm = document.getElementById("verify-form");
const verifyInput = document.getElementById("verify-input");
const verifyResultEl = document.getElementById("verify-result");

verifyForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  verifyResultEl.innerHTML = `<div class="verify-loading">Fetching the transaction from devnet and re-checking the signature…</div>`;
  const res = await fetch("/api/verify-tx", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ txSignature: verifyInput.value.trim() || undefined }),
  });
  const data = await res.json();
  if (!res.ok) {
    verifyResultEl.innerHTML = `<div class="verify-fail">⚠️ ${escapeHtml(data.error)}</div>`;
    return;
  }
  const enclaveRows = data.enclave ? `
    <div class="verify-layer-label">Layer 2 — only present on a location check</div>
    <div class="verify-row">${data.enclave.enclaveSigValid ? "✅" : "❌"} signed by the <strong>enclave's own key</strong> (${data.enclave.enclavePublicKey.slice(0, 10)}…) — not the agent's wallet key</div>
    <div class="verify-row hint">This is what a ticket purchase doesn't have: proof the UK-residency check ran inside an isolated signing boundary the harness itself can't fake — it can only relay what the enclave already signed.</div>` : `
    <div class="verify-row hint">No enclave layer on this record — it's a plain harness action (like a ticket purchase), not a confidential-compute check.</div>`;
  verifyResultEl.innerHTML = `
    <div class="verify-row"><a class="tx-link" href="https://explorer.solana.com/tx/${data.txSignature}?cluster=devnet" target="_blank" rel="noopener">${data.txSignature}</a></div>
    <div class="verify-row"><strong>${data.record.tool}</strong> — ${data.record.decision}</div>
    <div class="verify-layer-label">Layer 1 — every record has this</div>
    <div class="verify-row">${data.hashMatches ? "✅" : "❌"} hash matches the record contents (nothing was edited after signing)</div>
    <div class="verify-row">${data.sigValid ? "✅" : "❌"} signed by the <strong>agent's wallet key</strong> (the harness itself)</div>
    ${enclaveRows}
    <div class="verify-row verify-verdict ${data.verified ? "pass" : "fail"}">${data.verified ? "VERIFIED — authentic and untampered." : "FAILED — do not trust this record."}</div>
    <pre class="verify-json">${escapeHtml(JSON.stringify(data.record, null, 2))}</pre>`;
});

// --- confidential space tab ---
async function loadConfidentialSpaceEvidence() {
  const el = document.getElementById("confidential-result");
  const res = await fetch("/api/confidential-space-evidence");
  if (!res.ok) {
    el.innerHTML = `<div class="verify-fail">No evidence captured yet.</div>`;
    return;
  }
  loadLocationVerifications();
  const data = await res.json();
  const claims = data.attestationTokenClaims;
  el.innerHTML = `
    <div class="verify-row verify-verdict ${data.verified ? "pass" : "fail"}">${data.verified ? "✅ This ran inside real, untampered confidential hardware" : "❌ not verified"}</div>
    <div class="verify-row">What chip it ran on: <strong>a real AMD processor with memory encryption (AMD SEV)</strong> — not a regular shared server</div>
    <div class="verify-row">What proved it wasn't tampered with: <strong>secure boot passed</strong> (${claims.secboot}) — the machine checked its own startup code before running anything</div>
    <div class="verify-row">What proved it was running <em>our</em> code, byte-for-byte: Google compared the running container against our exact published image — <code>${claims.image_digest.slice(0, 22)}…</code></div>
    <div class="verify-row">Who was allowed to sign: only this one identity, and only because the above all checked out — <code>${claims.google_service_accounts[0]}</code></div>
    <div class="verify-row">The resulting signature, released only because every check above passed: <code>${data.signature.slice(0, 40)}…</code></div>
    <p class="hint" style="margin-top:14px">${escapeHtml(data.note)}</p>`;
}

async function loadLocationVerifications() {
  const body = document.getElementById("verifications-body");
  const res = await fetch("/api/location-verifications");
  const rows = await res.json();
  if (rows.length === 0) {
    body.innerHTML = `<tr><td colspan="5" class="no-pending">No one has verified their location yet — click "Verify my location" in User view.</td></tr>`;
    return;
  }
  body.innerHTML = rows
    .map(
      (r) => `<tr>
        <td>${new Date(r.timestamp).toLocaleTimeString()}</td>
        <td>${r.verified ? "✅ in the UK" : "❌ not in the UK"}</td>
        <td><code>${r.enclavePublicKey ? r.enclavePublicKey.slice(0, 10) + "…" : "—"}</code></td>
        <td><code>${r.signature ? r.signature.slice(0, 10) + "…" : "—"}</code></td>
        <td><a class="tx-link" href="${r.explorerUrl}" target="_blank" rel="noopener">${r.txSignature.slice(0, 8)}… ↗</a></td>
      </tr>`
    )
    .join("");
}

function addMessage(role, html) {
  consoleEl.querySelector(".console-empty")?.remove();
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.innerHTML = html;
  consoleEl.appendChild(div);
  consoleEl.scrollTop = consoleEl.scrollHeight;
}

document.getElementById("verify-btn").addEventListener("click", () => {
  if (!navigator.geolocation) {
    addMessage("agent", `<div class="bubble">⚠️ This browser doesn't support location sharing.</div>`);
    return;
  }
  addMessage("you", `<div class="bubble">📍 Share my location to verify I'm in the UK</div>`);
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const { latitude, longitude } = pos.coords;
      const res = await fetch("/api/verify-location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat: latitude, lng: longitude }),
      });
      const data = await res.json();
      if (!res.ok) {
        addMessage("agent", `<div class="bubble">⚠️ Request failed: ${escapeHtml(data.error || res.statusText)}</div>`);
        return;
      }
      renderVerifyResult(data.entry);
      refreshLedger();
    },
    () => addMessage("agent", `<div class="bubble">⚠️ Location permission denied — can't verify without it.</div>`)
  );
});

function renderVerifyResult(entry) {
  addMessage("agent", `<div class="translation">agent understood: verify_location(real GPS coordinates — not published)</div>`);
  addMessage("agent", `<div class="bubble bubble-confidential"><span class="bubble-kicker">🔐 Confidential compute check — signed by the enclave's own key</span>${entry.result.verified ? "✅ Location verified — you can buy a ticket for the next 10 minutes." : "❌ Not verified — this event is UK residents only."}<br>${statusLine(entry)}</div>`);
}

const buyBtn = document.getElementById("buy-btn");
const buyModal = document.getElementById("buy-modal");
const buyBtnOriginalHtml = buyBtn.innerHTML;

buyBtn.addEventListener("click", () => buyModal.classList.add("open"));
document.getElementById("modal-cancel").addEventListener("click", () => buyModal.classList.remove("open"));

document.getElementById("modal-confirm").addEventListener("click", async () => {
  buyModal.classList.remove("open");
  addMessage("you", `<div class="bubble">Buy a ticket — confirmed, 0.01 SOL</div>`);

  buyBtn.classList.add("is-processing");
  buyBtn.innerHTML = `<span class="btn-progress-track"><span class="btn-progress-fill"></span></span>Sending transaction…`;

  const res = await fetch("/api/buy-ticket", { method: "POST" });
  const data = await res.json();

  if (!res.ok) {
    buyBtn.classList.remove("is-processing");
    buyBtn.innerHTML = buyBtnOriginalHtml;
    addMessage("agent", `<div class="bubble">⚠️ Request failed: ${escapeHtml(data.error || "couldn't process that")}</div>`);
    return;
  }

  buyBtn.classList.remove("is-processing");
  buyBtn.classList.add("is-success");
  buyBtn.innerHTML = `<span class="btn-success-check">✅ Purchased!</span>`;
  renderEntry("purchase_ticket", {}, data.entry);
  refreshLedger();
  loadAgentWallet(true);

  setTimeout(() => {
    buyBtn.classList.remove("is-success");
    buyBtn.innerHTML = buyBtnOriginalHtml;
  }, 1800);
});

function statusLine(entry) {
  const badge = `<span class="status-badge status-${entry.decision}">${entry.decision}</span>`;
  if (!entry.explorerUrl) return badge; // informational tools aren't recorded on-chain
  return badge + `<a class="tx-link" href="${entry.explorerUrl}" target="_blank" rel="noopener">view on-chain ↗</a>`;
}

askForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const message = askInput.value.trim();
  if (!message) return;
  askInput.value = "";
  addMessage("you", `<div class="bubble">${escapeHtml(message)}</div>`);

  const res = await fetch("/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });
  const data = await res.json();

  if (!res.ok) {
    addMessage("agent", `<div class="bubble">⚠️ Request failed: ${escapeHtml(data.error || res.statusText)}</div>`);
    return;
  }
  if (!data.translated) {
    addMessage("agent", `<div class="bubble">I couldn't match that to anything I'm able to do.</div>`);
    return;
  }

  renderEntry(data.translated.tool, data.translated.args, data.entry);
  refreshLedger();
  loadAgentWallet(true);
});

function renderEntry(tool, args, entry) {
  if (tool !== "verify_location") {
    addMessage("agent", `<div class="translation">agent understood: ${tool}(${escapeHtml(JSON.stringify(args))})</div>`);
  }

  if (entry.decision === "PENDING_APPROVAL") {
    addMessage("agent", `<div class="bubble">This exceeds the auto-approval limit — sending to the policy owner for approval.<br>${statusLine(entry)}</div>`);
  } else if (entry.decision === "BLOCKED_PRECONDITION_FAILED") {
    addMessage("agent", `<div class="bubble">⛔ ${escapeHtml(entry.reason || "A required condition wasn't met.")}<br>${statusLine(entry)}</div>`);
  } else if (tool === "get_price") {
    addMessage("agent", `<div class="bubble">${entry.result.price} ${args.to} per ${args.from}<br>${statusLine(entry)}</div>`);
  } else if (tool === "swap") {
    addMessage("agent", `<div class="bubble">Swapped ${entry.result.swapped} ${entry.result.from} → ${entry.result.received} ${entry.result.to}<br>${statusLine(entry)}<br><a class="tx-link" href="${entry.result.swapExplorerUrl}" target="_blank" rel="noopener">view swap on-chain ↗</a></div>`);
  } else if (tool === "check_status") {
    const rows = entry.result.recent
      .map((r) => `${r.tool}(${JSON.stringify(r.args)}) — <span class="status-badge status-${r.decision}">${r.decision}</span>`)
      .join("<br>");
    addMessage("agent", `<div class="bubble">${rows || "No recent activity."}<br>${statusLine(entry)}</div>`);
  } else if (tool === "get_wallet_status") {
    const r = entry.result;
    addMessage("agent", `<div class="bubble">${r.balance.toFixed(5)} SOL · ${r.usdcBalance.toFixed(4)} devUSDC · ${r.tickets} 🎟️ ticket${r.tickets === 1 ? "" : "s"}<br><span class="hint">${r.pubkey}</span><br>${statusLine(entry)}</div>`);
  } else if (tool === "verify_location") {
    renderVerifyResult(entry);
  } else if (tool === "purchase_ticket") {
    addMessage("agent", `<div class="bubble bubble-payment"><span class="bubble-kicker">💰 Real payment — signed by the agent's wallet key</span>🎟️ Bought a ticket for ${entry.result.price} SOL.<br>${statusLine(entry)}</div>`);
  }
}

attackBtn.addEventListener("click", async () => {
  const res = await fetch("/api/attack", { method: "POST" });
  const { entry } = await res.json();
  addMessage("agent", `<div class="bubble">⚠️ system event: an unregistered tool call was attempted.<br>❌ blocked — not a permitted action<br>${statusLine(entry)}</div>`);
  refreshLedger();
  loadAgentWallet(true);
});

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// --- approver view ---
async function refreshApprover() {
  await Promise.all([refreshPending(), refreshLedger()]);
}

async function refreshPending() {
  const res = await fetch("/api/pending");
  const pending = await res.json();
  pendingCount.textContent = pending.length;
  pendingList.innerHTML = "";
  if (pending.length === 0) {
    pendingList.innerHTML = `<div class="no-pending">No actions awaiting approval.</div>`;
    return;
  }
  for (const p of pending) {
    const card = document.createElement("div");
    card.className = "pending-card";
    card.innerHTML = `
      <div>
        <div class="what">${p.tool}(${escapeHtml(JSON.stringify(p.args))})</div>
        <div class="meta">tier ${p.tier} · requested ${new Date(p.requestedAt).toLocaleTimeString()}</div>
      </div>
      <div class="pending-actions">
        <button class="approve-btn" data-id="${p.id}" data-approve="true">Approve</button>
        <button class="reject-btn" data-id="${p.id}" data-approve="false">Reject</button>
      </div>`;
    pendingList.appendChild(card);
  }
  pendingList.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await fetch("/api/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: btn.dataset.id, approved: btn.dataset.approve === "true" }),
      });
      refreshApprover();
      loadAgentWallet(true);
    });
  });
}

async function refreshLedger() {
  const res = await fetch("/api/log");
  const log = await res.json();
  ledgerBody.innerHTML = "";
  for (const e of log) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${new Date(e.timestamp).toLocaleTimeString()}</td>
      <td>${e.tool}</td>
      <td>${escapeHtml(JSON.stringify(e.args))}</td>
      <td>${e.tier ?? "—"}</td>
      <td><span class="status-badge status-${e.decision}">${e.decision}</span></td>
      <td>${e.txSignature ? `<a class="tx-link" href="${e.explorerUrl}" target="_blank" rel="noopener">${e.txSignature.slice(0, 8)}… ↗</a>` : `<span class="hint">not recorded — informational only</span>`}</td>`;
    ledgerBody.appendChild(tr);
  }
}

async function loadAgentWallet(fresh = false) {
  const res = await fetch(fresh ? "/api/agent?fresh=1" : "/api/agent");
  const { pubkey, balance, usdcBalance, tickets } = await res.json();
  const short = `${pubkey.slice(0, 4)}…${pubkey.slice(-4)}`;
  walletBadge.innerHTML = `${short} &middot; <span class="balance">${balance.toFixed(5)} SOL · ${usdcBalance.toFixed(4)} devUSDC · ${tickets} 🎟️</span>`;
}

loadAgentWallet(true);
refreshLedger();
setInterval(loadAgentWallet, 20000); // slower to avoid devnet's public RPC rate limit (429s)
