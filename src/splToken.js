// Minimal SPL Token instruction encoders. We hand-roll these instead of
// pulling in @solana/spl-token because that package still depends on
// @solana/web3.js v1, and the v1 copy it drags in (via buffer-layout-utils)
// crashes at import time in this environment (its rpc-websockets dependency
// does a CJS require() of an ESM-only uuid). The wire format below is the
// stable, unchanged SPL Token program instruction layout.
import { PublicKey, TransactionInstruction, SystemProgram } from "@solana/web3.js";

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const MINT_SIZE = 82;

export async function getAssociatedTokenAddress(owner, mint) {
  const [address] = await PublicKey.findProgramAddress(
    [Buffer.from(owner.toBytes()), Buffer.from(TOKEN_PROGRAM_ID.toBytes()), Buffer.from(mint.toBytes())],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  return address;
}

export function createAssociatedTokenAccountIdempotentInstruction(payer, ata, owner, mint) {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]), // CreateIdempotent
  });
}

export function createInitializeMint2Instruction(mint, decimals, mintAuthority) {
  const data = Buffer.alloc(1 + 1 + 32 + 1);
  data.writeUInt8(20, 0); // InitializeMint2
  data.writeUInt8(decimals, 1);
  Buffer.from(mintAuthority.toBytes()).copy(data, 2);
  data.writeUInt8(0, 34); // no freeze authority
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [{ pubkey: mint, isSigner: false, isWritable: true }],
    data,
  });
}

export function createMintToInstruction(mint, destination, authority, amount) {
  const data = Buffer.alloc(1 + 8);
  data.writeUInt8(7, 0); // MintTo
  data.writeBigUInt64LE(BigInt(amount), 1);
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data,
  });
}

export function createTransferCheckedInstruction(source, mint, destination, owner, amount, decimals) {
  const data = Buffer.alloc(1 + 8 + 1);
  data.writeUInt8(12, 0); // TransferChecked
  data.writeBigUInt64LE(BigInt(amount), 1);
  data.writeUInt8(decimals, 9);
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}
