// The proof layer: hashes a decision, signs it with the agent's key, and publishes
// it as a Solana devnet memo transaction — the permanent, public "receipt."
import {
  Connection,
  Keypair,
  Transaction,
  TransactionInstruction,
  PublicKey,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { readFileSync } from "fs";
import { createHash } from "crypto";
import nacl from "tweetnacl";

const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const COMPUTE_BUDGET_PROGRAM_ID = new PublicKey("ComputeBudget111111111111111111111111111111");

// The Memo program's compute cost scales with memo length; richer records
// (e.g. a swap's own tx signature) can exceed the default 200k CU budget.
export function computeUnitLimitInstruction(units) {
  const data = Buffer.alloc(5);
  data.writeUInt8(2, 0); // SetComputeUnitLimit
  data.writeUInt32LE(units, 1);
  return new TransactionInstruction({ programId: COMPUTE_BUDGET_PROGRAM_ID, keys: [], data });
}

// Signs `record` and returns a Memo instruction carrying it — doesn't submit
// anything. Lets a tool that already builds its own transaction (e.g. a real
// SOL transfer) fold the harness's signed decision into THAT SAME transaction,
// instead of publishing a second, separate "decision record" transaction.
export function buildSignedMemoInstruction(record, keypair) {
  const actionHash = createHash("sha256").update(JSON.stringify(record)).digest();
  const sig = nacl.sign.detached(actionHash, keypair.secretKey);
  const payload = { ...record, hash: actionHash.toString("hex"), sig: Buffer.from(sig).toString("hex") };
  const instruction = new TransactionInstruction({
    keys: [],
    programId: MEMO_PROGRAM_ID,
    data: Buffer.from(JSON.stringify(payload), "utf8"),
  });
  return { instruction, payload };
}
const WALLET_PATH = new URL("../devnet-wallet.json", import.meta.url);
export const connection = new Connection("https://api.devnet.solana.com", "confirmed");

// Devnet's public RPC rate-limits hard under repeated testing. Retry 429s
// with backoff instead of failing the whole user action outright.
export async function withRetry(fn, retries = 4) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const isRateLimit = /429|Too Many Requests/i.test(err.message || "");
      if (!isRateLimit || attempt >= retries) throw err;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
}

let keypairPromise;
export function getKeypair() {
  if (!keypairPromise) {
    const secretKey = Uint8Array.from(JSON.parse(readFileSync(WALLET_PATH, "utf8")));
    keypairPromise = Keypair.fromSecretKey(secretKey);
  }
  return keypairPromise;
}

export async function getAgentPublicKey() {
  const keypair = await getKeypair();
  return keypair.publicKey.toBase58();
}

export async function getAgentBalance() {
  const keypair = await getKeypair();
  const lamports = await withRetry(() => connection.getBalance(keypair.publicKey));
  return Number(lamports) / 1_000_000_000;
}

// Signs `record` (with the harness's own key) and publishes it to Solana devnet.
// Returns the real transaction signature and a link anyone can open to check it.
export async function recordDecision(record) {
  const keypair = await getKeypair();
  const { instruction, payload } = buildSignedMemoInstruction(record, keypair);

  const transaction = new Transaction().add(computeUnitLimitInstruction(400_000), instruction);
  transaction.feePayer = keypair.publicKey;
  const { blockhash } = await withRetry(() => connection.getLatestBlockhash());
  transaction.recentBlockhash = blockhash;

  const txSignature = await withRetry(() => sendAndConfirmTransaction(connection, transaction, [keypair]));

  return {
    txSignature,
    explorerUrl: `https://explorer.solana.com/tx/${txSignature}?cluster=devnet`,
    payload,
  };
}
