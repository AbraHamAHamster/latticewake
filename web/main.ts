import {
  createIcons, Terminal, BookOpen, Fingerprint, UsersRound, Binary, Cpu, PenLine, UserRound,
  Wallet, Download, FileUp, FileDown, Copy, RotateCcw, LockKeyhole, Menu, X,
} from 'lucide'
import {
  approve, assemble, createDraft, createSigner, fingerprint, inspectProof, MAX_FILE,
  roles, type Proof, type Signer, type Draft,
} from '../src/protocol.ts'

createIcons({ icons: {
  Terminal, BookOpen, Fingerprint, UsersRound, Binary, Cpu, PenLine, UserRound,
  Wallet, Download, FileUp, FileDown, Copy, RotateCcw, LockKeyhole, Menu, X,
} })

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const put = (id: string, value: string) => { el(id).textContent = value }
const menu = document.querySelector<HTMLButtonElement>('.menu')!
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
const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('nav a'))
function highlight() {
  const active = links.filter(a => el(a.hash.slice(1)).getBoundingClientRect().top <= 140).at(-1)
  const bottom = window.scrollY + innerHeight >= document.documentElement.scrollHeight - 3
  for (const a of links) {
    if (a === (bottom ? links.at(-1) : active)) a.setAttribute('aria-current', 'location')
    else a.removeAttribute('aria-current')
  }
}
window.addEventListener('scroll', highlight, { passive: true })
window.addEventListener('resize', highlight)
highlight()

const input = el<HTMLInputElement>('amount')
const file = el<HTMLInputElement>('proof-file')
const trim = (s: string) => s.slice(0, 6) + '…' + s.slice(-6)
let sender: Signer, payer: Signer, draft: Draft
let original: Proof | undefined
let displayed: Proof | undefined
let importing = false
let generation = 0

function status(id: string, label: string, valid?: boolean) {
  put(id, label)
  el(id).dataset.status = valid === undefined ? '' : valid ? 'valid' : 'invalid'
}

function reset() {
  generation++
  original = displayed = undefined
  el('tools').hidden = true
  el('evidence').replaceChildren()
  document.querySelector<HTMLDetailsElement>('.inspect')!.open = false
  put('problem', '')
  put('report', importing ? 'Select a file to check its contents. Verification does not submit a transaction.' :
    'The lab checks ML-DSA-44 and Ed25519 signatures for each signer. No funds move here.')
  status('verdict', 'Ready')
  for (const role of roles) {
    status(role + '-status', 'Pending')
    put(role + '-key', importing ? 'No key loaded' : trim(fingerprint(draft[role])))
  }
}

function newKeys() {
  if (sender && payer) {
    for (const key of [sender, payer]) {
      key.pqSecret.fill(0)
      key.edSecret.fill(0)
    }
  }
  sender = createSigner()
  payer = createSigner()
  draft = createDraft(sender.identity, payer.identity, 250_000_000)
  for (const role of roles) put(role + '-addr', trim(draft[role].address))
  put('recipient-addr', trim(draft.recipient))
  reset()
}

function mode(verify: boolean) {
  importing = verify
  el('composer').hidden = verify
  el('importer').hidden = !verify
  el('sign-mode').setAttribute('aria-pressed', String(!verify))
  el('verify-mode').setAttribute('aria-pressed', String(verify))
  file.value = ''
  put('file-name', 'Choose JSON file')
  reset()
}

