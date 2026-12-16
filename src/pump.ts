// Pump create_v2 for SOL pairs. Account order, flags and Borsh payload are
// checked against an independent @pump-fun/pump-sdk 4.3.1 vector in tests.
import {
  address, blockhash, compileTransaction, createTransactionMessage, getAddressEncoder,
  getBase58Decoder, getBase64Decoder, getProgramDerivedAddress, getTransactionEncoder,
  appendTransactionMessageInstruction, pipe, setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash, signatureBytes, type Address, type Instruction,
} from '@solana/kit'
import { ed25519 } from '@noble/curves/ed25519.js'
import { equalBytes } from '@noble/curves/utils.js'
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js'

import { withApprovals, signedReceipt } from './approvals.ts'
import { ipfsUrl, labels } from './metadata.ts'

export const PUMP = address('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P')
export const TOKEN = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')
const MAYHEM = address('MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e')
const ATA = address('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')
const SYSTEM = address('11111111111111111111111111111111')
export const MAINNET = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
const raw = (key: Address) => Uint8Array.from(getAddressEncoder().encode(key))
const base58 = (data: Uint8Array) => getBase58Decoder().decode(data)
const base64 = (data: Uint8Array) => getBase64Decoder().decode(data)
const pda = async (programAddress: Address, ...seeds: (string | Uint8Array)[]) =>
  (await getProgramDerivedAddress({ programAddress, seeds }))[0]

export type Coin = { name: string; symbol: string; uri: string }
export type Rpc = <T>(method: string, params: unknown[]) => Promise<T>
type Lifetime = { blockhash: string; lastValidBlockHeight: number }

function stringBytes(value: string) {
  const bytes = utf8ToBytes(value)
  const size = new Uint8Array(4)
  new DataView(size.buffer).setUint32(0, bytes.length, true)
  return concatBytes(size, bytes)
}

export async function createInstruction(coin: Coin, creator: Address, mint: Address): Promise<Instruction> {
  labels(coin.name, coin.symbol)
  if (coin.uri !== ipfsUrl(coin.uri)) throw new Error('Use a canonical IPFS URI.')
  if (creator === mint) throw new Error('The mint must be a new key.')
  const mintBytes = raw(mint)
  const [authority, curve, global, params, vault, state, event] = await Promise.all([
    pda(PUMP, 'mint-authority'), pda(PUMP, 'bonding-curve', mintBytes), pda(PUMP, 'global'),
    pda(MAYHEM, 'global-params'), pda(MAYHEM, 'sol-vault'), pda(MAYHEM, 'mayhem-state', mintBytes),
    pda(PUMP, '__event_authority'),
  ])
  const tokenAccount = (owner: Address) => pda(ATA, raw(owner), raw(TOKEN), mintBytes)
  const [curveTokens, vaultTokens] = await Promise.all([tokenAccount(curve), tokenAccount(vault)])
  const read = (address: Address) => ({ address, role: 0 as const })
  const write = (address: Address) => ({ address, role: 1 as const })
  const sign = (address: Address) => ({ address, role: 3 as const })
  return {
    programAddress: PUMP,
    accounts: [
      sign(mint), read(authority), write(curve), write(curveTokens), read(global), sign(creator),
      read(SYSTEM), read(TOKEN), read(ATA), write(MAYHEM), read(params), write(vault),
      write(state), write(vaultTokens), read(event), read(PUMP),
    ],
    data: concatBytes(
      Uint8Array.of(214, 144, 76, 236, 95, 139, 49, 180),
      stringBytes(coin.name), stringBytes(coin.symbol), stringBytes(coin.uri), raw(creator),
      new Uint8Array(11), // no mayhem or cashback, default creator fee, no holder rewards
    ),
  }
}

export async function prepare(coin: Coin, creator: Address, lifetime: Lifetime) {
  const mintKey = ed25519.keygen()
  try {
    const mint = address(base58(mintKey.publicKey))
    const instruction = await createInstruction(coin, creator, mint)
    return withApprovals('launch', memo => {
      const transaction = pipe(
        createTransactionMessage({ version: 'legacy' }),
        tx => setTransactionMessageFeePayer(creator, tx),
        tx => setTransactionMessageLifetimeUsingBlockhash({
          blockhash: blockhash(lifetime.blockhash), lastValidBlockHeight: BigInt(lifetime.lastValidBlockHeight),
        }, tx),
        tx => appendTransactionMessageInstruction(instruction, tx),
        tx => appendTransactionMessageInstruction(memo, tx),
        tx => compileTransaction(tx),
      )
      const message = Uint8Array.from(transaction.messageBytes)
      const approval = signatureBytes(ed25519.sign(message, mintKey.secretKey))
      const signatures = { ...transaction.signatures, [mint]: approval }
      const wire = Uint8Array.from(getTransactionEncoder().encode({ ...transaction, signatures }))
      // A single shortvec length byte, creator signature, mint signature, legacy message.
      if (wire.length > 1232 || wire[0] !== 2 || !equalBytes(wire.subarray(65,129), approval)) {
        throw new Error('Unexpected transaction layout.')
      }
      return { wire, creator, mint, coin: { ...coin }, expires: lifetime.lastValidBlockHeight }
    })
  } finally {
    mintKey.secretKey.fill(0)
  }
}

