import { saveApproval } from './download.ts'
import { verifyReceipt, type Receipt as SignedProof } from '../src/approvals.ts'
import { address } from '@solana/kit'
import { getWallets } from '@wallet-standard/app'
import type { Wallet, WalletAccount } from '@wallet-standard/base'
import type { StandardConnectFeature, StandardDisconnectFeature, StandardEventsFeature } from '@wallet-standard/features'
import type { SolanaSignTransactionFeature, SolanaSignMessageFeature } from '@solana/wallet-standard-features'
import { bytesToHex } from '@noble/hashes/utils.js'
import { checkFresh, checkStatus, simulate, send, verifyWalletResult } from '../src/pump.ts'
import { details, imageType, ipfsUrl, loadMetadata, metadata, MAX_IMAGE, pinApproval, pinataGateway } from '../src/metadata.ts'

type Features = StandardConnectFeature & SolanaSignTransactionFeature &
  Partial<StandardDisconnectFeature & StandardEventsFeature & SolanaSignMessageFeature>
type Connection = { wallet: Wallet; features: Features; account: WalletAccount }
type Receipt = { signature: string; mint: string }
const chain = 'solana:mainnet'
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const input = (id: string) => el<HTMLInputElement>(id)
const button = (id: string) => el<HTMLButtonElement>(id)
const link = (id: string) => el<HTMLAnchorElement>(id)
const set = (id: string, text: string) => { el(id).textContent = text }
const short = (id: string) => id.slice(0, 5) + '…' + id.slice(-5)
const errorText = (error: unknown) => error instanceof Error ? error.message.slice(0, 240) : 'Unable to complete this step.'
const image = el<HTMLImageElement>('preview-image')
const picker = el<HTMLDialogElement>('wallet-dialog')
const ack = input('accept-mainnet')
const pendingKey = 'latticewake-pending-launch'

let connected: Connection | undefined
export const walletConnection = () => connected
const walletChanged = (error = '') => window.dispatchEvent(new window.CustomEvent('wallet-change', {detail:error}))
let launchProof: SignedProof | undefined
let stopEvents: (() => void) | undefined
let loaded: Awaited<ReturnType<typeof loadMetadata>> | undefined
let review: Awaited<ReturnType<typeof simulate>> | undefined
let receipt: Receipt | undefined
let direct = false
let busy = false
let submitted = false
let version = 0
let objectUrl: string | undefined

function message(text: string, warn = false) {
  el('launch-note').classList.toggle('warn', warn)
  set('launch-note', text)
}

function controls() {
  const locked = busy || submitted || !!review
  const verified = !!review || !!launchProof
  el('launch-check').classList.toggle('verified', verified)
  el('launch-check').querySelector('span')!.textContent = verified ? '2 of 2 verified' : 'ML-DSA-44'
  for (const item of document.querySelectorAll<HTMLInputElement>('#launchpad form input, #launchpad textarea, #launchpad form button, #launchpad .tabs button')) {
    item.disabled = locked
  }
  input('coin-file').disabled = locked || !direct
  input('coin-image').disabled = locked || direct
  button('connect').disabled = busy
  button('simulate').hidden = !!review || submitted
  button('simulate').disabled = busy || !loaded
  button('simulate').textContent = loaded && !connected ? 'Connect wallet to review' : 'Review launch'
  el('approval').hidden = !review
  button('launch').hidden = !review
  button('launch').disabled = busy || !review || !ack.checked
  button('cancel-launch').hidden = !review
  button('cancel-launch').disabled = busy
  ack.disabled = busy
}

function resetReview() {
  review = undefined
  ack.checked = false
  set('mint-address', '')
  set('launch-cost', 'After simulation')
  if (!submitted) {
    message(!loaded ? 'Load public metadata to review a launch.' :
      connected ? 'Simulate on mainnet before approving. No transaction is sent during review.' :
        'Connect a wallet to simulate creation and estimate the total debit.')
  }
  controls()
}

