// A signed Memo commits to both session keys. The two larger signatures
// travel in a separate file so the wire transaction fits Solana's packet.
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js'
import { ed25519 } from '@noble/curves/ed25519.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import { equalBytes } from '@noble/curves/utils.js'
import {
  address,
  getAddressEncoder,
  getBase58Decoder,
  getBase64Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  type Instruction,
} from '@solana/kit'

export const PROOF_VERSION = 'latticewake/mainnet/1'
const memo = address('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
type Action = 'swap' | 'launch'
const roles = ['sender', 'feePayer'] as const
type Role = (typeof roles)[number]
type Signature = { key: string; signature: string }
export type Approvals = Record<Role, Signature> & { action: Action }
export type Receipt = Approvals & { wire: string; version: typeof PROOF_VERSION }
const encode = (b: Uint8Array) => getBase64Decoder().decode(b)
const decode = (v: string) => Uint8Array.from(getBase64Encoder().encode(v))
const context = (action: Action, role: Role) => utf8ToBytes([PROOF_VERSION, action, role].join('/'))
const commitment = (action: Action, sender: Uint8Array, feePayer: Uint8Array) =>
  utf8ToBytes('LW1/' + action + '/' + encode(sha256(concatBytes(sender, feePayer))))

export function withApprovals<T>(action: Action, build: (memo: Instruction) => T & { wire: Uint8Array }) {
  const keys = { sender: ml_dsa44.keygen(), feePayer: ml_dsa44.keygen() }
  try {
    const tx = build({
      programAddress: memo,
      data: commitment(action, keys.sender.publicKey, keys.feePayer.publicKey),
    })
    const message = tx.wire.subarray(1 + 64 * tx.wire[0])
    function sign(role: Role) {
      const pair = keys[role]
      return {
        key: encode(pair.publicKey),
        signature: encode(ml_dsa44.sign(message, pair.secretKey, { context: context(action, role) })),
      }
    }
    const approvals = { action, sender: sign('sender'), feePayer: sign('feePayer') }
    checkApprovals(tx.wire, approvals)
    return { ...tx, approvals }
  } finally {
    for (const role of roles) keys[role].secretKey.fill(0)
  }
}

export function checkApprovals(wire: Uint8Array, proof: Approvals) {
  const { action, sender, feePayer } = proof
  if (!['launch', 'swap'].includes(action) || wire.length > 1232 || wire[0] !== (action === 'swap' ? 1 : 2)) {
    throw new Error('Unexpected transaction format.')
  }
  const message = wire.subarray(1 + wire[0] * 64)
  const compiled = getCompiledTransactionMessageDecoder().decode(message)
  if (compiled.version !== 'legacy') throw new Error('Expected a legacy message.')
  const accounts = compiled.staticAccounts
  const program =
    action === 'launch'
      ? '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'
      : 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'
  if (!compiled.instructions.some((ix) => accounts[ix.programAddressIndex] === program))
    throw new Error('Action program missing.')
  const last = compiled.instructions.at(-1)
  const keys = [decode(sender.key), decode(feePayer.key)] as const
  if (
    compiled.header.numSignerAccounts !== wire[0] ||
    equalBytes(...keys) ||
    !last?.data ||
    accounts[last.programAddressIndex] !== memo ||
    !equalBytes(Uint8Array.from(last.data), commitment(action, ...keys))
  )
    throw new Error('The key commitment changed.')
  for (const [index, role] of roles.entries()) {
    if (
      !ml_dsa44.verify(decode(proof[role].signature), message, keys[index], { context: context(action, role) })
    ) {
      throw new Error('ML-DSA-44 verification failed for ' + role + '.')
    }
  }
  return { message, accounts }
}

export function verifyReceipt(receipt: Receipt) {
  if (receipt.version !== PROOF_VERSION) throw new Error('Unknown proof version.')
  const wire = decode(receipt.wire)
  const { message, accounts } = checkApprovals(wire, receipt)
  for (let i = 0; i < wire[0]; i++) {
    const key = Uint8Array.from(getAddressEncoder().encode(accounts[i]))
    if (!ed25519.verify(wire.subarray(1 + 64 * i, 65 + 64 * i), message, key, { zip215: false })) {
      throw new Error('Invalid Solana signature.')
    }
  }
  return { signature: getBase58Decoder().decode(wire.subarray(1, 65)), owner: accounts[0], action: receipt.action }
}

export function signedReceipt(wire: Uint8Array, approvals: Approvals) {
  const receipt: Receipt = { ...approvals, wire: encode(wire), version: PROOF_VERSION }
  verifyReceipt(receipt)
  return receipt
}
