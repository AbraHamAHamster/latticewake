import { mountMotion } from './motion.ts'
import { PROOF_VERSION, verifyReceipt } from '../src/approvals.ts'
import {
  createIcons, createElement, History, PenLine, UserRound, Wallet, Download, FileUp, Copy,
  RefreshCw, LockKeyhole, Menu, X, Sun, Moon, Clock3, Check, CircleCheck, CircleX,
  Terminal, ChevronRight, Coins, Info, Star, ChartLine, ChartCandlestick, ArrowDownUp, ChevronDown, ShieldCheck, Search, Settings2, Rocket, Fingerprint, BookOpen, Pause, Play,
} from 'lucide'
import {
  approve, assemble, createDraft, createSigner, fingerprint, inspectProof, MAX_FILE,
  roles, type Proof, type Signer, type Draft,
} from '../src/protocol.ts'

createIcons({ icons: {
  History, PenLine, UserRound, Wallet, Download, FileUp, Copy, RefreshCw, LockKeyhole,
  Menu, X, Sun, Moon, Clock3, Check, CircleCheck, CircleX, Terminal, Coins, Info, Star, ChartLine, ChartCandlestick, ArrowDownUp, ChevronDown, ShieldCheck, Search, Settings2, Rocket, Fingerprint, BookOpen, Pause, Play,
} })

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const put = (id: string, value: string) => { el(id).textContent = value }
const select = <T extends HTMLElement = HTMLElement>(selector: string) =>
  Array.from(document.querySelectorAll<T>(selector))
const short = (s: string) => s.slice(0, 6) + '…' + s.slice(-6)
const formatAmount = (lamports: number) => (lamports / 1e9).toFixed(9).replace(/\.?0+$/, '')
const input = el<HTMLInputElement>('amount')
const file = el<HTMLInputElement>('proof-file')
const menu = document.querySelector<HTMLButtonElement>('.menu')!

let toastTimeout: ReturnType<typeof setTimeout>
function toast(message: string) {
  clearTimeout(toastTimeout)
  put('toast', message)
  toastTimeout = setTimeout(() => put('toast', ''), 2000)
}

function setTheme(light: boolean) {
  document.documentElement.dataset.theme = light ? 'light' : 'dark'
  const name = light ? 'Use dark theme' : 'Use light theme'
  el('theme').setAttribute('aria-label', name)
  el('theme').title = name
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', light ? '#f6f8f7' : '#090b0b')
}
setTheme(document.documentElement.dataset.theme === 'light')
el('theme').onclick = () => {
  setTheme(document.documentElement.dataset.theme !== 'light')
  try { localStorage.setItem('latticewake-theme', document.documentElement.dataset.theme!) } catch { /* storage is optional */ }
}

function toggleMenu(open: boolean) {
  menu.setAttribute('aria-expanded', String(open))
  el('nav').classList.toggle('open', open)
}
menu.onclick = () => toggleMenu(!el('nav').classList.contains('open'))
document.addEventListener('click', e => { if (!menu.contains(e.target as Node)) toggleMenu(false) })
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && el('nav').classList.contains('open')) {
    toggleMenu(false)
    menu.focus()
  }
})
const dialog = (id: string) => el<HTMLDialogElement>(id + '-dialog')
for (const modal of select<HTMLDialogElement>('dialog')) {
  modal.querySelector<HTMLButtonElement>('.close')!.onclick = () => modal.close()
  modal.onclick = e => {
    if (e.target !== modal) return
    const r = modal.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close()
  }
}