function preview() {
  const drafting = !el('coin-form').hidden
  const name = loaded?.name ?? (drafting ? input('coin-name').value.trim() : '')
  const ticker = loaded?.symbol ?? (drafting ? input('coin-symbol').value.trim().toUpperCase() : '')
  const desc = loaded?.description ?? (drafting ? input('coin-description').value.trim() : '')
  set('preview-name', name || 'Your token')
  set('preview-symbol', ticker ? '$' + ticker : 'Ticker')
  set('preview-description', desc)
  el('preview-description').hidden = !desc
  link('public-json').hidden = !loaded
  if (loaded) link('public-json').href = loaded.gateway
  else link('public-json').removeAttribute('href')
  let src = loaded?.image
  if (drafting && !loaded) {
    if (direct) src = objectUrl
    else {
      try { src = ipfsUrl(input('coin-image').value) } catch { /* still typing */ }
    }
  }
  if (src && image.dataset.source !== src) {
    el('image-warning').hidden = true
    image.dataset.source = src
    image.hidden = true
    image.src = src
  } else if (!src) {
    image.hidden = true
    el('image-warning').hidden = true
    delete image.dataset.source
    image.removeAttribute('src')
  }
}
image.onload = () => {
  el('image-warning').hidden = true
  image.hidden = false
}
image.onerror = () => {
  image.hidden = true
  if (image.src.startsWith('https://ipfs.io/ipfs/')) image.src = pinataGateway(image.src)
  else if (image.dataset.source) el('image-warning').hidden = false
}

function edit(pinned: boolean) {
  loaded = undefined
  el('coin-form').hidden = pinned
  el('cid-form').hidden = !pinned
  button('use-cid').setAttribute('aria-pressed', String(pinned))
  button('compose-coin').setAttribute('aria-pressed', String(!pinned))
  set('coin-error', '')
  resetReview()
  preview()
}
button('compose-coin').onclick = () => { if (el('coin-form').hidden) edit(false) }
button('use-cid').onclick = () => { if (el('cid-form').hidden) edit(true) }
for (const field of document.querySelectorAll('#launchpad form input, #launchpad textarea')) {
  field.addEventListener('input', () => {
    if (submitted || busy) return
    set('coin-error', '')
    loaded = undefined
    resetReview()
    preview()
  })
}
input('coin-file').onchange = () => {
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  const selected = input('coin-file').files?.[0]
  objectUrl = selected && selected.size <= MAX_IMAGE ? URL.createObjectURL(selected) : undefined
  preview()
}

function setPinMode(active: boolean) {
  direct = active
  el('image-file-row').hidden = !active
  el('image-cid-row').hidden = active
  input('coin-file').required = active
  set('export-coin', active ? 'Publish to IPFS' : 'Download metadata')
  set('pin-note', active
    ? 'Approve a message to publish this image and JSON to IPFS. A separate transaction creates the token.'
    : 'Next, pin the downloaded JSON and load it in the Use IPFS tab. No wallet needed to prepare a file.')
  controls()
  preview()
}

function disconnect() {
  version++
  stopEvents?.()
  stopEvents = undefined
  connected = undefined
  walletChanged()
  set('wallet-label', 'Connect wallet')
  set('creator', 'Wallet required')
  el('creator').removeAttribute('title')
  setPinMode(false)
  if (!submitted) resetReview()
}

