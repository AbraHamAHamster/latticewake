import { address } from '@solana/kit'
import { createElement, Star } from 'lucide'
import { checkFresh, checkStatus, send } from '../src/pump.ts'
import {
  balance,
  getQuote,
  previewSwap,
  verifySwap,
  units,
  formatUnits,
  validateQuote,
  SOL,
  USDC,
  type Quote,
  type Order,
  type SwapReview,
} from '../src/swap.ts'
import { walletConnection } from './launch.ts'
import { saveApproval } from './download.ts'
import {
  by,
  put,
  button,
  field,
  modal,
  make,
  short,
  percent,
  usd,
  money,
  label,
  icon,
  featured,
  registry,
  discover,
  findToken,
  marketTime,
  prices,
  loadChart,
  sparkline,
  type Asset,
} from './market.ts'

const input = field('pay')
let pay = featured[0],
  receive = featured[1]
let bps = 50,
  inverse = false,
  ticker = 0,
  balanceId = 0
let quote: Quote | undefined,
  quotedAt = 0,
  payBalance: bigint | undefined
let pending = false,
  animating = false
let review: SwapReview | undefined
const inSwap = () => !by('swap').hidden
const inMarkets = () => !by('markets').hidden
const quoteExpired = () => Date.now() - quotedAt > 60_000
const focusAsset = () =>
  pay.id === USDC || (pay.id === SOL && receive.id !== USDC && receive.symbol !== 'USDT') ? receive : pay
const amount = (asset: Asset, n: bigint) => formatUnits(n, asset.decimals)
const approx = (value: number) =>
  value.toLocaleString('en-US', { maximumSignificantDigits: 7, useGrouping: false })
function order(): Order {
  return { pay, receive, bps, amount: units(input.value.trim(), pay.decimals) }
}
function note(text = '', warn = false) {
  put('swap-note', text)
  by('swap-note').hidden = !text
  by('swap-note').classList.toggle('warn', warn)
}
function toggleControls() {
  const locked = pending || !!review
  for (const el of document.querySelectorAll<HTMLButtonElement>(
    '.ticket button:not(#activity):not(#safety), #pay',
  ))
    el.disabled = locked
  button('swap-action').disabled = locked || (!!walletConnection() && !quote)
  button('swap-action').querySelector('span')!.textContent = pending
    ? 'Checking transaction…'
    : walletConnection()
      ? 'Review swap'
      : 'Connect wallet'
  button('requote').disabled = locked || animating
  by('amount-tools').hidden = payBalance === undefined
}

