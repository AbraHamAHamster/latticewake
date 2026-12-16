# Latticewake exchange

[Transactions](https://latticewake.ruddychutney32.chatgpt.site/#lab) · [Launchpad](https://latticewake.ruddychutney32.chatgpt.site/#launchpad) · [Swap](https://latticewake.ruddychutney32.chatgpt.site/#swap) · [Explore tokens](https://latticewake.ruddychutney32.chatgpt.site/#explore)

## Find a market

Search by name, ticker or full Solana mint. Press `/` to focus the market search. The featured list has fixed mint mappings. Jupiter supplies additional search results and the recent Pump.fun feed. Anyone can reuse a token name or logo, including an attacker. Verify the full mint with the project before trading.

Choose a row to open a swap. Click the star to keep the mint in your browser's watchlist. The copy control beside the chart copies the selected asset's mint. Select a chart interval or switch between price and candlesticks. Move over the chart or use the left and right keys to inspect individual observations.

The chart displays one token’s USD price. The quoted swap rate comes from a separate request for the exact pair and size. CoinGecko supplies featured market statistics and 24 hourly samples from its sparkline feed. Jupiter supplies chart candles and token discovery. If market API requests fail, an explicitly dated sample in `web/markets.json` can still render the featured list and one-day SOL chart. These samples cannot authorize a swap.

## Review a swap

1. Open the HTTPS site in a Solana Wallet Standard browser or extension supporting legacy transaction signing. Connect a mainnet account. The wallet is both trader and fee payer.
2. Choose the assets, input amount and slippage. **Max** reserves 0.01 SOL when paying in SOL. This is a convenience reserve. Actual network and account costs depend on simulation.
3. Check the Jupiter quote. The app requests an exact-input direct route with zero platform fee. Quotes refresh after 25 seconds while the page is active. Estimates without a quote cannot be submitted.
4. Select **Review swap**. The app checks the network and mint programs, builds the transaction, checks both ML-DSA-44 signatures and simulates it. Confirm both mint addresses, cost, minimum received and any rent. The displayed minimum rounds down to the smallest token unit.
5. Tick the mainnet acknowledgment and approve only if the wallet displays the intended transaction. Changing accounts, changing the reviewed message, leaving the swap, exceeding a minute from quote retrieval or reaching the blockhash expiry margin cancels submission.
6. Use the history icon for confirmation status, Explorer and the proof download. Refresh status before trying another trade if the network response was lost. A failed transaction can still cost a network fee.

## Execution limits

Latticewake builds its own legacy transaction around a checked Jupiter route_v2 instruction. It checks the program, direct route, authorized signer, input and output accounts, mint addresses, amounts, fee fields and slippage. It constructs required token accounts, native SOL wrapping, cleanup and the approval memo locally. Simulation checks account state, expected input, output floor, fees and new rent. The app accepts only the signed message it reviewed. Jupiter, the underlying liquidity program, wallet, data providers and RPC remain trust dependencies.

The app rejects high-impact quotes above 5%, unsupported instruction formats, oversized routes, unexpected signers, unsupported token accounts and pre-existing wrapped SOL accounts when trading native SOL. This avoids closing an existing wrapped SOL balance. Some tokens, extension configurations, multi-hop pairs, newer assets, and low-liquidity pools have no compatible route. A launch does not guarantee a Jupiter listing, liquidity or future value. The application is unaudited.

## What the proof verifies

The local sandbox uses two enrolled identities and a separate signature from each. The exchange uses one Solana wallet and two temporary ML-DSA-44 keys generated in the same browser. They represent separate roles under one user's control. This is a local integrity check and portable record. It cannot defend against a compromised client creating its own keys or bypassing the application.

The wallet signs a transaction whose final Memo instruction commits to the role-ordered public keys. Its data is `LW1/{action}/{base64(SHA-256(senderKey || feePayerKey))}`. The browser signs the exact transaction message twice with separate contexts `latticewake/mainnet/1/{action}/{role}`. The roles are `sender` and `feePayer`. The action is `swap` or `launch`. The app clears the temporary secret byte arrays after use.

**Verify proof** checks the version, program, key commitment, both ML-DSA signatures, wallet signature and, for a launch, the mint signature. Solana enforces its normal Ed25519 rules. Proof verification alone cannot establish settlement, economic safety or the identity of a person behind a key. The Node sandbox CLI handles sandbox transfers only.

## Data and privacy

- Jupiter receives public token searches, chart requests, quote parameters and the wallet address when constructing the swap route. PublicNode receives balance requests, simulations, signed submissions and status checks.
- Token metadata and artwork are public. The [Pinata setup guide](launchpad.md) explains optional hosted pinning. Never share API secrets, wallet recovery phrases or private keys.
- The theme and watched mint addresses use local storage. The tab's session storage retains the last ten swap receipts and the current launch receipt. An exported proof contains the signed transaction, which can be relayed while its blockhash is valid. Keep it private until confirmed.
- The test suite uses mocked transports and a public Jupiter direct-route fixture for a disposable address. It needs no live funds or signing wallet. The local VM and these tests cannot guarantee execution at a future price.
