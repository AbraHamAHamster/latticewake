import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { ed25519 } from '@noble/curves/ed25519.js'
import { getBase58Decoder } from '@solana/kit'
import { verifyReceipt } from '../src/approvals.ts'
import { TOKEN } from '../src/pump.ts'

test('launchpad exports metadata, reviews, handles wallet refusal, then submits once on explicit approval', async () => {
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'), { url: 'https://example.test/#launchpad' })
  const { window } = dom
  const { document } = window
  Object.assign(globalThis, {
    window, document, localStorage: window.localStorage, sessionStorage: window.sessionStorage,
    // Match the deployed HTTPS origin. jsdom omits the secure context flag.
    isSecureContext: true, Event: window.Event, MutationObserver: window.MutationObserver,
  })
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
  window.HTMLDialogElement.prototype.close = function () { this.open = false }
  let download: Blob | undefined
  URL.createObjectURL = data => { download = data as Blob; return 'blob:test' }
  window.HTMLAnchorElement.prototype.click = () => {}
  const field = (id: string) => document.getElementById(id) as HTMLInputElement
  const click = (id: string) => field(id).click()
  const text = (id: string) => field(id).textContent!
  const wait = async (ready: () => boolean) => {
    for (let i = 0; i < 100 && !ready(); i++) await new Promise(resolve => setTimeout(resolve, 10))
    assert.ok(ready(), text('coin-error') + ' ' + text('launch-note'))
  }
  const key = ed25519.keygen()
  const owner = getBase58Decoder().decode(key.publicKey)
  const chains = ['solana:mainnet']
  const account = { address: owner, publicKey: key.publicKey, chains, features: ['solana:signTransaction'] }
  const accounts = [account]
  let signed = 0
  let sends = 0
  let connects = 0
  const wallet = {
    name: 'Test Wallet', chains, accounts,
    features: {
      'standard:connect': { connect: async () => { connects++; return {accounts} } },
      'solana:signTransaction': {
        supportedTransactionVersions: ['legacy'],
        signTransaction: async ({transaction}: {transaction: Uint8Array}) => {
          if (++signed === 1) throw new Error('User rejected request')
          transaction.set(ed25519.sign(transaction.subarray(129), key.secretKey), 1)
          return [{signedTransaction: transaction}]
        },
      },
    },
  }
  window.addEventListener('wallet-standard:app-ready', event => {
    ;(event as CustomEvent).detail.register(wallet)
  })
  const { uri } = JSON.parse(readFileSync('tests/pump-create-v2.json', 'utf8'))
  const mainnet = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
  const rpc: Record<string, unknown> = {
    getGenesisHash: mainnet, getLatestBlockhash: {value: {blockhash:mainnet, lastValidBlockHeight: 500}},
    getBalance: {value: 1e9}, simulateTransaction: {value: {err: null, accounts: [{lamports: 997000000},{owner:TOKEN}]}},
    getBlockHeight: 1, getSignatureStatuses: {value: [{err: null, confirmationStatus: 'confirmed'}]},
  }
  globalThis.fetch = async (url, init) => {
    if (url === uri) return new Response(download)
    assert.equal(url, 'https://solana-rpc.publicnode.com')
    const {method, params} = JSON.parse(String(init!.body))
    if (method === 'sendTransaction') {
      sends++
      assert.equal(signed, 2)
      const signature = getBase58Decoder().decode(Buffer.from(params[0], 'base64').subarray(1,65))
      return Response.json({result: signature})
    }
    assert.ok(Object.hasOwn(rpc, method))
    return Response.json({result: rpc[method]})
  }
  await import(process.env.LAB_BUNDLE || '../web/main.ts')
  if (!process.env.LAB_BUNDLE) await import('../web/launch.ts')
  assert.equal(text('network-label'), 'Mainnet')
  assert.equal(field('launchpad').hidden, false)
  assert.equal(field('lab').hidden, true)
  field('coin-name').value = 'Local coin'
  field('coin-symbol').value = 'test'
  field('coin-image').value = uri
  click('export-coin')
  assert.deepEqual(JSON.parse(await download!.text()), {
    name: 'Local coin', symbol: 'TEST', image: uri, description: '', showName: true,
  })
  assert.equal(field('cid-form').hidden, false)
  assert.equal(connects, 0)
  field('metadata-cid').value = uri
  click('load-coin')
  await wait(() => !field('simulate').disabled)
  assert.equal(text('preview-name'), 'Local coin')
  assert.equal(text('preview-symbol'), '$TEST')
  click('simulate')
  const option = document.querySelector<HTMLButtonElement>('#wallet-options button')!
  assert.equal(option.textContent, 'Test Wallet')
  option.click()
  await wait(() => !field('connect').disabled)
  assert.equal(field('creator').title, owner)
  assert.equal(connects, 1)
  for (let attempt = 0; attempt < 2; attempt++) {
    click('simulate')
    await wait(() => !field('approval').hidden)
    assert.equal(text('launch-cost'), '0.003 SOL')
    assert.equal(text('launch-check'), '2 of 2 verified')
    assert.equal(field('launch').disabled, true)
    click('launch')
    assert.equal(signed, attempt)
    assert.equal(sends, 0)
    click('accept-mainnet')
    assert.equal(field('launch').disabled, false)
    click('launch')
    click('launch')
    await wait(() => !field('connect').disabled)
    if (attempt === 0) {
      assert.match(text('launch-note'), /rejected/)
      assert.equal(window.sessionStorage.length, 0)
    }
  }
  assert.equal(sends, 1)
  assert.match(text('launch-note'), /Confirmed/)
  assert.equal(field('pump-link').getAttribute('href'), 'https://pump.fun/coin/' + text('receipt-mint'))
  const saved = JSON.parse(window.sessionStorage.getItem('latticewake-pending-launch')!)
  assert.deepEqual(Object.keys(saved).sort(), ['mint', 'signature'])
  assert.equal(field('explorer').getAttribute('href'), 'https://explorer.solana.com/tx/' + saved.signature)
  assert.equal(field('simulate').hidden, true)
  assert.equal(field('trade-launch').hidden, false)
  click('proof-launch')
  const proof = verifyReceipt(JSON.parse(await download!.text()))
  assert.equal(proof.action, 'launch')
  assert.equal(proof.signature, saved.signature)
  click('another')
  assert.equal(window.sessionStorage.length, 0)
  assert.equal(field('simulate').disabled, true)
  assert.equal(field('accept-mainnet').checked, false)
  assert.equal(field('coin-name').value, '')
  window.close()
})
