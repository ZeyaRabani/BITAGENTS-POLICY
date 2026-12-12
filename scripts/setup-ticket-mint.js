// One-time setup: adds a second real devnet SPL token ("Ticket", 0 decimals —
// each unit is one ticket) to the existing token-config.json, reusing the same
// treasury wallet as mint authority. Run once: node scripts/setup-ticket-mint.js
import { Keypair, Transaction, SystemProgram, sendAndConfirmTransaction } from "@solana/web3.js";
import { readFileSync, writeFileSync } from "fs";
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

const agent = await getKeypair();
const treasury = await Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(TREASURY_PATH, "utf8"))));
const tokenConfig = JSON.parse(readFileSync(TOKEN_CONFIG_PATH, "utf8"));

const ticketMint = await Keypair.generate();
const rentExemption = await connection.getMinimumBalanceForRentExemption(MINT_SIZE);

const agentTicketAta = await getAssociatedTokenAddress(agent.publicKey, ticketMint.publicKey);
const treasuryTicketAta = await getAssociatedTokenAddress(treasury.publicKey, ticketMint.publicKey);

const transaction = new Transaction().add(
  SystemProgram.createAccount({
    fromPubkey: agent.publicKey,
    newAccountPubkey: ticketMint.publicKey,
    lamports: rentExemption,
    space: MINT_SIZE,
    programId: TOKEN_PROGRAM_ID,
  }),
  createInitializeMint2Instruction(ticketMint.publicKey, 0, treasury.publicKey),
  createAssociatedTokenAccountIdempotentInstruction(agent.publicKey, agentTicketAta, agent.publicKey, ticketMint.publicKey),
  createAssociatedTokenAccountIdempotentInstruction(agent.publicKey, treasuryTicketAta, treasury.publicKey, ticketMint.publicKey)
);
transaction.feePayer = agent.publicKey;
const { blockhash } = await connection.getLatestBlockhash();
transaction.recentBlockhash = blockhash;

const signature = await sendAndConfirmTransaction(connection, transaction, [agent, treasury, ticketMint]);
console.log("Ticket mint setup transaction:", `https://explorer.solana.com/tx/${signature}?cluster=devnet`);

writeFileSync(
  TOKEN_CONFIG_PATH,
  JSON.stringify(
    { ...tokenConfig, ticketMint: ticketMint.publicKey.toBase58(), agentTicketAta: agentTicketAta.toBase58(), treasuryTicketAta: treasuryTicketAta.toBase58() },
    null,
    2
  )
);
console.log("Ticket mint:", ticketMint.publicKey.toBase58());
