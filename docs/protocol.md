# Protocol v1

A proof describes one native SOL transfer on a specific disposable LiteSVM genesis. The host reconstructs every instruction from typed fields. Callers cannot submit arbitrary bytecode, other programs or extra instructions through the sandbox.

## Signed input

The legacy Solana transaction uses the initial blockhash of LiteSVM 1.6.4. Its fee payer is the sponsor, distinct from both the sender and recipient. It has these instructions in order.

1. System Program transfer of an integer from 1 through 1,000,000,000 lamports.
2. SPL Memo containing the UTF-8 string `latticewake/litesvm/v1/<nonce>/<commitment>`.

The nonce is 16 random bytes in lowercase hexadecimal. The commitment is the lowercase hexadecimal SHA-256 digest of the sender's 1,312 raw ML-DSA public key bytes followed by the payer's 1,312 raw public key bytes. The order is fixed. Replacing either public key changes the signed message.

Each role signs the serialized 337-byte Solana message directly. ML-DSA-44 uses a distinct UTF-8 FIPS 204 context for each role, either `latticewake/litesvm/v1/sender` or `latticewake/litesvm/v1/feePayer`. The normal Ed25519 signatures cover the same message with no extra context. The displayed SHA-256 digest identifies that message. Neither the digest nor a JSON serialization is the signed input.

## Proof file

The verifier accepts one JSON object up to 24 KiB. Each field below is required. Byte strings use lowercase hex except Solana addresses, which use base58.

| Field | Format |
|---|---|
| version | Literal `latticewake/litesvm/v1` |
| nonce | 16 bytes |
| lamports | Integer from 1 through 1,000,000,000 |
| recipient | 32-byte Ed25519 address |
| sender and feePayer | Separate objects with the four fields below |
| .address | 32-byte Ed25519 address |
| .publicKey | 1,312-byte ML-DSA-44 public key |
| .signature | 2,420-byte ML-DSA-44 signature |
| .ed25519 | 64-byte native signature |

Two ML-DSA signatures alone require 4,840 bytes. The native wire transaction is 466 bytes including its two 64-byte Ed25519 signatures and signature count. The larger proof remains an application-level object.

## Admission and replay

A Sandbox snapshots the two identities at creation. It validates fields, checks both enrolled public keys for each role and rejects a previously consumed nonce. It verifies both algorithms for each signer, funds a new recipient above the rent floor if needed, then consumes the nonce before submission. Failed signature checks cannot debit either signer. A transaction that reaches the VM may consume the nonce or incur a fee even if execution fails. VM signature and blockhash checks remain enabled.

Replay protection lasts for one Sandbox instance. A fresh invocation of the verifier intentionally creates an independent VM to reproduce a receipt. Standalone verification establishes cryptographic validity relative to the included public keys. It cannot establish key ownership, current balances, external identity, elapsed time, or prior settlement.

## Limits

Both simulated parties run on one device. Production sponsorship would require separately controlled keys, a trusted enrollment and recovery process, durable replay state, fee policy and audits. For chain-wide enforcement, all validators would need a common proof transport and consensus rules for authorization, state transitions and resource pricing. This prototype implements only host-side enforcement for its restricted transfer path.

## References

- [NIST FIPS 204, Module-Lattice-Based Digital Signature Standard](https://csrc.nist.gov/pubs/fips/204/final)
- [Solana transaction format and size limit](https://solana.com/docs/core/transactions)
- [LiteSVM](https://github.com/LiteSVM/litesvm)
- [Noble post-quantum cryptography](https://github.com/paulmillr/noble-post-quantum)
