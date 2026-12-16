import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { address, getBase58Decoder, getBase58Encoder } from '@solana/kit'
import { ed25519 } from '@noble/curves/ed25519.js'
import { JSDOM } from 'jsdom'
import {
  getQuote,
  validateQuote,
  units,
  formatUnits,
  SOL,
  USDC,
  previewSwap,
  verifySwap,
  type Order,
} from '../src/swap.ts'
import { MAINNET, type Rpc } from '../src/pump.ts'
import { verifyReceipt } from '../src/approvals.ts'

const sample = JSON.parse(readFileSync('tests/jupiter-route.json', 'utf8'))
const { quote, ix } = sample
const order: Order = {
  pay: { id: SOL, decimals: 9 },
  receive: { id: USDC, decimals: 6 },
  amount: 100000000n,
  bps: 50,
}
// Deterministic disposable key for the public test fixture, never funded.
const key = new Uint8Array(32).fill(21)
const owner = address(getBase58Decoder().decode(ed25519.getPublicKey(key)))
const spl = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
function mint(decimals: number) {
  const bytes = Buffer.alloc(82)
  bytes[44] = decimals
  bytes[45] = 1
  return { owner: spl, data: [bytes.toString('base64'), 'base64'] }
}
function fixture(output = 5513069n, sol = 1897955720) {
  const data = Buffer.alloc(165)
  data.set(getBase58Encoder().encode(USDC))
  data.set(getBase58Encoder().encode(owner), 32)
  data[108] = 1
  data.writeBigUInt64LE(output, 64)
  const wallet = { owner: '11111111111111111111111111111111', lamports: 2000000000 }
  const usdc = { owner: spl, lamports: 2039280, data: [data.toString('base64'), 'base64'] }
  const responses: Record<string, unknown> = {
    getGenesisHash: MAINNET,
    getLatestBlockhash: { value: { blockhash: MAINNET, lastValidBlockHeight: 500 } },
    getBlockHeight: 25,
    getBalance: { value: wallet.lamports },
    simulateTransaction: {
      value: {
        err: null,
        fee: 5000,
        preBalances: [wallet.lamports],
        accounts: [{ ...wallet, lamports: sol }, null, usdc],
      },
    },
    getSignatureStatuses: { value: [{ err: null, confirmationStatus: 'confirmed' }] },
  }
  const mock: Rpc = async <T>(method: string, args: unknown[]) => {
    if (method === 'getMultipleAccounts') {
      const ids = args[0] as string[]
      return { value: ids[0] === owner ? [wallet, ...ids.slice(1).map(() => null)] : [mint(9), mint(6)] } as T
    }
    if (method === 'getAccountInfo') return { value: args[0] === USDC ? mint(6) : null } as T
    assert.ok(method in responses, method)
    return responses[method] as T
  }
  return mock
}
const response: typeof fetch = async () => Response.json(ix)

test('quotes use exact integer units, direct routes, constrained slippage and no platform fee', async () => {
  assert.equal(units('0.000000001', 9), 1n)
  assert.equal(formatUnits(100000000n, 9), '0.1')
  assert.equal(formatUnits(1n, 9), '0.000000001')
  for (const v of ['0', '1e9', '0.0000000011', '-1', 'Infinity']) assert.throws(() => units(v, 9))
  const result = await getQuote(order, async (url) => {
    const params = new URL(String(url)).searchParams
    assert.equal(params.get('onlyDirectRoutes'), 'true')
    assert.equal(params.get('inputMint'), SOL)
    assert.equal(params.get('amount'), '100000000')
    return Response.json(quote)
  })
  assert.equal(validateQuote(order, result), 5485482n)
  for (const edit of [
    { platformFee: {} },
    { otherAmountThreshold: '0' },
    { inAmount: '999' },
    { outputMint: SOL },
    { slippageBps: 100 },
    { routePlan: [] },
  ]) {
    assert.throws(() => validateQuote(order, { ...result, ...edit }))
  }
})
test('reject unexpected swap program, destination, amount and simulation mismatch', async () => {
  for (const field of ['program', 'account', 'data']) {
    const copy = structuredClone(ix)
    const instruction = copy.swapInstruction
    if (field === 'program') instruction.programId = SOL
    if (field === 'account') instruction.accounts[2].pubkey = owner
    if (field === 'data') {
      const bytes = Buffer.from(instruction.data, 'base64')
      bytes[8] ^= 1
      instruction.data = bytes.toString('base64')
    }
    await assert.rejects(
      previewSwap(order, quote, owner, fixture(), async () => Response.json(copy)),
      /differs/,
    )
  }
  await assert.rejects(previewSwap(order, quote, owner, fixture(1n), response), /balance changes/)
  await assert.rejects(
    previewSwap(order, quote, owner, fixture(5513069n, 1800000000), response),
    /balance changes/,
  )
})
test('the wallet signs the exact swap and both bound ML-DSA-44 proofs verify independently', async () => {
  const tx = await previewSwap(order, quote, owner, fixture(), response)
  assert.equal(tx.received, 5513069n)
  assert.equal(tx.rent, 2039280n)
  assert.ok(tx.wire.length < 1232)
  assert.throws(() => verifySwap(tx, tx.wire))
  const signed = tx.wire.slice()
  signed.set(ed25519.sign(signed.slice(65), key), 1)
  const result = verifySwap(tx, signed)
  assert.equal(verifyReceipt(result.proof).owner, owner)
  for (const role of ['sender', 'feePayer'] as const) {
    const copy = structuredClone(result.proof)
    const bytes = Buffer.from(copy[role].signature, 'base64')
    bytes[8] ^= 1
    copy[role].signature = bytes.toString('base64')
    assert.throws(() => verifyReceipt(copy))
  }
  assert.throws(() => verifyReceipt({ ...result.proof, sender: result.proof.feePayer }))
  signed[101] ^= 1
  assert.throws(() => verifySwap(tx, signed))
})