async function connect(wallet: Wallet) {
  picker.close()
  busy = true
  controls()
  const features = wallet.features as unknown as Features
  try {
    const result = await features['standard:connect'].connect()
    const account = result.accounts.find(a => a.chains.includes(chain) && a.features.includes('solana:signTransaction'))
    if (!account) throw new Error('Choose a Solana mainnet account that supports transaction signing.')
    const id = address(account.address)
    disconnect()
    connected = { wallet, account, features }
    walletChanged()
    const current = version
    set('wallet-label', short(id))
    set('creator', short(id))
    el('creator').title = id
    stopEvents = features['standard:events']?.on('change', event => {
      if (version === current && event.accounts && event.accounts[0]?.address !== id) {
        disconnect()
        if (!submitted) message('Wallet account changed. Reconnect to review.', true)
      }
    })
    if (features['solana:signMessage'] && account.features.includes('solana:signMessage')) {
      // Public wallets can always use existing IPFS files, regardless of hosting settings.
      try {
        const response = await fetch('/api/pinata?creator=' + id, { signal: AbortSignal.timeout(4000) })
        const config = await response.json()
        if (version === current && config.enabled === true) setPinMode(true)
      } catch { /* optional hosted pinning unavailable */ }
    }
    if (!submitted && version === current) resetReview()
  } catch (error) {
    message(errorText(error), true)
    walletChanged(errorText(error))
  } finally { busy = false; controls() }
}

function chooseWallet() {
  const target = el('wallet-options')
  target.replaceChildren()
  const add = (name: string, onClick: () => void) => {
    const item = document.createElement('button')
    item.className = 'btn'
    item.textContent = name
    item.onclick = onClick
    target.append(item)
  }
  const note = document.createElement('p')
  if (connected) {
    const old = connected
    note.textContent = old.wallet.name + ' · ' + old.account.address
    target.append(note)
    add('Disconnect wallet', () => {
      picker.close()
      disconnect()
      void old.features['standard:disconnect']?.disconnect().catch(() => {})
    })
  } else {
    const wallets = getWallets().get().filter(wallet => {
      const f = wallet.features as Partial<Features>
      return wallet.chains.includes(chain) && !!f['standard:connect'] &&
        f['solana:signTransaction']?.supportedTransactionVersions.includes('legacy')
    })
    note.textContent = wallets.length
      ? 'Connecting shares your public address. Launching requires separate wallet approval.'
      : 'No compatible wallet detected. Open this site in a Solana wallet browser, or enable a Wallet Standard extension such as Phantom or Solflare and try again.'
    target.append(note)
    for (const wallet of wallets) add(wallet.name, () => void connect(wallet))
    if (!wallets.length) add('Check again', chooseWallet)
  }
  if (!picker.open) picker.showModal()
}
button('connect').onclick = chooseWallet

function focusPreview() {
  if (window.matchMedia?.('(max-width: 820px)').matches && !el('launchpad').hidden) {
    el('launch-review').scrollIntoView({ block: 'start' })
  }
}

el('coin-form').onsubmit = async event => {
  event.preventDefault()
  if (busy || submitted || review) return
  set('coin-error', '')
  try {
    const info = details({
      name: input('coin-name').value.trim(), symbol: input('coin-symbol').value.toUpperCase().trim(),
      description: input('coin-description').value.trim(), website: input('coin-website').value.trim(),
    })
    if (!direct) {
      const record = { ...metadata({ ...info, image: input('coin-image').value.trim() }), showName: true }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }))
      a.download = record.symbol + '-metadata.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1500)
      input('metadata-cid').value = ''
      edit(true)
      set('cid-hint', 'Upload ' + a.download + ' to Pinata as a public file. Paste its CID here to continue.')
      input('metadata-cid').focus()
      return
    }
    const connection = connected
    const signer = connection?.features['solana:signMessage']
    const file = input('coin-file').files?.[0]
    if (!file || file.size > MAX_IMAGE || !connection || !signer) throw new Error('Connect an approved wallet and choose an image up to 2 MiB.')
    busy = true
    controls()
    const bytes = new Uint8Array(await file.arrayBuffer())
    imageType(bytes)
    const time = Date.now()
    const creator = connection.account.address
    const approval = pinApproval(window.location.origin, creator, time, info, bytes)
    const [signature] = await signer.signMessage({ account: connection.account, message: approval })
    if (connection !== connected || el('launchpad').hidden) throw new Error('Upload cancelled.')
    const body = new FormData()
    body.append('metadata', JSON.stringify(info))
    body.append('image', file)
    const response = await fetch('/api/pinata', {
      method: 'POST', body, headers: {
        'X-Creator': creator, 'X-Issued': String(time), 'X-Approval': bytesToHex(signature.signature),
      }, signal: AbortSignal.timeout(70000),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || 'Upload failed.')
    const uri = ipfsUrl(data.uri)
    input('metadata-cid').value = uri
    edit(true)
    loaded = { ...metadata(data), uri, gateway: pinataGateway(uri) }
    set('cid-hint', 'Pinata published both files. Check the metadata before reviewing the launch.')
    resetReview()
    preview()
    focusPreview()
  } catch (error) { set('coin-error', errorText(error)) }
  finally { busy = false; controls() }
}

