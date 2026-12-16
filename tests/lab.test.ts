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
  const dom = new JSDOM(await readFile('web/index.html', 'utf8'), { url: 'https://example.test/#lab' })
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
  assert.equal(text('verdict'), 'Awaiting signatures')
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

test('lab controls, document navigation and session-only history', async () => {
  const dom = new JSDOM(await readFile('web/index.html', 'utf8'), { url: 'https://example.test/#lab' })
  const { window } = dom
  const { document } = window
  const byId = (id: string) => document.getElementById(id)!
  const click = (id: string) => byId(id).click()
  const amount = byId('amount') as HTMLInputElement
  let clipboard = ''
  Object.assign(globalThis, { window, document, localStorage: window.localStorage, MutationObserver: window.MutationObserver })
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true, value: { writeText: async (value: string) => { clipboard = value } },
  })
  // jsdom lacks the native dialog top layer. Exercise the open/close handlers
  // with the same reflected open state as HTMLDialogElement.
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
  window.HTMLDialogElement.prototype.close = function () { this.open = false }
  const next = () => new Promise(resolve => setImmediate(resolve))
  const changeRoute = (hash: string) => {
    window.history.replaceState({}, '', '#' + hash)
    window.dispatchEvent(new window.Event('hashchange'))
  }
  await import((process.env.LAB_BUNDLE || '../web/main.ts') + '?controls')
  assert.equal(document.querySelectorAll('i[data-lucide]').length, 0)
  click('history')
  assert.equal(byId('empty-history').hidden, false)
  document.querySelector<HTMLButtonElement>('#history-dialog .close')!.click()
  const sender = document.querySelector<HTMLButtonElement>('[data-address="sender"]')!
  sender.click()
  await next()
  assert.equal(clipboard, sender.title)
  assert.match(clipboard, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
  click('theme')
  assert.equal(document.documentElement.dataset.theme, 'light')
  click('theme')
  assert.equal(window.localStorage.getItem('latticewake-theme'), 'dark')
  assert.equal(window.localStorage.length, 1)
  for (const preset of document.querySelectorAll<HTMLButtonElement>('[data-amount]')) {
    preset.click()
    assert.equal(preset.dataset.amount, amount.value)
    assert.equal(preset.getAttribute('aria-pressed'), 'true')
    assert.equal(document.querySelectorAll('[data-amount][aria-pressed=true]').length, 1)
  }
  for (let i = 1; i <= 11; i++) {
    amount.value = (i / 100).toString()
    amount.dispatchEvent(new window.Event('input'))
    assert.equal(byId('tools').hidden, true)
    assert.equal(byId('count').textContent, '0 of 2 verified')
    click('sign')
    assert.equal(byId('count').textContent, '2 of 2 verified')
    assert.equal(byId('results').dataset.result, 'valid')
  }
  click('tamper')
  assert.equal(byId('count').textContent, '1 of 2 verified')
  assert.equal(byId('results').dataset.result, 'invalid')
  click('inspect')
  assert.equal(byId('details-dialog').hasAttribute('open'), true)
  assert.match(byId('evidence').textContent!, /ML-DSA-44 invalid/)
  document.querySelector<HTMLButtonElement>('#details-dialog .close')!.click()
  click('history')
  const recent = document.querySelectorAll<HTMLButtonElement>('.history-item')
  assert.equal(recent.length, 10)
  assert.match(recent[0].textContent!, /0.11 SOL/)
  recent[0].click()
  assert.equal(byId('verdict').textContent, 'Verified')
  assert.equal(byId('composer').hidden, true)
  assert.equal(byId('importer').hidden, false)
  assert.equal(window.sessionStorage.length, 0)
  assert.equal(window.localStorage.length, 1)
  click('history')
  click('clear')
  assert.equal(byId('history-list').childElementCount, 0)
  assert.equal(byId('empty-history').hidden, false)
  changeRoute('run')
  assert.equal(byId('history-dialog').hasAttribute('open'), false)
  assert.equal(byId('protocol').hidden, false)
  assert.equal(byId('lab').hidden, true)
  click('copy')
  await next()
  assert.match(clipboard, /npm run demo/)
  changeRoute('faq')
  assert.equal(document.querySelector('footer [aria-current]')!.getAttribute('href'), '#faq')
  changeRoute('overview')
  assert.equal(byId('lab').hidden, false)
  assert.equal(byId('verdict').textContent, 'Verified')
  const zone = document.querySelector('.dropzone')!
  const drop = new window.Event('drop', { bubbles: true, cancelable: true })
  let finish!: (data: string) => void
  const pending = new Promise<string>(resolve => { finish = resolve })
  const upload = { name: 'late.json', size: 10, text: () => pending }
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [upload] } })
  zone.dispatchEvent(drop)
  assert.equal(byId('file-name').textContent, 'late.json')
  click('sign-mode')
  finish('invalid')
  await next()
  assert.equal(byId('verdict').textContent, 'Awaiting signatures')
  assert.equal(byId('composer').hidden, false)
  window.close()
})