function route() {
  const target = window.location.hash.slice(1)
  const page = target === 'run' ? 'protocol' :
    ['swap','explore','launchpad','protocol','faq'].includes(target) ? target : 'lab'
  const mainnet = ['swap','explore','launchpad'].includes(page)
  el('markets').hidden = page !== 'swap' && page !== 'explore'
  document.body.dataset.page = page
  for (const modal of select<HTMLDialogElement>('dialog[open]')) modal.close()
  for (const panel of select('.page')) panel.hidden = panel.id !== page
  for (const link of select<HTMLAnchorElement>('nav a, .foot-links a[href^="#"]')) {
    if (link.hash === '#' + page) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  toggleMenu(false)
  el('network').classList.toggle('mainnet', mainnet)
  put('network-label', mainnet ? 'Mainnet' : 'Sandbox')
  document.title = 'Latticewake — ' + (page === 'faq' ? 'FAQ' : el(page + '-title').textContent)
  if (target || document.documentElement.scrollTop) {
    const section = el(target === 'run' ? 'run' : 'content')
    section.focus({ preventScroll: true })
    if (target === 'run') section.scrollIntoView?.({ block: 'start' })
    else document.documentElement.scrollTop = 0
  }
}
window.addEventListener('hashchange', route)
route()

// The colored account marks are visual cues only. Copy always returns the full public address.
function avatar(id: string, address: string, [base, light, dark]: string[]) {
  const rotate = (address.charCodeAt(0) * 13 + address.charCodeAt(1)) % 360
  el(id + '-avatar').innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" fill="${base}"/>
    <g transform="rotate(${rotate} 16 16)">
      <path d="M-8 19 9-4l12 15L5 33Z" fill="${light}"/>
      <path d="M5 35 29 0l12 17-22 23Z" fill="${dark}"/>
      <path d="M11 27 29 0l5 6-8 14Z" fill="${light}" opacity=".64"/>
    </g>
  </svg>`
}
async function copyText(text: string, fallback: HTMLElement) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    fallback.textContent = text
    const range = document.createRange()
    range.selectNodeContents(fallback)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    return false
  }
}
el('copy').onclick = async () => {
  const label = el('copy').querySelector('span')!
  const ok = await copyText(el('commands').textContent!, el('commands'))
  label.textContent = ok ? 'Copied' : 'Selected'
  setTimeout(() => { label.textContent = 'Copy' }, 1800)
}
for (const button of select<HTMLButtonElement>('[data-address]')) {
  button.onclick = async () => {
    const address = button.title
    const code = button.querySelector('code')!
    const ok = await copyText(address, code)
    if (!ok) {
      toast('Address selected. Copy it manually.')
      setTimeout(() => { if (code.textContent === address) code.textContent = short(address) }, 6500)
      return
    }
    button.classList.add('copied')
    toast('Address copied')
    setTimeout(() => button.classList.remove('copied'), 1600)
  }
}

let sender: Signer, payer: Signer, draft: Draft
let original: Proof | undefined
let displayed: Proof | undefined
let importing = false
let generation = 0

function status(label: string, description: string, valid?: boolean) {
  put('verdict', label)
  put('report', description)
  if (valid === undefined) delete el('results').dataset.result
  else {
    el('results').dataset.result = valid ? 'valid' : 'invalid'
    if (document.documentElement.dataset.motion === 'playing') {
      el('results').querySelector('.art')?.animate?.(
        [{ opacity:.65,transform:'scale(.91)' },{opacity:1,transform:'scale(1.035)',offset:.6},{transform:'scale(1)'}],
        { duration:480,easing:'ease-out' })
    }
  }
}

function reset() {
  generation++
  original = displayed = undefined
  el('tools').hidden = true
  el('evidence').replaceChildren()
  input.removeAttribute('aria-invalid')
  put('problem', '')
  put('count', '0 of 2 verified')
  for (const segment of select('.segments b')) segment.classList.remove('on')
  for (const role of roles) {
    const state = el(role + '-status')
    state.textContent = 'Pending'
    delete state.parentElement!.dataset.state
  }
  if (importing) status('Awaiting proof', 'Choose a file to verify both signatures.')
  else status('Awaiting signatures', 'Sign a transfer to check both signatures.')
}

function newKeys() {
  const nextSender = createSigner()
  const nextPayer = createSigner()
  const nextDraft = createDraft(nextSender.identity, nextPayer.identity, 250_000_000)
  if (sender && payer) {
    for (const key of [sender, payer]) {
      key.pqSecret.fill(0)
      key.edSecret.fill(0)
    }
  }
  sender = nextSender
  payer = nextPayer
  draft = nextDraft
  for (const id of ['sender', 'recipient', 'feePayer'] as const) {
    const address = id === 'recipient' ? draft.recipient : draft[id].address
    put(id + '-addr', short(address))
    el(id + '-addr').parentElement!.title = address
  }
  avatar('sender', draft.sender.address, ['#39bd8e', '#a8ffe0', '#10735a'])
  avatar('recipient', draft.recipient, ['#818e8b', '#e9efec', '#46534f'])
  avatar('feePayer', draft.feePayer.address, ['#28695a', '#6fceb1', '#143d33'])
  el<HTMLButtonElement>('sign').disabled = false
  reset()
}
function generateKeys(announce = false) {
  try {
    newKeys()
    if (announce) {
      if (document.documentElement.dataset.motion === 'playing') {
        for (const avatar of select('.avatar svg')) {
          avatar.animate?.([{opacity:0,transform:'rotate(-55deg) scale(.7)'},{opacity:1,transform:'none'}],{duration:330,easing:'ease-out'})
        }
      }
      toast('New test keys generated')
    }
  } catch {
    reset()
    put('problem', 'Key generation failed. Use a current browser with secure randomness enabled.')
    el<HTMLButtonElement>('sign').disabled = true
  }
}

function mode(verify: boolean) {
  importing = verify
  el('composer').hidden = verify
  el('importer').hidden = !verify
  el('refresh').hidden = verify
  el('sign-mode').setAttribute('aria-pressed', String(!verify))
  el('verify-mode').setAttribute('aria-pressed', String(verify))
  file.value = ''
  put('file-name', 'Drop a proof here')
  reset()
}
el('refresh').onclick = () => generateKeys(true)
el('verify-mode').onclick = () => { if (!importing) mode(true) }
el('sign-mode').onclick = () => { if (importing) mode(false) }

// Keep public proofs in this document only. Never store signing keys or uploaded files.
type Entry = { proof: Proof; time: string; valid: boolean; origin: 'Signed' | 'Imported' }
const history: Entry[] = []
function remember(proof: Proof, valid: boolean) {
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  history.unshift({ proof, time, valid, origin: importing ? 'Imported' : 'Signed' })
  if (history.length > 10) history.pop()
}

function refreshHistory() {
  const target = el('history-list')
  target.replaceChildren()
  el('empty-history').hidden = history.length !== 0
  el<HTMLButtonElement>('clear').disabled = history.length === 0
  for (const entry of history) {
    const item = document.createElement('button')
    item.className = 'history-item'
    const info = document.createElement('span')
    const amount = document.createElement('strong')
    amount.textContent = formatAmount(entry.proof.lamports) + ' SOL'
    const meta = document.createElement('small')
    meta.textContent = entry.origin + ' · ' + entry.time + ' · ' + short(entry.proof.recipient)
    info.append(amount, meta)
    const tag = document.createElement('span')
    tag.className = entry.valid ? 'valid' : 'invalid'
    tag.textContent = entry.valid ? 'Verified' : 'Rejected'
    tag.append(createElement(ChevronRight))
    item.append(info, tag)
    item.onclick = () => {
      dialog('history').close()
      mode(true)
      put('file-name', 'Saved proof · ' + entry.time)
      original = entry.proof
      render(entry.proof)
      revealResult()
    }
    target.append(item)
  }
}
el('history').onclick = () => {
  refreshHistory()
  dialog('history').showModal()
}
el('clear').onclick = () => {
  history.length = 0
  refreshHistory()
  dialog('history').querySelector<HTMLButtonElement>('.close')!.focus()
}
el('inspect').onclick = () => dialog('details').showModal()

function revealResult() {
  if (window.matchMedia?.('(max-width: 820px)').matches && !el('lab').hidden) {
    el('results').focus({ preventScroll: true })
    el('results').scrollIntoView?.({ block: 'nearest' })
  }
}

function render(proof: Proof, altered = false) {
  const result = inspectProof(proof)
  displayed = result.proof
  const segments = select('.segments b')
  let count = 0
  for (const [i, role] of roles.entries()) {
    const entry = result[role]
    const state = el(role + '-status')
    state.parentElement!.dataset.state = entry.valid ? 'valid' : 'invalid'
    state.textContent = entry.valid ? 'Verified' : !entry.pq ? 'ML-DSA failed' : 'Ed25519 failed'
    segments[i].classList.toggle('on', entry.valid)
    if (entry.valid) count++
  }
  put('count', count + ' of 2 verified')
  const amount = formatAmount(proof.lamports) + ' test SOL'
  if (result.valid) status('Verified', 'Both parties approved ' + amount + '. No funds moved.', true)
  else if (altered) status('Rejected', 'The fee payer’s signature changed. The sender still passes.', false)
  else status('Rejected', 'One or more signatures failed verification.', false)

  el('tools').hidden = false
  el('tamper').hidden = !result.valid && !altered
  el('tamper').setAttribute('aria-pressed', String(altered))
  put('tamper', altered ? 'Restore signature' : 'Alter fee signature')
  const fields = [
    ['Amount', proof.lamports.toLocaleString('en-US') + ' lamports'],
    ['Recipient', proof.recipient], ['Message SHA-256', result.digest],
    ['Message size', result.messageSize + ' bytes'], ['Nonce', proof.nonce],
  ]
  for (const role of roles) {
    const label = role === 'sender' ? 'Sender' : 'Fee payer'
    fields.push([label, proof[role].address], [label + ' · ML-DSA-44 public key SHA-256', fingerprint(proof[role])],
      [label + ' checks', 'ML-DSA-44 ' + (result[role].pq ? 'valid' : 'invalid') + ' / Ed25519 ' + (result[role].ed ? 'valid' : 'invalid')])
  }
  el('evidence').replaceChildren()
  for (const [key, value] of fields) {
    const term = document.createElement('dt')
    const description = document.createElement('dd')
    term.textContent = key
    description.textContent = value
    el('evidence').append(term, description)
  }
  return result.valid
}

function parseAmount(raw: string) {
  const value = raw.trim()
  if (!/^(?:0|1)?(?:\.\d{1,9})?$/.test(value) || !value) return 0
  const [whole, part = ''] = value.split('.')
  return Number(whole + part.padEnd(9, '0'))
}
const presets = select<HTMLButtonElement>('[data-amount]')
function amountChanged() {
  reset()
  const amount = parseAmount(input.value)
  for (const button of presets) {
    button.setAttribute('aria-pressed', String(parseAmount(button.dataset.amount!) === amount))
  }
  input.dataset.length = input.value.length > 9 ? 'long' : input.value.length > 6 ? 'medium' : 'short'
}
input.oninput = amountChanged
for (const button of presets) button.onclick = () => {
  input.value = button.dataset.amount!
  amountChanged()
}

el('composer').onsubmit = e => {
  e.preventDefault()
  reset()
  const lamports = parseAmount(input.value)
  if (!lamports || lamports > 1_000_000_000) {
    input.setAttribute('aria-invalid', 'true')
    put('problem', 'Enter a value from 0.000000001 to 1 SOL with up to nine decimal places.')
    input.focus()
    return
  }
  try {
    const transfer = createDraft(sender.identity, payer.identity, lamports, draft.recipient)
    original = assemble(transfer, approve(transfer, 'sender', sender), approve(transfer, 'feePayer', payer))
    const valid = render(original)
    remember(original, valid)
    revealResult()
  } catch {
    reset()
    put('problem', 'Could not sign. Generate new keys and try again.')
  }
}

el('tamper').onclick = () => {
  if (!original) return
  const altered = el('tamper').getAttribute('aria-pressed') !== 'true'
  const next = structuredClone(original)
  const hex = next.feePayer.signature
  if (altered) next.feePayer.signature = (hex[0] === '0' ? '1' : '0') + hex.slice(1)
  render(next, altered)
}
el('download').onclick = () => {
  if (!displayed) return
  const blob = new Blob([JSON.stringify(displayed, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = el('results').dataset.result === 'valid' ? 'proof.json' : 'rejected-proof.json'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

async function verifyFile(chosen?: File) {
  if (!chosen || !importing) return
  reset()
  const request = generation
  put('file-name', chosen.name)
  try {
    if (chosen.size > MAX_FILE) throw new Error()
    const data = JSON.parse(await chosen.text())
    if (generation !== request) return
    if (data?.version === PROOF_VERSION) {
      const checked = verifyReceipt(data)
      for (const role of roles) {
        put(role + '-status', 'Verified')
        el(role + '-status').parentElement!.dataset.state = 'valid'
      }
      for (const segment of select('.segments b')) segment.classList.add('on')
      put('count','2 of 2 verified')
      status('Verified', 'Both local approvals and the Solana signatures match this ' + checked.action + '. Wallet ' + short(checked.owner) + '.', true)
      const link = document.createElement('a')
      link.href = 'https://explorer.solana.com/tx/' + checked.signature
      link.target = '_blank'
      link.rel = 'noreferrer'
      link.textContent = ' Check settlement on Explorer'
      el('report').append(link)
      revealResult()
      return
    }
    const valid = render(data)
    original = data
    remember(data, valid)
  } catch {
    if (generation !== request) return
    status('Rejected', 'Invalid file. Choose a Latticewake JSON proof up to 24 KiB.', false)
  }
  revealResult()
}
file.onchange = () => {
  void verifyFile(file.files?.[0])
  file.value = ''
}
const zone = document.querySelector<HTMLLabelElement>('.dropzone')!
zone.ondragover = e => { e.preventDefault(); zone.classList.add('dragging') }
zone.ondragleave = () => zone.classList.remove('dragging')
zone.ondrop = e => {
  e.preventDefault()
  zone.classList.remove('dragging')
  void verifyFile(e.dataTransfer?.files[0])
}
generateKeys()
mountMotion()