el('cid-form').onsubmit = async event => {
  event.preventDefault()
  if (busy || submitted || review) return
  set('coin-error', '')
  busy = true
  controls()
  set('load-coin', 'Loading…')
  loaded = undefined
  preview()
  try {
    loaded = await loadMetadata(input('metadata-cid').value)
    preview()
    focusPreview()
  } catch (error) { set('coin-error', errorText(error)) }
  finally {
    busy = false
    set('load-coin', 'Load metadata')
    resetReview()
  }
}

button('simulate').onclick = async () => {
  if (!loaded || busy || submitted) return
  if (!connected) return chooseWallet()
  if (!globalThis.isSecureContext || !globalThis.crypto?.subtle) {
    message('Open the launchpad over HTTPS in a browser that supports Web Crypto.', true)
    return
  }
  const connection = connected
  busy = true
  controls()
  message('Simulating account creation on Solana mainnet…')
  try {
    const simulated = await simulate(loaded, address(connection.account.address))
    if (connection !== connected || el('launchpad').hidden) throw new Error('Review cancelled. Please try again.')
    review = simulated
    set('launch-cost', (simulated.cost / 1e9).toFixed(9).replace(/\.?0+$/, '') + ' SOL')
    set('mint-address', simulated.mint)
    message('Simulation passed. Both local ML-DSA-44 approvals verified. Check rent and fees before signing. No initial buy.')
  } catch (error) { message(errorText(error), true) }
  finally { busy = false; controls() }
}
ack.checked = false
ack.onchange = controls
button('cancel-launch').onclick = resetReview

function recordReceipt(result: Receipt) {
  receipt = result
  submitted = true
  review = undefined
  el('receipt').hidden = false
  set('receipt-mint', result.mint)
  link('explorer').href = 'https://explorer.solana.com/tx/' + result.signature
  link('pump-link').href = 'https://pump.fun/coin/' + result.mint
  link('pump-link').hidden = true
  button('another').hidden = true
  button('proof-launch').hidden = !launchProof
  button('trade-launch').hidden = true
  button('status-check').hidden = false
  try {
    sessionStorage.setItem(pendingKey, JSON.stringify(result))
    if (launchProof) sessionStorage.setItem(pendingKey+'-proof', JSON.stringify(launchProof))
  } catch { /* keep in memory */ }
  controls()
}

