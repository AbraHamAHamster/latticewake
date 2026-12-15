import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js'
import { ed25519 } from '@noble/curves/ed25519.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes, concatBytes, utf8ToBytes, randomBytes } from '@noble/hashes/utils.js'
import {
  address, appendTransactionMessageInstructions, blockhash, compileTransaction,
  createNoopSigner, createTransactionMessage, getBase58Decoder, getBase58Encoder,
  lamports, pipe, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash,
  signatureBytes, type Transaction,
} from '@solana/kit'
import { getTransferSolInstruction } from '@solana-program/system'

// Pinned to the default LiteSVM 1.6.4 genesis. No RPC or user-supplied instruction.
export const GENESIS = blockhash('CmpNeggWJ4JaWJeJ8YKN1Zypmk7uvQq3PECGUCAEMbky')
export const DOMAIN = 'latticewake/litesvm/v1'
export const roles = ['sender', 'feePayer'] as const
export type Role = typeof roles[number]
export type Identity = { address: string; publicKey: string }
export type Signer = { identity: Identity; edSecret: Uint8Array; pqSecret: Uint8Array }
type Transfer = {
  version: typeof DOMAIN; nonce: string; lamports: number; recipient: string
}
export type Draft = Transfer & Record<Role, Identity>
export type Approval = { signature: string; ed25519: string }
export type Proof = Transfer & Record<Role, Identity & Approval>
export const MAX_FILE = 24_576

export const fingerprint = (identity: Identity) => bytesToHex(sha256(hexToBytes(identity.publicKey)))
const context = (role: Role) => utf8ToBytes(DOMAIN + '/' + role)
const toAddress = (publicKey: Uint8Array) => getBase58Decoder().decode(publicKey)

export function createSigner(): Signer {
  const ed = ed25519.keygen()
  const pq = ml_dsa44.keygen()
  return {
    identity: { address: toAddress(ed.publicKey), publicKey: bytesToHex(pq.publicKey) },
    edSecret: ed.secretKey, pqSecret: pq.secretKey,
  }
}

export function createDraft(sender: Identity, feePayer: Identity, amount: number,
                            recipient = toAddress(ed25519.keygen().publicKey)): Draft {
  return {
    version: DOMAIN, nonce: bytesToHex(randomBytes(16)), lamports: amount,
    recipient, sender: { ...sender }, feePayer: { ...feePayer },
  }
}

function record(value: unknown, keys: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every(k => Object.hasOwn(value, k))) {
    throw new Error('Missing or unexpected proof fields')
  }
}
function checkHex(value: string, size: number) {
  if (typeof value !== 'string' || value.length !== size * 2 || /[^0-9a-f]/.test(value)) {
    throw new Error('Expected ' + size + ' bytes in lowercase hex')
  }
}
function checkAddress(value: string) {
  if (typeof value !== 'string' || value.length > 44) throw new Error('Invalid address')
  const point = getBase58Encoder().encode(address(value))
  if (!ed25519.utils.isValidPublicKey(Uint8Array.from(point), false)) throw new Error('Invalid Ed25519 key')
}

function compile(draft: Draft) {
  if (draft.version !== DOMAIN) throw new Error('Wrong sandbox version')
  checkHex(draft.nonce, 16)
  if (!Number.isSafeInteger(draft.lamports) || draft.lamports < 1 || draft.lamports > 1_000_000_000) {
    throw new Error('Transfer must be between 1 lamport and 1 SOL')
  }
  const { sender, feePayer, recipient } = draft
  for (const id of [sender, feePayer]) {
    checkAddress(id.address)
    checkHex(id.publicKey, 1312)
  }
  checkAddress(recipient)
  if (new Set([sender.address, feePayer.address, recipient]).size !== 3 ||
      sender.publicKey === feePayer.publicKey) throw new Error('Distinct accounts and keys required')

  // Committing to both PQ keys *inside* the Ed25519-signed message prevents
  // replacing the public keys alongside their signatures on an exported proof.
  const keys = sha256(concatBytes(hexToBytes(sender.publicKey), hexToBytes(feePayer.publicKey)))
  const memo = {
    programAddress: address('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'),
    data: utf8ToBytes([DOMAIN, draft.nonce, bytesToHex(keys)].join('/')),
  }
  const transfer = getTransferSolInstruction({
    source: createNoopSigner(address(sender.address)), destination: address(recipient),
    amount: lamports(BigInt(draft.lamports)),
  })
  return pipe(
    createTransactionMessage({ version: 'legacy' }),
    tx => setTransactionMessageFeePayer(address(feePayer.address), tx),
    tx => setTransactionMessageLifetimeUsingBlockhash({ blockhash: GENESIS, lastValidBlockHeight: 150n }, tx),
    tx => appendTransactionMessageInstructions([transfer, memo], tx),
    tx => compileTransaction(tx)
  )
}

export function messageBytes(draft: Draft) {
  return Uint8Array.from(compile(draft).messageBytes)
}

export function approve(draft: Draft, role: Role, signer: Signer): Approval {
  const id = draft[role]
  if (id.address !== signer.identity.address || id.publicKey !== signer.identity.publicKey) {
    throw new Error('Wrong signer for ' + role)
  }
  const bytes = messageBytes(draft)
  return {
    signature: bytesToHex(ml_dsa44.sign(bytes, signer.pqSecret, { context: context(role) })),
    ed25519: bytesToHex(ed25519.sign(bytes, signer.edSecret)),
  }
}

export function assemble(draft: Draft, sender: Approval, feePayer: Approval): Proof {
  return { ...draft, sender: { ...draft.sender, ...sender }, feePayer: { ...draft.feePayer, ...feePayer } }
}

export function readProof(input: unknown): Proof {
  record(input, ['version', 'sender', 'feePayer', 'nonce', 'recipient', 'lamports'])
  const proof = input as Proof
  for (const role of roles) {
    const entry = proof[role]
    record(entry, ['address', 'publicKey', 'ed25519', 'signature'])
    checkHex(entry.signature, 2420)
    checkHex(entry.ed25519, 64)
  }
  compile(proof)
  return proof
}

export function inspectProof(input: unknown) {
  const proof = readProof(input)
  const bytes = messageBytes(proof)
  function inspect(role: Role) {
    const entry = proof[role]
    const publicKey = Uint8Array.from(getBase58Encoder().encode(entry.address))
    const pq = ml_dsa44.verify(hexToBytes(entry.signature), bytes, hexToBytes(entry.publicKey), { context: context(role) })
    const ed = ed25519.verify(hexToBytes(entry.ed25519), bytes, publicKey, { zip215: false })
    return { pq, ed, valid: pq && ed }
  }
  const sender = inspect('sender')
  const feePayer = inspect('feePayer')
  return {
    valid: sender.valid && feePayer.valid, sender, feePayer, proof,
    digest: bytesToHex(sha256(bytes)), messageSize: bytes.length,
  }
}

// A receipt is evidence of signatures, never an instruction to fund a real account.
export function verifiedTransaction(input: unknown): Transaction {
  const result = inspectProof(input)
  if (!result.valid) throw new Error('Invalid ' + (result.sender.valid ? 'fee payer' : 'sender') + ' authorization')
  const { proof } = result
  const tx = compile(proof)
  const signatures = { ...tx.signatures }
  for (const role of roles) {
    signatures[address(proof[role].address)] = signatureBytes(hexToBytes(proof[role].ed25519))
  }
  return { ...tx, signatures }
}
