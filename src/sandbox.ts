import { LiteSVM, FailedTransactionMetadata } from 'litesvm'
import { address, getBase58Decoder, lamports } from '@solana/kit'
import { GENESIS, roles, readProof, verifiedTransaction, type Role, type Identity } from './protocol.ts'

export class Sandbox {
  #vm = new LiteSVM()
  #enrolled: Record<Role, Identity>
  #used = new Set<string>()

  constructor(sender: Identity, feePayer: Identity) {
    if (this.#vm.latestBlockhash() !== GENESIS) throw new Error('Unsupported LiteSVM genesis')
    this.#enrolled = { sender: { ...sender }, feePayer: { ...feePayer } }
    this.#seed(sender.address, 2_000_000_000n)
    this.#seed(feePayer.address, 1_000_000_000n)
  }

  balance(account: string) {
    return this.#vm.getBalance(address(account)) ?? 0n
  }

  #seed(account: string, amount: bigint) {
    const result = this.#vm.airdrop(address(account), lamports(amount))
    if (result instanceof FailedTransactionMetadata || this.balance(account) !== amount) {
      throw new Error('Could not fund fresh demo account')
    }
  }

  submit(input: unknown) {
    // Detach caller-owned data before validation. No arbitrary transaction entry point.
    const proof = readProof(structuredClone(input))
    for (const role of roles) {
      const id = this.#enrolled[role]
      if (proof[role].address !== id.address || proof[role].publicKey !== id.publicKey) {
        throw new Error('Unregistered ' + role + ' key')
      }
    }
    if (this.#used.has(proof.nonce)) throw new Error('Nonce already used in this sandbox')
    const tx = verifiedTransaction(proof)
    // Start recipients above rent-exemption so even a one-lamport test works.
    if (this.balance(proof.recipient) === 0n) this.#seed(proof.recipient, 1_000_000n)
    const balances = () => ({
      sender: this.balance(proof.sender.address), feePayer: this.balance(proof.feePayer.address),
      recipient: this.balance(proof.recipient),
    })
    const before = balances()
    this.#used.add(proof.nonce)
    const result = this.#vm.sendTransaction(tx)
    if (result instanceof FailedTransactionMetadata) {
      throw new Error('LiteSVM rejected transfer: ' + result.err().toString())
    }
    const after = balances()
    return {
      signature: getBase58Decoder().decode(result.signature()),
      before, after, fee: before.feePayer - after.feePayer,
      computeUnits: result.computeUnitsConsumed(), logs: result.logs(),
    }
  }
}