function render(proof: Proof, altered = false) {
  const result = inspectProof(proof)
  displayed = result.proof
  status('verdict', result.valid ? 'Verified' : 'Rejected', result.valid)
  for (const role of roles) {
    const entry = result[role]
    status(role + '-status', entry.valid ? 'Verified' : !entry.pq ? 'ML-DSA failed' : 'Ed25519 failed', entry.valid)
    put(role + '-key', trim(fingerprint(proof[role])))
  }
  const total = proof.lamports / 1_000_000_000
  const amount = total.toFixed(9).replace(/\.?0+$/, '') + ' test SOL'
  put('report', result.valid
    ? 'Both parties signed the same transfer of ' + amount + '. All four signatures passed. No funds moved.'
    : altered
      ? 'One digit in the fee payer’s ML-DSA-44 signature changed. The sender still passes, but the transfer is blocked.'
      : 'At least one signature failed. This proof cannot authorize the transfer.')
  el('tools').hidden = false
  el('tamper').hidden = !result.valid && !altered
  el('tamper').setAttribute('aria-pressed', String(altered))
  put('tamper', altered ? 'Restore signature' : 'Alter fee signature')
  el('evidence').replaceChildren()
  const fields = [
    ['Message SHA-256', result.digest],
    ['Message size', result.messageSize + ' bytes'],
    ['Amount', proof.lamports.toLocaleString('en-US') + ' lamports'],
    ['Recipient', proof.recipient], ['Nonce', proof.nonce],
  ]
  for (const role of roles) {
    const label = role === 'sender' ? 'Sender' : 'Fee payer'
    fields.push([label, proof[role].address], [label + ' · ML-DSA-44 public key SHA-256', fingerprint(proof[role])],
      [label + ' checks', 'ML-DSA-44 ' + (result[role].pq ? 'valid' : 'invalid') + ' / Ed25519 ' + (result[role].ed ? 'valid' : 'invalid')])
  }
  for (const [key, value] of fields) {
    const term = document.createElement('dt')
    const description = document.createElement('dd')
    term.textContent = key
    description.textContent = value
    el('evidence').append(term, description)
  }
}

function parseAmount(raw: string) {
  const value = raw.trim()
  if (!/^(?:0|1)?(?:\.\d{1,9})?$/.test(value) || !value) return 0
  const [whole, part = ''] = value.split('.')
  return Number(whole + part.padEnd(9, '0'))
}

el('composer').onsubmit = e => {
  e.preventDefault()
  reset()
  const lamports = parseAmount(input.value)
  if (!lamports || lamports > 1_000_000_000) {
    put('problem', 'Enter a value from 0.000000001 to 1 SOL with up to nine decimal places.')
    input.focus()
    return
  }
  try {
    const transfer = createDraft(sender.identity, payer.identity, lamports, draft.recipient)
    original = assemble(transfer, approve(transfer, 'sender', sender), approve(transfer, 'feePayer', payer))
    render(original)
  } catch {
    put('problem', 'Unable to sign this transfer. Generate new keys and try again.')
  }
}
input.oninput = reset
el('refresh').onclick = newKeys
el('verify-mode').onclick = () => mode(true)
el('sign-mode').onclick = () => mode(false)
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
  const content = JSON.stringify(displayed, null, 2)
  const blob = new Blob([content], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = el('verdict').dataset.status === 'valid' ? 'proof.json' : 'rejected-proof.json'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

file.onchange = async () => {
  const chosen = file.files?.[0]
  if (!chosen) return
  reset()
  const request = generation
  put('file-name', chosen.name)
  try {
    if (chosen.size > MAX_FILE) throw new Error()
    const data = JSON.parse(await chosen.text())
    if (generation !== request) return
    render(data)
    original = data
  } catch {
    if (generation !== request) return
    status('verdict', 'Rejected', false)
    put('report', 'Invalid file. Choose an unmodified Latticewake JSON proof up to 24 KiB.')
  }
}

el('copy').onclick = async () => {
  const label = el('copy').querySelector('span')!
  try {
    await navigator.clipboard.writeText(el('commands').textContent!)
    label.textContent = 'Copied'
  } catch {
    const range = document.createRange()
    range.selectNodeContents(el('commands'))
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
    label.textContent = 'Selected'
  }
  setTimeout(() => { label.textContent = 'Copy' }, 2000)
}

try { newKeys() } catch {
  put('problem', 'This browser could not generate signing keys. Use a current browser with secure randomness enabled.')
  el<HTMLButtonElement>('sign').disabled = true
}
