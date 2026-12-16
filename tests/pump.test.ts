import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { address, getBase58Decoder } from '@solana/kit'
import { ed25519 } from '@noble/curves/ed25519.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { checkFresh, checkStatus, createInstruction, prepare, send, simulate, TOKEN, verifyWalletResult, type Rpc } from '../src/pump.ts'
import { details, ipfsUrl, loadMetadata, metadata, pinApproval } from '../src/metadata.ts'
import { pinApi } from '../server/pinata.ts'

const vector = JSON.parse(readFileSync('tests/pump-create-v2.json', 'utf8'))
const { name, symbol, uri } = vector
const coin = { name, symbol, uri }
const key = ed25519.keygen()
const creator = address(getBase58Decoder().decode(key.publicKey))
const mainnet = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
const lifetime = { blockhash: mainnet, lastValidBlockHeight: 300 }

test('Pump create_v2 matches Pump SDK 4.3.1 including every account and flag', async () => {
  const ix = await createInstruction(coin, address(vector.creator), address(vector.mint))
  assert.equal(ix.programAddress, vector.program)
  assert.deepEqual(ix.accounts!.map(({ address, role }) => [address, role]), vector.accounts)
  assert.equal(bytesToHex(Uint8Array.from(ix.data!)), vector.data)
  await assert.rejects(createInstruction(coin, creator, creator), /new key/)
})

test('the creator may only sign the exact reviewed bytes with the original mint signature', async () => {
  const review = await prepare(coin, creator, lifetime)
  const wire = review.wire.slice()
  assert.ok(wire.length <= 1232)
  assert.equal(wire[0], 2)
  assert.ok(wire.slice(1, 65).every(v => v === 0))
  assert.throws(() => verifyWalletResult(review, wire))
  wire.set(ed25519.sign(wire.subarray(129), key.secretKey), 1)
  const success = verifyWalletResult(review, wire)
  assert.equal(success.encoded, Buffer.from(wire).toString('base64'))
  assert.equal(success.signature, getBase58Decoder().decode(wire.subarray(1, 65)))
  for (const index of [0, 2, 70, 150, wire.length - 1]) {
    const changed = wire.slice()
    changed[index] ^= 1
    assert.throws(() => verifyWalletResult(review, changed))
  }
  const other = ed25519.keygen()
  wire.set(ed25519.sign(wire.subarray(129), other.secretKey), 1)
  assert.throws(() => verifyWalletResult(review, wire), /Invalid/)
})

test('simulation requires mainnet, funds, a new mint, a valid cost and a fresh blockhash', async () => {
  const values: Record<string, unknown> = {
    getGenesisHash: mainnet, getLatestBlockhash: { value: lifetime },
    getBalance: { value: 1e9 }, getBlockHeight: 281,
    simulateTransaction: { value: { err: null, accounts: [{ lamports: 997000000 }, { owner: TOKEN }] } },
  }
  const mock: Rpc = async <T>(method: string, params: unknown[]) => {
    assert.ok(Object.hasOwn(values, method))
    if (method === 'simulateTransaction') {
      const config = params[1] as {sigVerify: boolean; accounts: {addresses: string[]}}
      assert.equal(config.sigVerify, false)
      assert.equal(config.accounts.addresses[0], creator)
      assert.equal(config.accounts.addresses.length, 2)
    }
    return values[method] as T
  }
  const review = await simulate(coin, creator, mock)
  assert.equal(review.cost, 3e6)
  await checkFresh(review, mock)
  values.getBlockHeight = 295
  await assert.rejects(checkFresh(review, mock), /expired/)
  values.simulateTransaction = { value: { err: null, accounts: [{lamports: 2e9}, {owner: TOKEN}] } }
  await assert.rejects(simulate(coin, creator, mock), /cost/)
  values.simulateTransaction = { value: { err: null, accounts: [{}, {}] } }
  await assert.rejects(simulate(coin, creator, mock), /Token-2022/)
  values.simulateTransaction = { value: { err: 'InsufficientFundsForFee' } }
  await assert.rejects(simulate(coin, creator, mock), /Insufficient SOL/)
  values.getBalance = { value: 0 }
  await assert.rejects(simulate(coin, creator, mock), /no SOL/)
  values.getGenesisHash = 'devnet'
  await assert.rejects(simulate(coin, creator, mock), /mainnet/)
})

test('submission uses preflight, compares signatures and distinguishes pending from final status', async () => {
  const reply = (value: unknown): Rpc => async <T>() => value as T
  await send('encoded', 'signature', async <T>(method: string, params: unknown[]) => {
    assert.equal(method, 'sendTransaction')
    assert.equal((params[1] as {skipPreflight: boolean}).skipPreflight, false)
    return 'signature' as T
  })
  await assert.rejects(send('encoded', 'signature', reply('wrong')), /Unexpected/)
  assert.equal(await checkStatus('sig', reply({ value: [null] })), 'pending')
  assert.equal(await checkStatus('sig', reply({ value: [{ err: 'failed' }] })), 'failed')
  assert.equal(await checkStatus('sig', reply({ value: [{ confirmationStatus: 'finalized' }] })), 'confirmed')
})