export type Prepared = Awaited<ReturnType<typeof prepare>>

// Wallet Standard permits message changes. Refuse anything beyond the exact
// single-instruction transaction reviewed by the creator, including added tips.
export function verifyWalletResult(review: Prepared, signed: Uint8Array) {
  if (signed.length !== review.wire.length || signed[0] !== 2 ||
      !equalBytes(signed.subarray(65), review.wire.subarray(65))) {
    throw new Error('The wallet changed the reviewed transaction. Nothing was sent.')
  }
  const signature = signed.slice(1,65)
  const message = signed.subarray(129)
  if (!ed25519.verify(signature, message, raw(review.creator), { zip215: false }) ||
      !ed25519.verify(signed.subarray(65,129), message, raw(review.mint), { zip215: false })) {
    throw new Error('Invalid wallet or mint signature. Nothing was sent.')
  }
  return { signature: base58(signature), encoded: base64(signed), proof: signedReceipt(signed, review.approvals) }
}

export const rpc: Rpc = async (method, params) => {
  const response = await fetch('https://solana-rpc.publicnode.com', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(18000), credentials: 'omit', redirect: 'error',
  })
  if (!response.ok) throw new Error('Solana RPC unavailable (' + response.status + ').')
  const json = await response.json()
  if (json.error || json.result == null) throw new Error('Solana RPC failed during ' + method + '.')
  return json.result
}

type Simulation = {
  value: {
    err: unknown
    accounts?: { lamports: number; owner: string }[]
    preBalances?: number[]
    postBalances?: number[]
    logs?: string[]
  }
}
const confirmed = { commitment: 'confirmed' }
export async function simulate(coin: Coin, creator: Address, call: Rpc = rpc) {
  if (await call<string>('getGenesisHash', []) !== MAINNET) throw new Error('Expected Solana mainnet.')
  const [latest, balance] = await Promise.all([
    call<{value: Lifetime}>('getLatestBlockhash', [confirmed]),
    call<{value: number}>('getBalance', [creator, confirmed]),
  ])
  if (!balance.value) throw new Error('This account has no SOL for mainnet fees and account rent.')
  const built = await prepare(coin, creator, latest.value)
  const sim = await call<Simulation>('simulateTransaction', [base64(built.wire), {
    ...confirmed, encoding: 'base64', sigVerify: false,
    accounts: { addresses: [creator, built.mint], encoding: 'base64' },
  }])
  const { err, accounts, preBalances, postBalances, logs } = sim.value
  if (err) {
    if (/insufficient|InsufficientFunds/i.test(JSON.stringify([logs, err]))) throw new Error('Insufficient SOL for network fees and account rent.')
    throw new Error('Pump.fun simulation failed. Nothing was signed by your wallet.')
  }
  if (accounts?.[1]?.owner !== TOKEN || !accounts[0]) throw new Error('Simulation did not create a Token-2022 mint.')
  const cost = (preBalances?.[0] ?? balance.value) - (postBalances?.[0] ?? accounts[0].lamports)
  if (!Number.isSafeInteger(cost) || cost <= 0 || cost > balance.value) throw new Error('Could not estimate the SOL cost. Review again.')
  return { ...built, cost }
}

export async function checkFresh(tx: Pick<Prepared, 'expires'>, call: Rpc = rpc) {
  const height = await call<number>('getBlockHeight', [confirmed])
  if (!Number.isSafeInteger(height) || height >= tx.expires - 5) {
    throw new Error('Review expired. Simulate again for a fresh transaction.')
  }
}

export async function send(encoded: string, expected: string, call: Rpc = rpc) {
  const signature = await call<string>('sendTransaction', [encoded, {
    encoding: 'base64', skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 3,
  }])
  if (signature !== expected) throw new Error('Unexpected RPC response. Check the original signature.')
}
export async function checkStatus(signature: string, call: Rpc = rpc) {
  const result = await call<{ value: ({ err: unknown; confirmationStatus: string } | null)[] }>(
    'getSignatureStatuses', [[signature], { searchTransactionHistory: true }])
  const status = result.value[0]
  if (status?.err) return 'failed'
  return status && ['confirmed','finalized'].includes(status.confirmationStatus) ? 'confirmed' : 'pending'
}