function displayQuote() {
  const n = Number(input.value)
  const estimate = quote ? Number(amount(receive, BigInt(quote.outAmount))) : (n * pay.price) / receive.price
  const rate = estimate / n
  put(
    'receive',
    quote
      ? amount(receive, BigInt(quote.outAmount))
      : Number.isFinite(estimate) && estimate > 0
        ? '≈' + approx(estimate)
        : '—',
  )
  by('receive').title = by('receive').textContent!
  put('pay-usd', usd(n * pay.price))
  put('out-usd', usd(estimate * receive.price))
  put('quote-kind', quote ? 'Jupiter' : animating ? 'Quoting…' : 'Estimate only')
  put('minimum', quote ? amount(receive, validateQuote(order(), quote)) + ' ' + receive.symbol : '—')
  put(
    'rate',
    Number.isFinite(rate) && rate > 0
      ? '1 ' +
          (inverse ? receive : pay).symbol +
          ' ≈ ' +
          approx(inverse ? 1 / rate : rate) +
          ' ' +
          (inverse ? pay : receive).symbol
      : 'Exchange rate unavailable',
  )
  put('timer', quote ? Math.max(0, 25 - Math.floor((Date.now() - quotedAt) / 1000)) + 's' : '')
  toggleControls()
}
let delayedQuote: number | undefined
function updateQuote(delay = 0) {
  const id = ++ticker
  window.clearTimeout(delayedQuote)
  quote = undefined
  animating = false
  note()
  if (!inSwap()) return
  let current: Order
  try {
    current = order()
  } catch (error) {
    if (input.value) note((error as Error).message, true)
    displayQuote()
    return
  }
  animating = true
  displayQuote()
  delayedQuote = window.setTimeout(async () => {
    try {
      const next = await getQuote(current)
      if (id !== ticker) return
      quote = next
      quotedAt = Date.now()
      if (Math.abs(Number(next.priceImpactPct)) > 0.05) note('Price impact above 5%. Reduce the amount.', true)
      else if (!pay.slug || !receive.slug) note('Unlisted token. Verify the full mint before signing.', true)
    } catch (error) {
      if (id === ticker)
        note(
          error instanceof Error && error.message.includes('route')
            ? error.message
            : 'Live quote unavailable. Refresh to try again.',
          true,
        )
    } finally {
      if (id === ticker) {
        animating = false
        displayQuote()
      }
    }
  }, delay)
}
async function balances() {
  const id = ++balanceId
  const connection = walletConnection()
  payBalance = undefined
  put('pay-balance', '')
  put('out-balance', '')
  toggleControls()
  if (!connection || !inSwap()) return
  const owner = address(connection.account.address)
  await Promise.all(
    [pay, receive].map(async (t, i) => {
      try {
        const n = await balance(owner, t)
        if (id !== balanceId) return
        if (!i) payBalance = n
        const node = by(i ? 'out-balance' : 'pay-balance')
        node.textContent = 'Balance ' + approx(Number(amount(t, n)))
        node.title = amount(t, n) + ' ' + t.symbol
        toggleControls()
      } catch {
        if (id === balanceId) put(i ? 'out-balance' : 'pay-balance', 'Balance unavailable')
      }
    }),
  )
}
function presets(max: boolean) {
  if (!payBalance) return
  const n = max ? payBalance - (pay.id === SOL ? 10000000n : 0n) : payBalance / 2n
  if (n <= 0n) return note('Leave enough SOL for fees and account rent.', true)
  input.value = amount(pay, n)
  updateQuote()
}
button('max').title = 'Reserve 0.01 SOL for fees when paying with SOL'
button('max').onclick = () => presets(true)
button('half').onclick = () => presets(false)
button('rate').onclick = () => {
  inverse = !inverse
  displayQuote()
}
button('requote').onclick = () => updateQuote()
button('slippage').onclick = () => modal('slip').showModal()
button('safety').onclick = () => modal('checks').showModal()
for (const el of document.querySelectorAll<HTMLButtonElement>('[data-bps]'))
  el.onclick = () => {
    bps = Number(el.dataset.bps)
    for (const option of document.querySelectorAll('[data-bps]'))
      option.setAttribute('aria-pressed', String(el === option))
    put('tolerance', bps / 100 + '%')
    modal('slip').close()
    updateQuote()
  }
input.oninput = () => updateQuote(420)
function populatePair() {
  for (const [selector, t] of [
    ['select-pay', pay],
    ['select-receive', receive],
  ] as const) {
    button(selector).querySelector('span')!.replaceChildren(label(t))
    button(selector).title = t.name + ' · ' + t.id
  }
  void balances()
  updateQuote()
  void loadChart(focusAsset())
  highlightFavorite()
}
function changePair(a: Asset, b: Asset, value = '1') {
  if (pending || review) return
  pay = a
  receive = b
  input.value = value
  inverse = false
  if (!inSwap()) window.location.hash = 'swap'
  else populatePair()
}
button('flip').onclick = () => changePair(receive, pay, quote ? amount(receive, BigInt(quote.outAmount)) : '1')
function openMarket(token: Asset) {
  if (token.id === SOL || token.id === USDC) changePair(featured[0], featured[1])
  else changePair(featured[0], token)
  document.documentElement.scrollTop = 0
}

