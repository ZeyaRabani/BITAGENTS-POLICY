// Sends one real devnet transaction containing a signed "receipt" of a mock agent action.
// This is the actual proof mechanism: a tiny public, permanent record anyone can check.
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

const WALLET_PATH = new URL("../devnet-wallet.json", import.meta.url);
const secretKey = Uint8Array.from(JSON.parse(readFileSync(WALLET_PATH, "utf8")));
const keypair = await Keypair.fromSecretKey(secretKey);

// A mock decision — in the real build this comes from the policy harness.
const action = {
  tool: "get_price",
  args: { from: "SOL", to: "USDC" },
  tier: 0,
  decision: "AUTO_LOGGED",
  timestamp: new Date().toISOString(),
};

const actionHash = createHash("sha256").update(JSON.stringify(action)).digest();
const signature = nacl.sign.detached(actionHash, keypair.secretKey);

const record = {
  ...action,
  hash: actionHash.toString("hex"),
  sig: Buffer.from(signature).toString("hex"),
};

const memoText = JSON.stringify(record);
console.log("Record to publish (", memoText.length, "bytes ):\n", memoText);

const connection = new Connection("https://api.devnet.solana.com", "confirmed");

const instruction = new TransactionInstruction({
  keys: [],
  programId: MEMO_PROGRAM_ID,
  data: Buffer.from(memoText, "utf8"),
});

const transaction = new Transaction().add(instruction);
transaction.feePayer = keypair.publicKey;
const { blockhash } = await connection.getLatestBlockhash();
transaction.recentBlockhash = blockhash;

const txSignature = await sendAndConfirmTransaction(connection, transaction, [keypair]);

console.log("\nPublished to Solana devnet.");
console.log("Transaction signature:", txSignature);
console.log("Explorer link:", `https://explorer.solana.com/tx/${txSignature}?cluster=devnet`);