test('exchange navigation, chart, favorites, quote, approval, transaction and lab import work together', async (t) => {
  const { window } = new JSDOM(readFileSync('web/index.html', 'utf8'), {
    url: 'https://example.test/#swap',
    pretendToBeVisual: true,
  })
  t.after(() => window.close())
  const { document } = window
  Object.assign(globalThis, {
    window,
    document,
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
    Event: window.Event,
    MutationObserver: window.MutationObserver,
    isSecureContext: true,
  })
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  window.HTMLAnchorElement.prototype.click = () => {}
  let saved: Blob | undefined
  URL.createObjectURL = (data) => {
    saved = data as Blob
    return 'blob:export'
  }
  const node = (id: string) => document.getElementById(id) as HTMLInputElement
  const click = (id: string) => node(id).click()
  const pick = (css: string) => document.querySelector<HTMLButtonElement>(css)!.click()
  const enter = (id: string, value: string) => {
    node(id).value = value
    node(id).dispatchEvent(new window.Event('input', { bubbles: true }))
  }
  const route = (name: string) => {
    window.history.replaceState({}, '', '#' + name)
    window.dispatchEvent(new window.Event('hashchange'))
  }
  const wait = async (ready: () => boolean) => {
    for (let i = 0; i < 180 && !ready(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
    assert.ok(ready(), node('swap-note').textContent + ' ' + node('review-state').textContent)
  }
  const chains = ['solana:mainnet']
  const accounts = [
    { address: owner, chains, publicKey: ed25519.getPublicKey(key), features: ['solana:signTransaction'] },
  ]
  let sends = 0,
    signs = 0
  const wallet = {
    name: 'Disposable',
    chains,
    accounts,
    features: {
      'standard:connect': { connect: async () => ({ accounts }) },
      'solana:signTransaction': {
        supportedTransactionVersions: ['legacy'],
        signTransaction: async ({ transaction }: { transaction: Uint8Array }) => {
          signs++
          transaction.set(ed25519.sign(transaction.slice(65), key), 1)
          return [{ signedTransaction: transaction }]
        },
      },
    },
  }
  window.addEventListener('wallet-standard:app-ready', (e) => {
    ;(e as CustomEvent).detail.register(wallet)
  })
  const mock = fixture()
  const bars = JSON.parse(readFileSync('web/markets.json', 'utf8')).bars
  globalThis.fetch = async (url, init) => {
    const path = String(url)
    if (path.includes('/v2/charts/')) return Response.json({ candles: bars })
    if (path.includes('/swap/v1/quote')) return Response.json(quote)
    if (path.includes('/swap/v1/swap-instructions')) return Response.json(ix)
    if (path.includes('/coins/markets')) return Response.json([])
    assert.equal(path, 'https://solana-rpc.publicnode.com')
    const { method, params } = JSON.parse(String(init!.body))
    if (method === 'sendTransaction') {
      sends++
      return Response.json({ result: getBase58Decoder().decode(Buffer.from(params[0], 'base64').subarray(1, 65)) })
    }
    return Response.json({ result: await mock(method, params) })
  }
  await import(process.env.LAB_BUNDLE || '../web/main.ts')
  if (!process.env.LAB_BUNDLE) await import('../web/exchange.ts')
  assert.equal(node('swap').hidden, false)
  assert.equal(node('market-list').childElementCount, 6)
  assert.ok(document.querySelectorAll('#chart-art path').length)
  click('candles')
  assert.equal(document.querySelectorAll('#chart-art rect').length, bars.length)
  click('line')
  click('chart-fav')
  route('explore')
  pick('[data-list="watch"]')
  assert.equal(node('market-list').childElementCount, 1)
  pick('[data-list="popular"]')
  assert.equal(node('market-list').childElementCount, 12)
  enter('search', 'BONK')
  assert.equal(node('market-list').childElementCount, 1)
  enter('search', '')
  route('swap')
  click('flip')
  assert.match(node('select-pay').textContent!, /USDC/)
  click('flip')
  click('slippage')
  pick('[data-bps="100"]')
  assert.equal(node('tolerance').textContent, '1%')
  click('slippage')
  pick('[data-bps="50"]')
  enter('pay', '0.1')
  await wait(() => node('quote-kind').textContent === 'Jupiter')
  assert.equal(node('receive').textContent, '5.513048')
  click('swap-action')
  pick('#wallet-options button')
  await wait(() => node('swap-action').textContent!.includes('Review swap'))
  click('swap-action')
  await wait(() => node('review-dialog').hasAttribute('open'))
  assert.equal(sends, 0)
  click('sign-swap')
  assert.equal(signs, 0)
  click('confirm-swap')
  click('sign-swap')
  click('sign-swap')
  await wait(() => node('swap-log').textContent!.includes('confirmed'))
  assert.equal(sends, 1)
  assert.equal(signs, 1)
  pick('#swap-log button:last-child')
  const proof = await saved!.text()
  assert.equal(verifyReceipt(JSON.parse(proof)).action, 'swap')
  route('lab')
  click('verify-mode')
  const file = node('proof-file')
  Object.defineProperty(file, 'files', {
    value: [{ name: 'swap.json', size: proof.length, text: async () => proof }],
  })
  file.dispatchEvent(new window.Event('change'))
  await wait(() => node('verdict').textContent === 'Verified')
  assert.match(node('report').textContent!, /swap/)
})
