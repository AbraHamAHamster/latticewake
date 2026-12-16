# <img src="web/public/mark.svg" width="32" alt=""> Latticewake

**Sign a Solana test transfer with ML-DSA-44 and verify the sender and fee payer separately.**

[Transactions](https://latticewake.ruddychutney32.chatgpt.site/#lab) · [Launchpad](https://latticewake.ruddychutney32.chatgpt.site/#launchpad) · [Swap](https://latticewake.ruddychutney32.chatgpt.site/#swap) · [Explore tokens](https://latticewake.ruddychutney32.chatgpt.site/#explore) · [Protocol notes](docs/protocol.md) · [Tests](tests/transfer.test.ts)

[![Post-quantum transactions in the Latticewake signing lab](web/public/latticewake.png)](https://latticewake.ruddychutney32.chatgpt.site/)

## Transactions

Open **Transactions** and select **Sign & verify** to sign 0.25 test SOL. You can do this without connecting a wallet. Choose **Alter fee signature** to see the sender pass verification while the fee payer fails. Restore the signature and choose **Save proof** to run the same transfer in LiteSVM.

The two rings represent the sender and the fee payer. Move your pointer over them to tilt the 3D model. The pause button stops the motion, and the model starts paused if you prefer reduced motion.

The lab creates new test keys each time you open it. Click any account address to copy it. **History** keeps the last ten signed or imported proofs in this tab until you clear them or reload. The site stores your theme preference and watchlist locally. Launch receipts and the last ten swap proofs stay in the tab’s session storage for status checks.

## Pump.fun launchpad

**The [launchpad](https://latticewake.ruddychutney32.chatgpt.site/#launchpad) uses real SOL on Solana mainnet.** It creates a standard SOL-paired token with your wallet as creator and fee payer. There is no initial purchase or extra Latticewake fee. Review estimated network and account costs before signing.

Use **Use IPFS** with a public metadata JSON file CID, or start in **New token** to prepare one. You can pin the image and JSON yourself through Pinata. [Launch instructions and optional hosted uploads](docs/launchpad.md) cover both paths, wallet support, testing and limitations.

## Exchange

**Swaps and launches spend real funds on Solana mainnet.** The browser creates two temporary ML-DSA-44 key pairs for each transaction. Your wallet serves as both sender and fee payer. Solana checks the wallet signature while the app checks both additional signatures locally. The two temporary keys do not provide independent authorization by two people.

- Search by mint, follow the latest Pump.fun listings, sort by volume, save a watchlist, or inspect line and candlestick charts.
- Choose a pair to open a Jupiter direct swap. Review slippage, minimum output, exact mints, simulation results, account rent and network fees before approving.
- Download the proof from **Swap activity** or the launch receipt. Under **Transactions**, select **Verify proof** and choose that JSON file. Check Explorer for settlement.

Read the [exchange guide](docs/exchange.md) for the trade flow, external services, supported routes and security limits.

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

Run the website with `npm run dev`. For a static deployment, run `npm run build` and serve the contents of `dist/` over HTTPS. In the signing lab, the browser generates keys, signs and verifies locally. Only the Node.js runner executes transactions in LiteSVM.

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

This project is unaudited. The signing lab runs offline with disposable balances and no persistent ledger or consensus. It does not change Solana mainnet. Anyone able to bypass the host and submit directly to a standard VM is outside this enforcement model. Never use these disposable keys with real funds.

## Source map

| Path | Purpose |
|---|---|
| [src/protocol.ts](src/protocol.ts) | Message construction, key binding, approvals, verification |
| [src/sandbox.ts](src/sandbox.ts) | Enrollment, replay checks, VM execution, balance deltas |
| [src/swap.ts](src/swap.ts) | Jupiter quote validation, transaction construction and balance checks |
| [src/approvals.ts](src/approvals.ts) | Mainnet role signatures, key commitments and proof verification |
| [src/pump.ts](src/pump.ts) | Pump instruction, simulation, signature checks and submission |
| [src/metadata.ts](src/metadata.ts) | IPFS files and upload approvals |
| [server/](server/) | Optional Pinata backend and Worker |
| [web/](web/) | Exchange, interactive charts, launchpad and signing lab |
| [scripts/](scripts/) | Demo, verifier and source packaging |
| [tests/](tests/) | OpenSSL cross-checks, tampering, actual SVM execution and DOM integration |

Third-party notices for the browser build are in [THIRD-PARTY.txt](web/public/THIRD-PARTY.txt). The [source archive](https://latticewake.ruddychutney32.chatgpt.site/latticewake.zip) contains the current project files. [GitHub](https://github.com/AbraHamAHamster/latticewake/commits/main/) preserves the commit history.
