// Requests free devnet SOL (test tokens, no real value) for the agent's wallet.
import { Connection, Keypair } from "@solana/web3.js";
import { readFileSync } from "fs";

const WALLET_PATH = new URL("../devnet-wallet.json", import.meta.url);
const secretKey = Uint8Array.from(JSON.parse(readFileSync(WALLET_PATH, "utf8")));
const keypair = await Keypair.fromSecretKey(secretKey);

const connection = new Connection("https://api.devnet.solana.com", "confirmed");

console.log("Requesting 1 devnet SOL for", keypair.publicKey.toBase58());
const signature = await connection.requestAirdrop(keypair.publicKey, 1_000_000_000); // lamports
await connection.confirmTransaction(signature, "confirmed");

const balance = await connection.getBalance(keypair.publicKey);
console.log("Airdrop confirmed. Balance:", balance / 1_000_000_000, "SOL");
console.log("Tx:", `https://explorer.solana.com/tx/${signature}?cluster=devnet`);
