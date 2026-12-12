// Generates the agent's devnet wallet (test-only, worthless keys) and saves it locally.
import { Keypair } from "@solana/web3.js";
import { writeFileSync, existsSync } from "fs";

const WALLET_PATH = new URL("../devnet-wallet.json", import.meta.url);

if (existsSync(WALLET_PATH)) {
  console.log("Wallet already exists at devnet-wallet.json — not overwriting.");
  process.exit(0);
}

const keypair = await Keypair.generate();
writeFileSync(WALLET_PATH, JSON.stringify(Array.from(keypair.secretKey)));

console.log("Agent devnet wallet created.");
console.log("Public key:", keypair.publicKey.toBase58());