// The lists show only public data. Unrecognized names never replace the
// featured mint mappings. A pasted mint is matched by exact address.
const watchKey = 'latticewake-watch'
let watch = new Set<string>()
try {
  watch = new Set<string>(
    JSON.parse(localStorage.getItem(watchKey) || '[]').filter((m: unknown) => typeof m === 'string'),
  )
} catch {}
function mark(el: HTMLElement, t: Asset) {
  const on = watch.has(t.id)
  el.setAttribute('aria-pressed', String(on))
  el.setAttribute('aria-label', (on ? 'Remove ' : 'Add ') + t.symbol + (on ? ' from' : ' to') + ' watchlist')
}
function highlightFavorite() {
  mark(by('chart-fav'), focusAsset())
}
function toggleStar(t: Asset) {
  if (watch.has(t.id)) watch.delete(t.id)
  else watch.add(t.id)
  try {
    localStorage.setItem(watchKey, JSON.stringify([...watch]))
  } catch {}
  highlightFavorite()
  showMarkets()
}
button('chart-fav').onclick = () => toggleStar(focusAsset())
let copyTimer: number | undefined
button('copy-mint').onclick = async () => {
  const mint = focusAsset().id
  try {
    await navigator.clipboard.writeText(mint)
    put('toast', 'Copied mint ' + short(mint))
    window.clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => put('toast', ''), 2300)
  } catch {
    window.prompt('Token mint address', mint)
  }
}
let list = 'popular',
  sortKey: '' | 'change' | 'price' | 'cap' | 'volume' = '',
  direction = -1
let launches: Asset[] = [],
  lookup: Asset[] = []
let listStatus = '',
  searchId = 0
const search = field('search')
const distinct = (values: Asset[]) => [...new Map(values.map((t) => [t.id, t])).values()]
const shorten = (t: Asset) => (t.slug ? t.name : short(t.id))
function showMarkets() {
  const exploring = !by('explore').hidden
  by('all-tokens').hidden = exploring
  const term = search.value.trim()
  let rows = term
    ? distinct([...findToken(term), ...lookup])
    : list === 'watch'
      ? [...registry.values()].filter((t) => watch.has(t.id))
      : list === 'new'
        ? launches
        : list === 'gainers'
          ? featured.filter((t) => t.change > 0).sort((a, b) => b.change - a.change)
          : [...featured]
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(term)) rows = rows.filter((t) => t.id === term)
  const key = sortKey
  if (key) rows.sort((a, b) => direction * (a[key] - b[key]))
  const container = by('market-list')
  container.replaceChildren()
  for (const t of rows.slice(0, exploring || term || list !== 'popular' ? 40 : 6)) {
    const line = make('div', 'market-entry')
    const star = make('button', 'favorite icon-btn')
    mark(star, t)
    star.append(createElement(Star))
    star.onclick = () => toggleStar(t)
    const row = make('button', 'market-line')
    row.title = 'Open ' + t.symbol + ' in Swap · ' + t.id
    const token = make('span', 'asset-name')
    token.append(icon(t), make('b', '', t.symbol), make('small', '', shorten(t)))
    const change = make('span')
    percent(change, t.change)
    row.append(
      token,
      make('span', '', usd(t.price)),
      change,
      make('span', '', money(t.volume)),
      make('span', '', money(t.cap)),
      sparkline(t),
    )
    row.onclick = () => openMarket(t)
    line.append(star, row)
    container.append(line)
  }
  by('empty-market').hidden = !!rows.length
  put(
    'empty-market',
    listStatus ||
      (list === 'watch' && !term
        ? 'Star a token to save it here.'
        : 'No matching tokens. Try a full mint address.'),
  )
  put('market-stamp', list === 'new' || term ? 'Jupiter discovery · Check mint addresses' : marketTime)
  for (const el of document.querySelectorAll<HTMLButtonElement>('[data-list]'))
    el.setAttribute('aria-pressed', String(el.dataset.list === list))
  for (const el of document.querySelectorAll<HTMLButtonElement>('[data-sort]'))
    el.dataset.order = el.dataset.sort !== key ? '' : direction === 1 ? 'asc' : 'desc'
}
let searchJob: number | undefined
async function selectList(next: string) {
  list = next
  sortKey = ''
  search.value = ''
  lookup = []
  const id = ++searchId
  listStatus = list === 'new' ? 'Loading Pump.fun launches…' : ''
  showMarkets()
  try {
    if (next === 'new') {
      const tokens = await discover()
      if (id !== searchId) return
      launches = tokens
      listStatus = 'No recent Pump.fun results. Try searching by mint.'
    } else if (next === 'watch') {
      const missing = [...watch].filter((k) => !registry.has(k)).slice(0, 25)
      if (missing.length) await discover(missing.join(','))
    }
  } catch {
    if (id === searchId) listStatus = 'Token feed unavailable. Select the tab to retry.'
  }
  if (id === searchId) showMarkets()
}
for (const el of document.querySelectorAll<HTMLButtonElement>('[data-list]'))
  el.onclick = () => void selectList(el.dataset.list!)
