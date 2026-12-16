# <img src="web/public/mark.svg" width="32" alt=""> Latticewake

**A local Solana VM sandbox where both the sender and the fee payer must sign with ML-DSA-44.**

[Live website](https://latticewake.ruddychutney32.chatgpt.site/) · [Open the signing lab](https://latticewake.ruddychutney32.chatgpt.site/#lab) · [Protocol notes](docs/protocol.md) · [Tests](tests/transfer.test.ts)

Try signing 0.25 test SOL in the lab, then choose **Alter fee signature**. The sender still passes. The fee payer fails. Restore the signature and choose **Save proof** to try the same transaction in LiteSVM.

The lab creates new test keys each time you open it. Click any account address to copy it. **History** keeps the last ten signed or imported proofs in this tab until you clear them or reload. Only your light or dark theme preference persists.

## Start locally

Use Node.js 24.15 or newer in the 24.x series, with npm, on Linux or macOS (x64 or arm64). On Windows, use a supported Linux distribution in WSL. The native LiteSVM package determines platform support.

Clone the project with Git or extract the [source ZIP](https://latticewake.ruddychutney32.chatgpt.site/latticewake.zip). If you already have the files, start at `npm ci` in the project folder.

```sh
git clone https://github.com/AbraHamAHamster/latticewake.git
cd latticewake
npm ci
npm run check
npm test
npm run demo
```

The demo creates disposable signers, funds local accounts, signs a transfer, checks both authorizations and submits the exact transaction to LiteSVM. The expected changes are in lamports.

| Account | Before | After | Change |
|---|---:|---:|---:|
| Sender | 2,000,000,000 | 1,750,000,000 | −250,000,000 |
| Fee payer | 1,000,000,000 | 999,990,000 | −10,000 |
| Recipient | 1,000,000 | 251,000,000 | +250,000,000 |

Run the website with `npm run dev`. For a static deployment, run `npm run build` and serve the contents of `dist/` over HTTPS. The browser generates keys, signs and verifies locally. Only the Node.js runner executes transactions in LiteSVM.

## Verify the downloaded file

Copy the saved proof into the project folder as `proof.json`. Alternatively, generate a fresh file with `npm run demo -- proof.json`. The demo refuses to overwrite an existing file.

```sh
npm run verify -- proof.json
npm run verify -- proof.json --execute
```

The first command verifies the proof offline. The second also creates a fresh VM, enrolls the supplied identities with test balances, and replays the exact signed bytes. Rejected proofs exit with a nonzero code. The browser's **Verify proof** mode works without running Node.js.

## What this demonstrates

![Dual authorization flow](web/public/protocol.svg)

Each signer makes an ML-DSA-44 signature and an Ed25519 signature. Latticewake checks all four before the VM receives the transaction. The ML-DSA-44 proofs stay outside Solana's 1,232-byte wire limit. The 466-byte inner transaction carries two standard Ed25519 signatures and a memo committing to both ML-DSA keys.

This is an unaudited research prototype. It has no RPC connection, wallet integration, real balances, persistent ledger or consensus. It does not change Solana mainnet. Anyone able to bypass the host and submit directly to a standard VM is outside this enforcement model. Never use these disposable keys with real funds.

## Source map

| Path | Purpose |
|---|---|
| [src/protocol.ts](src/protocol.ts) | Message construction, key binding, approvals, verification |
| [src/sandbox.ts](src/sandbox.ts) | Enrollment, replay checks, VM execution, balance deltas |
| [web/](web/) | Signing interface, vector identity and verification graphic |
| [scripts/](scripts/) | Demo, verifier and source packaging |
| [tests/](tests/) | OpenSSL cross-checks, tampering, actual SVM execution and DOM integration |

Third-party notices for the browser build are in [THIRD-PARTY.txt](web/public/THIRD-PARTY.txt). The [source archive](https://latticewake.ruddychutney32.chatgpt.site/latticewake.zip) contains the current project files. [GitHub](https://github.com/AbraHamAHamster/latticewake/commits/main/) preserves the commit history.
