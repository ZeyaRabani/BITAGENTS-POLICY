// One-time setup: creates a real devnet SPL token ("devUSDC" — a test stand-in
// for USDC, since real USDC doesn't exist on devnet), a treasury wallet that
// holds mint authority, and both parties' associated token accounts. Run once:
//   node scripts/setup-token.js
import { Keypair, Transaction, SystemProgram, sendAndConfirmTransaction } from "@solana/web3.js";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { getKeypair, connection } from "../src/ledger.js";
import {
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddress,
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMint2Instruction,
} from "../src/splToken.js";

const TREASURY_PATH = new URL("../treasury-wallet.json", import.meta.url);
const TOKEN_CONFIG_PATH = new URL("../token-config.json", import.meta.url);
const DECIMALS = 6;
const TREASURY_FUNDING_SOL = 1;

async function getOrCreateTreasury() {
  if (existsSync(TREASURY_PATH)) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(TREASURY_PATH, "utf8"))));
  }
  const treasury = await Keypair.generate();
  writeFileSync(TREASURY_PATH, JSON.stringify(Array.from(treasury.secretKey)));
  return treasury;
}

const agent = await getKeypair();
const treasury = await getOrCreateTreasury();
console.log("Agent:", agent.publicKey.toBase58());
console.log("Treasury:", treasury.publicKey.toBase58());

const treasuryBalance = await connection.getBalance(treasury.publicKey);
const instructions = [];
if (treasuryBalance < TREASURY_FUNDING_SOL * 1_000_000_000) {
  instructions.push(
    SystemProgram.transfer({
      fromPubkey: agent.publicKey,
      toPubkey: treasury.publicKey,
      lamports: TREASURY_FUNDING_SOL * 1_000_000_000,
    })
  );
  console.log(`Funding treasury with ${TREASURY_FUNDING_SOL} SOL from the agent wallet...`);
}

const mint = await Keypair.generate();
const rentExemption = await connection.getMinimumBalanceForRentExemption(MINT_SIZE);
instructions.push(
  SystemProgram.createAccount({
    fromPubkey: agent.publicKey,
    newAccountPubkey: mint.publicKey,
    lamports: rentExemption,
    space: MINT_SIZE,
    programId: TOKEN_PROGRAM_ID,
  }),
  createInitializeMint2Instruction(mint.publicKey, DECIMALS, treasury.publicKey)
);

const agentAta = await getAssociatedTokenAddress(agent.publicKey, mint.publicKey);
const treasuryAta = await getAssociatedTokenAddress(treasury.publicKey, mint.publicKey);
instructions.push(
  createAssociatedTokenAccountIdempotentInstruction(agent.publicKey, agentAta, agent.publicKey, mint.publicKey),
  createAssociatedTokenAccountIdempotentInstruction(agent.publicKey, treasuryAta, treasury.publicKey, mint.publicKey)
);

const transaction = new Transaction().add(...instructions);
transaction.feePayer = agent.publicKey;
const { blockhash } = await connection.getLatestBlockhash();
transaction.recentBlockhash = blockhash;

const signature = await sendAndConfirmTransaction(connection, transaction, [agent, treasury, mint]);
console.log("Setup transaction:", `https://explorer.solana.com/tx/${signature}?cluster=devnet`);

writeFileSync(
  TOKEN_CONFIG_PATH,
  JSON.stringify({ mint: mint.publicKey.toBase58(), decimals: DECIMALS, agentAta: agentAta.toBase58(), treasuryAta: treasuryAta.toBase58() }, null, 2)
);
console.log("Wrote token-config.json — devUSDC mint:", mint.publicKey.toBase58());
