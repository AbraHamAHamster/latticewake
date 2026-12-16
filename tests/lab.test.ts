import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { JSDOM } from 'jsdom'
import { Sandbox } from '../src/sandbox.ts'
import { inspectProof } from '../src/protocol.ts'

test('both GitHub links go directly to the public source repository', async () => {
  const dom = new JSDOM(await readFile('web/index.html', 'utf8'))
  const links = dom.window.document.querySelectorAll<HTMLAnchorElement>('a[data-github]')
  assert.equal(links.length, 2)
  for (const link of links) assert.equal(link.href, 'https://github.com/AbraHamAHamster/latticewake')
  dom.window.close()
})

// Exercise the form, export, edits and file-import paths with the same TS as the site.
test('signing lab creates portable receipts and rejects altered signatures', async () => {
  const dom = new JSDOM(await readFile('web/index.html', 'utf8'), { url: 'https://example.test/' })
  const { window } = dom
  const { document } = window
  Object.assign(globalThis, { window, document, innerHeight: 850, MutationObserver: window.MutationObserver })
  const byId = (id: string) => document.getElementById(id)!
  const click = (id: string) => byId(id).click()
  const text = (id: string) => byId(id).textContent
  let blob: Blob | undefined
  window.HTMLAnchorElement.prototype.click = () => {}
  URL.createObjectURL = value => { blob = value as Blob; return 'blob:demo' }
  await import(process.env.LAB_BUNDLE || '../web/main.ts')
  assert.equal(document.querySelectorAll('i[data-lucide]').length, 0)
  assert.equal(text('verdict'), 'Ready')
  const field = byId('amount') as HTMLInputElement
  field.value = '1.000000001'
  click('sign')
  assert.match(text('problem')!, /Enter a value/)
  field.value = '0.002000019'
  click('sign')
  assert.equal(text('verdict'), 'Verified')
  click('download')
  const raw = await blob!.text()
  const proof = JSON.parse(raw)
  assert.ok(inspectProof(proof).valid)
  const receipt = new Sandbox(proof.sender, proof.feePayer).submit(proof)
  assert.equal(receipt.after.recipient - receipt.before.recipient, 2_000_019n)
  click('tamper')
  assert.equal(text('sender-status'), 'Verified')
  assert.equal(text('feePayer-status'), 'ML-DSA failed')
  assert.equal(text('verdict'), 'Rejected')
  click('download')
  const bad = await blob!.text()
  assert.equal(inspectProof(JSON.parse(bad)).valid, false)
  click('tamper')
  assert.equal(text('verdict'), 'Verified')
  const account = text('sender-addr')
  click('refresh')
  assert.notEqual(account, text('sender-addr'))
  assert.equal(byId('tools').hidden, true)
  click('verify-mode')
  const file = byId('proof-file') as HTMLInputElement
  async function load(contents: string) {
    const input = { name: 'proof.json', size: contents.length, text: async () => contents }
    Object.defineProperty(file, 'files', { value: [input], configurable: true })
    file.dispatchEvent(new window.Event('change'))
    await new Promise(resolve => setImmediate(resolve))
  }
  await load(raw)
  assert.equal(text('verdict'), 'Verified')
  await load(bad)
  assert.equal(text('verdict'), 'Rejected')
  await load('oops')
  assert.equal(text('verdict'), 'Rejected')
  assert.equal(byId('tools').hidden, true)
  await load(' '.repeat(24577))
  assert.match(text('report')!, /Invalid file/)
  click('sign-mode')
  field.value = '1'
  click('sign')
  assert.match(text('report')!, /1 test SOL/)
  field.value = '0.01'
  field.dispatchEvent(new window.Event('input'))
  assert.equal(byId('tools').hidden, true)
  window.close()
})