let checking = false
async function confirmLaunch(attempts: number) {
  if (!receipt || checking) return
  checking = true
  button('status-check').disabled = true
  message('Confirmation pending. Check Explorer before trying another launch.')
  try {
    for (let i = 0; i < attempts; i++) {
      if (i) await new Promise(resolve => setTimeout(resolve, 2400))
      const state = await checkStatus(receipt.signature)
      if (state === 'pending') continue
      if (state === 'confirmed') {
        message('Confirmed on Solana. Pump.fun may take a moment to index the token.')
        link('pump-link').hidden = false
        button('trade-launch').hidden = false
      } else message('Transaction failed on chain. A network fee may still apply.', true)
      button('another').hidden = false
      button('status-check').hidden = true
      return
    }
    message('Confirmation is still pending. Refresh the status or check Explorer. Nothing will be re-sent.')
  } catch { message('Unable to check confirmation. Check Explorer before retrying.', true) }
  finally {
    checking = false
    button('status-check').disabled = false
    if (!button('status-check').hidden) button('another').hidden = false
  }
}
button('proof-launch').onclick = () => { if (launchProof) saveApproval(launchProof) }
button('trade-launch').onclick = () => {
  if (receipt) window.dispatchEvent(new window.CustomEvent('open-mint', {detail:receipt.mint}))
}
button('status-check').onclick = () => void confirmLaunch(1)
button('another').onclick = () => {
  if (checking || busy) return
  if (link('pump-link').hidden && !button('status-check').hidden &&
      !window.confirm('Confirmation is unknown. The token may exist already. Clear this receipt and start a different launch?')) return
  try { sessionStorage.removeItem(pendingKey); sessionStorage.removeItem(pendingKey+'-proof') } catch { /* no session storage */ }
  submitted = false
  receipt = undefined
  launchProof = undefined
  el('receipt').hidden = true
  input('metadata-cid').value = ''
  el<HTMLFormElement>('coin-form').reset()
  set('cid-hint', 'Paste the CID of a public metadata JSON file with a name, symbol and IPFS image.')
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  objectUrl = undefined
  edit(false)
}
button('launch').onclick = async () => {
  if (!review || !connected || !ack.checked || busy || submitted || el('launchpad').hidden) return
  const approved = review
  if (!globalThis.isSecureContext || !globalThis.crypto?.subtle) {
    message('Open the launchpad over HTTPS in a browser that supports Web Crypto.', true)
    return
  }
  const connection = connected
  busy = true
  controls()
  try {
    message('Checking the transaction lifetime…')
    await checkFresh(approved)
    if (connection !== connected || review !== approved || el('launchpad').hidden) throw new Error('Wallet or view changed. Nothing was sent.')
    message('Check the token, fee and creator in your wallet.')
    const [output] = await connection.features['solana:signTransaction'].signTransaction({
      account: connection.account, chain, transaction: approved.wire.slice(),
    })
    const { encoded, signature, proof } = verifyWalletResult(approved, output.signedTransaction)
    await checkFresh(approved)
    if (connection !== connected || review !== approved || el('launchpad').hidden ||
      !connection.wallet.accounts.some(a => a.address === approved.creator)) {
      throw new Error('Wallet or view changed. Nothing was sent.')
    }
    // Persist the locally verified signature before broadcasting. Never retry
    // automatically if the RPC response is lost or the tab is refreshed.
    launchProof = proof
    recordReceipt({ mint: approved.mint, signature })
    message('Submitting the approved transaction…')
    button('status-check').disabled = true
    try { await send(encoded, signature) }
    catch { message('Submission was not acknowledged. Checking the transaction signature…', true) }
    await confirmLaunch(8)
  } catch (error) {
    if (!submitted) resetReview()
    message(errorText(error), true)
  } finally { busy = false; controls() }
}

window.addEventListener('hashchange', () => {
  if (el('launchpad').hidden && !submitted) resetReview()
})
try {
  const cached = JSON.parse(sessionStorage.getItem(pendingKey) ?? 'null')
  if (cached && /^[1-9A-HJ-NP-Za-km-z]{80,88}$/.test(cached.signature) && typeof cached.mint === 'string') {
    try {
      const saved = JSON.parse(sessionStorage.getItem(pendingKey+'-proof') ?? 'null')
      if (saved?.action === 'launch' && verifyReceipt(saved).signature === cached.signature) launchProof = saved
    } catch { /* keep the signature available even if proof recovery fails */ }
    recordReceipt({ signature: cached.signature, mint: address(cached.mint) })
    message('A previous launch has a saved signature. Check its status before submitting again.')
  }
} catch { /* a receipt is optional */ }
controls()
