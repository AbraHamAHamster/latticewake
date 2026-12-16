# Pump.fun launchpad

[Open the launchpad](https://latticewake.ruddychutney32.chatgpt.site/#launchpad)

**Approving a launch spends real SOL.** Your wallet is the creator and fee payer. The new token uses Pump.fun's standard SOL pair, Token-2022 and default creator fee settings. The transaction includes one creation instruction and a memo committing to both local ML-DSA-44 keys, with no initial purchase, extra platform transfer, tip, Mayhem mode or cashback. Pump.fun on mainnet uses Solana’s normal Ed25519 signatures. The browser also checks both local approvals, which you can [verify in the lab](exchange.md).

## Prepare a token

1. Pin a PNG or JPEG as a public file through [Pinata](https://app.pinata.cloud/) or another IPFS pinning service. Keep the file pinned.
2. Choose **New token**. Fill in the name, ticker, image file CID and optional fields. Choose **Download metadata**.
3. Pin that downloaded JSON as another public file. In **Use IPFS**, paste its CID and choose **Load metadata**. If you already have a pinned metadata file, start here.
4. Check the token preview and **View metadata**. Anyone can read these files. Avoid private or copyrighted material you lack rights to publish. Pinning a file can make it permanently available.

The app accepts single-file CIDv0 or base32 CIDv1 identifiers, IPFS URIs and supported gateway links. The JSON must contain a name (up to 32 UTF-8 bytes), alphanumeric symbol (1–10 characters), and IPFS image. Optional fields include a description (up to 1,000 UTF-8 bytes) and HTTPS website. The public gateways ipfs.io and gateway.pinata.cloud provide previews. They may be unavailable, rate limited or slow to serve newly pinned files. The app trusts the gateway response. Check the CID yourself before approval.

## Review and approve

1. Connect a Solana Wallet Standard wallet supporting mainnet and legacy transaction signing. Open the page in your wallet's browser if the extension is unavailable. Never enter a seed phrase or private key on this site.
2. Select **Review launch**. The browser generates a new mint key, signs with it, clears the temporary secret bytes and simulates creation using PublicNode. The provider receives your public wallet address and transaction details. The simulation checks the expected network, mint owner and estimated SOL debit. Account rent and network charges may change.
3. Review the mint, creator, metadata, program and cost. Only proceed if you intend to publish. Acknowledge the mainnet warning and choose **Approve in wallet**. The app verifies both signatures and refuses changes to the reviewed message. If the blockhash expires, review again.
4. Use **Check on Solana Explorer** or **Refresh status** if confirmation is uncertain. A network failure can occur after submission. Check the original signature before attempting another launch. The app stores the mint and signature in this tab's session storage for recovery on refresh. A failed on-chain transaction may still cost a fee. Pump.fun indexing can lag confirmation. Download your proof before starting another launch. **Open in Swap** looks up the exact mint on Jupiter. A new token may not have a route yet.

The app has no custody of the creator's funds. It is unaudited and depends on the current Pump program, RPC provider, wallet, and public IPFS gateways. A successful simulation cannot guarantee settlement or listing.

## Optional hosted Pinata uploads

Static hosting with `npm run build` supports the public CID flow. For integrated uploads, `npm run worker` also creates a bundled module Worker at `dist/server/index.js` with static assets and a same-origin `/api/pinata` endpoint.

Configure the deployed Worker through its secure environment settings. Keep all secrets out of the repository, browser, chat, logs and build arguments.

| Runtime setting | Value |
|---|---|
| `PINATA_JWT` | A server secret with the minimum permission to upload public files through Pinata's v3 Files API |
| `PINATA_CREATORS` | Comma-separated public Solana wallet addresses allowed to charge uploads to this account |

Both settings are required for direct uploads. After connecting an approved wallet that supports message signing, choose a PNG or JPEG up to 2 MiB, then **Publish to IPFS**. This separate wallet message binds the site origin, creator, timestamp, image and metadata hashes. It authorizes public pinning without any SOL transfer. A separate review and wallet transaction are required to launch.

The server accepts the signed upload for two minutes. Replaying the same approval during that window could repeat identical uploads. Keep the creator list limited to trusted accounts and monitor Pinata quotas. If only the image upload succeeds, inspect pinned files before retrying.

## Verification

Run `npm run check` and `npm test`. The tests require no wallet, RPC credits, live funds or Pinata key. They use temporary keys, a Wallet Standard test double, mocked network responses and a reference instruction from the [official Pump SDK](https://www.npmjs.com/package/@pump-fun/pump-sdk/v/4.3.1).

The fixture in `tests/pump-create-v2.json` records the public inputs and output of `PUMP_SDK.createV2Instruction` in version 4.3.1. To regenerate it, pass the listed mint, name, symbol and URI, set both user and creator to the listed creator public key, set mayhemMode to false and leave other options at their defaults. Encode data as hex and each account role as 2 for a signer plus 1 for a writable account. The tests compare the program ID, all ordered account addresses and roles, and the full payload. They also exercise rejected approvals, fee checks, metadata limits and duplicate-click handling.
