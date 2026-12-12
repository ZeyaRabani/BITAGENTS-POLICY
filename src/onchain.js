// Executes a real on-chain devnet swap: SOL really moves (agent -> treasury or
// back), and devUSDC (our own devnet test token, standing in for USDC since
// real USDC doesn't exist on devnet) is really minted or transferred. Jupiter
// is still used for live market pricing, but nothing here is simulated.
import { Keypair, PublicKey, Transaction, SystemProgram, sendAndConfirmTransaction } from "@solana/web3.js";
import { readFileSync } from "fs";
import { getKeypair, connection } from "./ledger.js";
import { createMintToInstruction, createTransferCheckedInstruction } from "./splToken.js";

const TREASURY_PATH = new URL("../treasury-wallet.json", import.meta.url);
const TOKEN_CONFIG_PATH = new URL("../token-config.json", import.meta.url);
const tokenConfig = JSON.parse(readFileSync(TOKEN_CONFIG_PATH, "utf8"));

let treasuryPromise;
function getTreasury() {
  if (!treasuryPromise) {
    const secretKey = Uint8Array.from(JSON.parse(readFileSync(TREASURY_PATH, "utf8")));
    treasuryPromise = Keypair.fromSecretKey(secretKey);
  }
  return treasuryPromise;
}

export async function executeSwap({ amount, from, to, receivedAmount }) {
  const agent = await getKeypair();
  const treasury = await getTreasury();
  const mint = new PublicKey(tokenConfig.mint);
  const agentAta = new PublicKey(tokenConfig.agentAta);
  const treasuryAta = new PublicKey(tokenConfig.treasuryAta);

  const instructions = [];
  if (from === "SOL" && to === "USDC") {
    instructions.push(
      SystemProgram.transfer({ fromPubkey: agent.publicKey, toPubkey: treasury.publicKey, lamports: Math.round(amount * 1_000_000_000) }),
      createMintToInstruction(mint, agentAta, treasury.publicKey, BigInt(Math.round(receivedAmount * 10 ** tokenConfig.decimals)))
    );
  } else if (from === "USDC" && to === "SOL") {
    instructions.push(
      createTransferCheckedInstruction(agentAta, mint, treasuryAta, agent.publicKey, BigInt(Math.round(amount * 10 ** tokenConfig.decimals)), tokenConfig.decimals),
      SystemProgram.transfer({ fromPubkey: treasury.publicKey, toPubkey: agent.publicKey, lamports: Math.round(receivedAmount * 1_000_000_000) })
    );
  } else {
    throw new Error(`Unsupported swap pair: ${from} -> ${to}`);
  }

  const transaction = new Transaction().add(...instructions);
  transaction.feePayer = agent.publicKey;
  const { blockhash } = await connection.getLatestBlockhash();
  transaction.recentBlockhash = blockhash;

  const txSignature = await sendAndConfirmTransaction(connection, transaction, [agent, treasury]);
  return { txSignature, explorerUrl: `https://explorer.solana.com/tx/${txSignature}?cluster=devnet` };
}

export async function getAgentTokenBalance() {
  const agentAta = new PublicKey(tokenConfig.agentAta);
  const { value } = await connection.getTokenAccountBalance(agentAta);
  return Number(value.uiAmount ?? 0);
}

// Buyer pays `price` devUSDC to the treasury, and the treasury mints 1 real
// Ticket token (0 decimals — each unit is one ticket) back to the buyer.
export async function purchaseTicket({ price }) {
  const agent = await getKeypair();
  const treasury = await getTreasury();
  const mint = new PublicKey(tokenConfig.mint);
  const agentAta = new PublicKey(tokenConfig.agentAta);
  const treasuryAta = new PublicKey(tokenConfig.treasuryAta);
  const ticketMint = new PublicKey(tokenConfig.ticketMint);
  const agentTicketAta = new PublicKey(tokenConfig.agentTicketAta);

  const transaction = new Transaction().add(
    createTransferCheckedInstruction(agentAta, mint, treasuryAta, agent.publicKey, BigInt(Math.round(price * 10 ** tokenConfig.decimals)), tokenConfig.decimals),
    createMintToInstruction(ticketMint, agentTicketAta, treasury.publicKey, 1n)
  );
  transaction.feePayer = agent.publicKey;
  const { blockhash } = await connection.getLatestBlockhash();
  transaction.recentBlockhash = blockhash;

  const txSignature = await sendAndConfirmTransaction(connection, transaction, [agent, treasury]);
  return { txSignature, explorerUrl: `https://explorer.solana.com/tx/${txSignature}?cluster=devnet` };
}

export async function getAgentTicketBalance() {
  if (!tokenConfig.agentTicketAta) return 0;
  const agentTicketAta = new PublicKey(tokenConfig.agentTicketAta);
  const { value } = await connection.getTokenAccountBalance(agentTicketAta);
  return Number(value.uiAmount ?? 0);
}