for (const el of document.querySelectorAll<HTMLButtonElement>('[data-sort]'))
  el.onclick = () => {
    direction = sortKey === el.dataset.sort ? -direction : -1
    sortKey = el.dataset.sort as typeof sortKey
    showMarkets()
  }
search.oninput = () => {
  const term = search.value.trim(),
    id = ++searchId
  window.clearTimeout(searchJob)
  lookup = []
  listStatus = term.length >= 2 ? 'Searching Jupiter…' : ''
  showMarkets()
  if (term.length < 2) return
  searchJob = window.setTimeout(async () => {
    try {
      const values = await discover(term)
      if (id !== searchId) return
      lookup = values
      listStatus = ''
    } catch {
      if (id === searchId) listStatus = 'Token search unavailable. Try again shortly.'
    }
    if (id === searchId) showMarkets()
  }, 430)
}
document.addEventListener('keydown', (event) => {
  if (
    event.key === '/' &&
    inMarkets() &&
    !document.querySelector('dialog[open]') &&
    !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName || '')
  ) {
    event.preventDefault()
    search.focus()
  }
})
let pickingPay = false,
  optionId = 0
const picker = field('token-search')
function showOptions(extra: Asset[] = [], message = '') {
  const options = by('token-options')
  options.replaceChildren()
  const term = picker.value.trim()
  let rows = term ? distinct([...findToken(term), ...extra]) : featured
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(term)) rows = rows.filter((t) => t.id === term)
  for (const t of rows.slice(0, 25)) {
    const option = make('button', 'row')
    option.title = t.id
    const info = make('span')
    info.append(make('b', '', t.symbol), make('small', '', shorten(t)))
    option.append(icon(t), info, make('span', '', usd(t.price)))
    option.onclick = () => {
      ++optionId
      modal('tokens').close()
      if (t.id === (pickingPay ? receive : pay).id) changePair(receive, pay)
      else if (pickingPay) changePair(t, receive)
      else changePair(pay, t, input.value)
    }
    options.append(option)
  }
  if (!rows.length) options.append(make('p', '', message || 'No matches. Try a mint address.'))
}
picker.oninput = () => {
  const id = ++optionId
  const term = picker.value.trim()
  showOptions([], term.length > 1 ? 'Searching Jupiter…' : '')
  if (term.length < 2) return
  window.setTimeout(async () => {
    if (id !== optionId || !modal('tokens').open) return
    try {
      const values = await discover(term)
      if (id === optionId) showOptions(values)
    } catch {
      if (id === optionId) showOptions([], 'Search unavailable. Try again.')
    }
  }, 420)
}
for (const side of ['pay', 'receive'])
  button('select-' + side).onclick = () => {
    pickingPay = side === 'pay'
    picker.value = ''
    showOptions()
    modal('tokens').showModal()
    picker.focus()
  }
window.addEventListener('open-mint', async (e) => {
  const mint = String((e as CustomEvent).detail)
  put('launch-note', 'Checking whether Jupiter has indexed the new mint…')
  const asset = (await discover(mint).catch(() => [])).find((t) => t.id === mint)
  if (by('launchpad').hidden) return
  put('launch-note', 'Confirmed on Solana. Check Pump.fun for token availability.')
  if (asset) openMarket(asset)
  else {
    window.location.hash = 'explore'
    search.value = mint
    ++searchId
    lookup = []
    listStatus = 'Jupiter has not indexed this mint yet. Check back after liquidity is available.'
    showMarkets()
  }
})