test('metadata supports single public files and bounds text by UTF-8 bytes', async () => {
  const cid = uri.split('/').pop()
  assert.equal(ipfsUrl('ipfs://' + cid), uri)
  assert.equal(ipfsUrl('https://gateway.pinata.cloud/ipfs/' + cid), uri)
  assert.throws(() => ipfsUrl(uri + '/asset'), /CID/)
  assert.throws(() => ipfsUrl('https://untrusted.example/ipfs/' + cid), /CID/)
  assert.throws(() => details({ name: '🦊'.repeat(9), symbol }), /Name/)
  assert.throws(() => details({ name, symbol: 'INVALID!' }), /symbol/i)
  assert.throws(() => details({ name, symbol, website: 'javascript:void(1)' }), /HTTPS/)
  assert.throws(() => metadata({ name, symbol, image: 'data:text/html,hello' }), /CID/)
  const data = { name, symbol, description: '', image: uri }
  assert.deepEqual(await loadMetadata(cid, async () => Response.json(data)), { ...data, uri, gateway: uri })
  const urls: string[] = []
  const fallback = await loadMetadata(cid, async url => {
    urls.push(String(url))
    if (urls.length === 1) return new Response(null, {status: 403})
    return Response.json(data)
  })
  assert.deepEqual(urls, [uri, 'https://gateway.pinata.cloud/ipfs/' + cid])
  assert.equal(fallback.uri, uri)
  assert.equal(fallback.gateway, urls[1])
  await assert.rejects(loadMetadata(cid, async () => new Response('x'.repeat(33000))), /32 KiB/)
  await assert.rejects(loadMetadata(cid, async () => new Response('bad json')), /valid metadata/)
})

test('hosted Pinata uploads require a wallet-approved image and metadata for the same origin', async () => {
  const origin = 'https://example.test'
  const url = origin + '/api/pinata?creator=' + creator
  const env = { PINATA_CREATORS: creator, PINATA_JWT: 'test-only' }
  const info = { name, symbol, description: 'Original' }
  const image = Uint8Array.from([137,80,78,71,13,10,26,10,1,2])
  const now = Date.now()
  const approval = bytesToHex(ed25519.sign(pinApproval(origin, creator, now, info, image), key.secretKey))
  function post(headers = {}, description = info.description, file = image) {
    const body = new FormData()
    body.append('metadata', JSON.stringify({ ...info, description }))
    body.append('image', new Blob([file]))
    return new Request(url, { method: 'POST', body, headers: {
      Origin: origin, 'X-Creator': creator, 'X-Approval': approval, 'X-Issued': String(now), 'Content-Length': '800', ...headers,
    } })
  }
  const files: File[] = []
  const mock: typeof fetch = async (endpoint, init) => {
    assert.equal(endpoint, 'https://uploads.pinata.cloud/v3/files')
    assert.equal(new Headers(init!.headers).get('Authorization'), 'Bearer test-only')
    const body = init!.body as FormData
    assert.equal(body.get('network'), 'public')
    files.push(body.get('file') as File)
    return Response.json({ data: { cid: uri.split('/').pop() } })
  }
  assert.deepEqual(await (await pinApi(new Request(url), {}, mock)).json(), {enabled: false})
  assert.deepEqual(await (await pinApi(new Request(url), env, mock)).json(), {enabled: true})
  assert.equal((await pinApi(post(), {}, mock)).status, 503)
  for (const headers of [{Origin: 'https://other.test'}, {'X-Creator': vector.mint}, {'X-Issued': String(now - 121_000)}]) {
    assert.equal((await pinApi(post(headers), env, mock)).status, 403)
  }
  assert.equal((await pinApi(post({'Content-Length': '2300000'}), env, mock)).status, 413)
  assert.equal((await pinApi(post({}, 'Changed'), env, mock)).status, 403)
  assert.equal((await pinApi(post({}, info.description, image.slice(0, 8)), env, mock)).status, 403)
  assert.equal(files.length, 0)
  const result = await pinApi(post(), env, mock)
  assert.equal(result.status, 200)
  const record = { ...info, image: uri, showName: true }
  assert.deepEqual(await result.json(), { ...record, uri })
  assert.equal(files.length, 2)
  assert.equal(files[0].type, 'image/png')
  assert.deepEqual(JSON.parse(await files[1].text()), record)
  const failed = await pinApi(post(), env, async () => { throw new Error(env.PINATA_JWT) })
  assert.equal(failed.status, 502)
  assert.doesNotMatch(await failed.text(), /test-only/)
})
