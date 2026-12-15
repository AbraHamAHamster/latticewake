import test from 'node:test'
import assert from 'node:assert/strict'
import { createPublicKey, verify } from 'node:crypto'
import { getTransactionEncoder } from '@solana/kit'
import {
  approve, assemble, createDraft, createSigner, DOMAIN, inspectProof, messageBytes,
  roles, verifiedTransaction, type Proof,
} from '../src/protocol.ts'
import { Sandbox } from '../src/sandbox.ts'

const alice = createSigner()
const sponsor = createSigner()
function issue(amount = 250_000_000) {
  const d = createDraft(alice.identity, sponsor.identity, amount)
  return assemble(d, approve(d, 'sender', alice), approve(d, 'feePayer', sponsor))
}
const proof = issue()
const flip = (hex: string) => (hex[0] === '0' ? '1' : '0') + hex.slice(1)

test('wire format includes two native signatures while the PQ evidence travels separately', () => {
  const copy = JSON.parse(JSON.stringify(proof))
  assert.deepEqual(inspectProof(copy).valid, true)
  const tx = verifiedTransaction(copy)
  assert.equal(getTransactionEncoder().encode(tx).length, 466)
  assert.equal(tx.messageBytes.length, 337)
  for (const role of roles) {
    assert.equal(copy[role].publicKey.length / 2, 1312)
    assert.equal(copy[role].signature.length / 2, 2420)
    assert.equal(copy[role].ed25519.length / 2, 64)
  }
})

for (const role of roles) {
  test('OpenSSL independently verifies the role context for ' + role, {
    skip: Number(process.versions.node.split('.')[0]) < 24 || Number(process.versions.openssl.split('.')[1]) < 5,
  }, () => {
    // RFC 9881 SubjectPublicKeyInfo header, id-ml-dsa-44.
    const key = createPublicKey({
      key: Buffer.from('30820532300b06096086480165030403110382052100' + proof[role].publicKey, 'hex'),
      type: 'spki', format: 'der',
    })
    const sig = Buffer.from(proof[role].signature, 'hex')
    assert.equal(verify(null, messageBytes(proof), { key, context: Buffer.from(DOMAIN + '/' + role) }, sig), true)
    assert.equal(verify(null, messageBytes(proof), key, sig), false)
  })

  for (const field of ['signature', 'ed25519'] as const) {
    test('reject missing and altered ' + role + ' ' + field + ' before any debit', () => {
      const vm = new Sandbox(alice.identity, sponsor.identity)
      const bad = structuredClone(proof)
      bad[role][field] = flip(bad[role][field])
      assert.throws(() => vm.submit(bad), /authorization/)
      Reflect.deleteProperty(bad[role], field)
      assert.throws(() => vm.submit(bad), /fields/)
      assert.equal(vm.balance(proof.feePayer.address), 1_000_000_000n)
      assert.equal(vm.balance(proof.recipient), 0n)
      assert.equal(vm.balance(proof.sender.address), 2_000_000_000n)
    })
  }
}

test('changes to nonce, amount, recipient or role invalidate the message', () => {
  for (const change of [
    { nonce: flip(proof.nonce) }, { lamports: proof.lamports + 1 },
    { recipient: createSigner().identity.address }, { sender: proof.feePayer, feePayer: proof.sender },
  ]) {
    const result = inspectProof({ ...proof, ...change })
    assert.equal(result.sender.pq || result.feePayer.pq || result.sender.ed || result.feePayer.ed, false)
  }
})

test('account enrollment prevents signer substitution, including a valid foreign receipt', () => {
  const vm = new Sandbox(alice.identity, sponsor.identity)
  const other = createSigner()
  const d = createDraft(alice.identity, other.identity, 1)
  const foreign = assemble(d, approve(d, 'sender', alice), approve(d, 'feePayer', other))
  assert.equal(inspectProof(foreign).valid, true)
  assert.throws(() => vm.submit(foreign), /Unregistered/)
  assert.throws(() => approve(d, 'feePayer', alice), /Wrong signer/)
  const replaced = structuredClone(proof)
  replaced.sender.publicKey = other.identity.publicKey
  assert.equal(inspectProof(replaced).feePayer.ed, false)
})

test('reject malformed fields, duplicate keys, invalid amounts and unrelated domains', () => {
  for (const change of [
    { extra: true }, { feePayer: proof.sender }, { version: 'mainnet' }, { recipient: 'oops' },
    { nonce: '00' }, { sender: { ...proof.sender, publicKey: 'ab' } },
    ...[0, 1.1, -3, 1_000_000_001, Number.NaN, '1'].map(lamports => ({ lamports })),
  ]) assert.throws(() => verifiedTransaction({ ...proof, ...change } as Proof))
  for (const invalid of [null, false, [], undefined]) assert.throws(() => inspectProof(invalid))
})

test('SVM executes once, charges only sponsor for fees and accepts a new nonce', () => {
  const vm = new Sandbox(alice.identity, sponsor.identity)
  const { before, after, fee, logs } = vm.submit(proof)
  assert.equal(after.recipient - before.recipient, BigInt(proof.lamports))
  assert.equal(before.sender - after.sender, BigInt(proof.lamports))
  assert.equal(before.feePayer - after.feePayer, 10_000n)
  assert.equal(fee, 10_000n)
  assert.ok(logs.includes('Program 11111111111111111111111111111111 success'))
  assert.throws(() => vm.submit(proof), /already used/)
  assert.equal(vm.balance(proof.feePayer.address), after.feePayer)
  const next = vm.submit(issue(1))
  assert.equal(next.after.recipient - next.before.recipient, 1n)
})