// A receipt is recorded before broadcast. Losing the RPC response must
// never cause an automatic second order with a different blockhash.
type Trade = { title: string; signature: string; state: string; proof: ReturnType<typeof verifySwap>['proof'] }
const activityKey = 'latticewake-swap-activity'
let history: Trade[] = []
try {
  const saved = JSON.parse(sessionStorage.getItem(activityKey) || '[]')
  if (Array.isArray(saved))
    history = saved.filter((a) => /^[1-9A-HJ-NP-Za-km-z]{80,88}$/.test(a?.signature)).slice(0, 10)
} catch {}
function saveTrades() {
  try {
    sessionStorage.setItem(activityKey, JSON.stringify(history))
  } catch {}
}
function showTrades() {
  const log = by('swap-log')
  log.replaceChildren()
  if (!history.length) log.append(make('p', '', 'No swaps in this tab yet.'))
  for (const trade of history) {
    const item = make('div', 'trade-record')
    const link = make('a', '', 'Explorer')
    link.href = 'https://explorer.solana.com/tx/' + trade.signature
    link.target = '_blank'
    link.rel = 'noreferrer'
    const proof = make('button', 'action', 'Save proof')
    proof.onclick = () => saveApproval(trade.proof)
    const status = make('button', 'action', trade.state === 'pending' ? 'Refresh status' : trade.state)
    status.disabled = trade.state !== 'pending'
    status.onclick = async () => {
      status.disabled = true
      try {
        trade.state = await checkStatus(trade.signature)
        saveTrades()
        showTrades()
      } catch {
        status.textContent = 'Retry status'
        status.disabled = false
      }
    }
    const links = make('div', 'row')
    links.append(status, link, proof)
    item.append(make('b', '', trade.title), make('small', '', short(trade.signature)), links)
    log.append(item)
  }
}
button('activity').onclick = () => {
  showTrades()
  modal('swaps').showModal()
}
const dialog = modal('review')
const confirm = field('confirm-swap')
const sign = button('sign-swap')
let attempt = 0
function dismiss() {
  review = undefined
  sign.disabled = true
  confirm.checked = false
  if (dialog.open) dialog.close()
  toggleControls()
}
dialog.onclose = () => {
  if (review) dismiss()
}
confirm.onchange = () => {
  sign.disabled = !confirm.checked || !review || pending
}
const errorText = (err: unknown) =>
  err instanceof Error ? err.message.slice(0, 210) : 'Something went wrong. Refresh the quote.'
function describeSwap(tx: SwapReview, q: Quote) {
  const details = by('swap-details')
  details.replaceChildren()
  const fields = [
    ['You pay', input.value + ' ' + pay.symbol],
    ['Simulated output', amount(receive, tx.received) + ' ' + receive.symbol],
    ['Minimum received', amount(receive, tx.minimum) + ' ' + receive.symbol],
    ['Slippage', bps / 100 + '%'],
    ['Price impact', (Number(q.priceImpactPct) * 100).toFixed(3) + '%'],
    ['Route', 'Jupiter · ' + q.routePlan[0].swapInfo.label],
    ['Network fee', formatUnits(tx.fee, 9) + ' SOL'],
    ['New account rent', formatUnits(tx.rent, 9) + ' SOL'],
    ['Wallet', tx.owner],
    ['Pay mint', pay.id],
    ['Receive mint', receive.id],
  ]
  for (const [key, value] of fields) {
    const row = make('div', 'row')
    row.append(make('dt', '', key), make('dd', '', value))
    details.append(row)
  }
  put(
    'review-state',
    (pay.slug && receive.slug ? '' : 'Check this unlisted mint carefully. ') +
      'Simulation passed. Both local ML-DSA-44 signatures verified. Your wallet pays the fee.',
  )
  sign.disabled = true
  confirm.checked = false
  dialog.showModal()
}
button('swap-action').onclick = async () => {
  if (pending || review || !inSwap()) return
  const connection = walletConnection()
  if (!connection) return button('connect').click()
  if (!quote || Date.now() - quotedAt > 25000) {
    updateQuote()
    note('Refreshing this quote. Check the new amount before review.')
    return
  }
  const q = quote
  const current = ++attempt
  pending = true
  toggleControls()
  note('Checking accounts and simulating on Solana mainnet…')
  try {
    const result = await previewSwap(order(), q, address(connection.account.address))
    if (connection !== walletConnection() || !inSwap() || current !== attempt || quote !== q)
      throw new Error('Swap cancelled. Check your wallet and quote.')
    if (quoteExpired()) throw new Error('This quote expired. Review a fresh price.')
    note()
    review = result
    describeSwap(review, q)
  } catch (err) {
    dismiss()
    note(errorText(err), true)
  } finally {
    pending = false
    toggleControls()
  }
}
sign.onclick = async () => {
  const connection = walletConnection()
  if (!connection || !review || !confirm.checked || !inSwap() || !dialog.open || pending) return
  const tx = review,
    current = attempt
  const active = () =>
    review === tx &&
    connection === walletConnection() &&
    current === attempt &&
    inSwap() &&
    dialog.open &&
    confirm.checked &&
    connection.wallet.accounts.some((a) => a.address === tx.owner)
  pending = true
  sign.disabled = true
  confirm.disabled = true
  put('review-state', 'Confirm the exact swap in your wallet.')
  try {
    await checkFresh(tx)
    if (quoteExpired()) throw new Error('Quote expired. Nothing sent. Review a fresh price.')
    if (!active()) throw new Error('Review changed. Nothing sent.')
    const [result] = await connection.features['solana:signTransaction'].signTransaction({
      account: connection.account,
      chain: 'solana:mainnet',
      transaction: tx.wire.slice(),
    })
    const { encoded, signature, proof } = verifySwap(tx, result.signedTransaction)
    await checkFresh(tx)
    if (quoteExpired()) throw new Error('Quote expired. Nothing sent. Review a fresh price.')
    if (!active()) throw new Error('Review changed. Nothing sent.')
    const trade = {
      title: input.value + ' ' + pay.symbol + ' for ' + receive.symbol,
      signature,
      proof,
      state: 'pending',
    }
    history.unshift(trade)
    history = history.slice(0, 10)
    saveTrades()
    dismiss()
    quote = undefined
    note('Submitting the signed swap…')
    try {
      await send(encoded, signature)
    } catch {
      note('Submission uncertain. Checking the signature…')
    }
    for (let i = 0; i < 6; i++) {
      if (i) await new Promise((resolve) => window.setTimeout(resolve, 2500))
      try {
        trade.state = await checkStatus(signature)
      } catch {
        break
      }
      if (trade.state !== 'pending') break
    }
    saveTrades()
    showTrades()
    if (inSwap() && !document.querySelector('dialog[open]')) modal('swaps').showModal()
    note(
      trade.state === 'confirmed'
        ? 'Swap confirmed. View your proof in swap activity.'
        : trade.state === 'failed'
          ? 'Swap failed on chain. A network fee may apply.'
          : 'Check swap activity and Explorer before retrying. Nothing will be re-sent.',
      trade.state !== 'confirmed',
    )
    input.value = ''
    void balances()
    displayQuote()
  } catch (err) {
    dismiss()
    note(errorText(err), true)
  } finally {
    pending = false
    confirm.disabled = false
    toggleControls()
  }
}
window.addEventListener('wallet-change', (event) => {
  ++attempt
  dismiss()
  void balances()
  if ((event as CustomEvent).detail) note(String((event as CustomEvent).detail), true)
})
let refreshed = 0
async function refreshPrices() {
  if (!inMarkets() || Date.now() - refreshed < 25000) return
  refreshed = Date.now()
  try {
    await prices()
  } catch {
    /* preserve the dated market snapshot */
  }
  showMarkets()
  if (inSwap() && !review && !pending) displayQuote()
}
button('market-refresh').onclick = () => {
  void loadChart(focusAsset())
  void refreshPrices()
}
function enter() {
  ++attempt
  ++ticker
  window.clearTimeout(delayedQuote)
  dismiss()
  if (!inMarkets()) return
  showMarkets()
  void refreshPrices()
  if (inSwap() && !pending) populatePair()
}
window.addEventListener('hashchange', enter)
window.setInterval(() => {
  if (document.hidden || !inMarkets()) return
  if (Date.now() - refreshed > 90000) {
    void refreshPrices()
    if (inSwap()) void loadChart(focusAsset())
  }
  if (review && !pending && quoteExpired()) {
    dismiss()
    updateQuote()
    note('Review expired. Check the latest quote before approval.')
    return
  }
  if (!inSwap() || pending || review || !quote) return
  if (Date.now() - quotedAt >= 25000) updateQuote()
  else put('timer', Math.ceil((25000 - Date.now() + quotedAt) / 1000) + 's')
}, 1000)
enter()
