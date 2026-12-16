import { address } from '@solana/kit'
import snapshot from './markets.json' with { type: 'json' }

export type Asset = Omit<(typeof snapshot.assets)[number], 'slug'> & { slug?: string; launchpad?: string }
export type Bar = (typeof snapshot.bars)[number]
export const featured: Asset[] = snapshot.assets
export const registry = new Map(featured.map((t) => [t.id, t]))
export const by = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const put = (id: string, text: string) => {
  by(id).textContent = text
}
export const button = (id: string) => by<HTMLButtonElement>(id)
export const field = (id: string) => by<HTMLInputElement>(id)
export const modal = (name: string) => by<HTMLDialogElement>(name + '-dialog')
export const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = text
  return el
}
export const short = (s: string) => s.slice(0, 5) + '…' + s.slice(-5)
export function usd(n: number, axis = false) {
  if (!isFinite(n) || n <= 0) return '—'
  const digits = n < 0.01 ? Math.min(12, 3 - Math.floor(Math.log10(n))) : n < 1 || (axis && n < 2) ? 4 : 2
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
export const money = (n: number) =>
  !Number.isFinite(n) || n <= 0
    ? '—'
    : '$' + n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 })
export function percent(node: HTMLElement, x: number) {
  node.textContent = !Number.isFinite(x) ? '—' : (x > 0 ? '+' : '') + x.toFixed(2) + '%'
  node.classList.toggle('gain', x >= 0)
  node.classList.toggle('loss', x < 0)
}
export function icon(token: Asset) {
  const wrap = make('span', 'currency-logo', token.symbol.slice(0, 1))
  if (token.icon) {
    const img = make('img')
    img.alt = ''
    img.referrerPolicy = 'no-referrer'
    img.onerror = () => img.remove()
    img.src = token.icon
    wrap.append(img)
  }
  return wrap
}
export function label(token: Asset) {
  const el = make('span', 'token-label')
  el.append(icon(token), make('b', '', token.symbol))
  return el
}
export const get = async (url: string) => {
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(10500),
  })
  if (!response.ok) throw new Error('Market data unavailable')
  return response.json()
}
export let marketTime =
  'Snapshot · ' +
  new Date(snapshot.date).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
export async function prices() {
  const ids = featured.map((t) => t.slug).join(',')
  const data = await get(
    'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=' +
      ids +
      '&sparkline=true&price_change_percentage=24h',
  )
  if (!Array.isArray(data) || !data.length) throw new Error()
  let latest = 0
  for (const row of data) {
    const t = featured.find((item) => item.slug === row.id)
    if (
      !t ||
      !Number.isFinite(row.current_price) ||
      row.current_price <= 0 ||
      !Number.isFinite(Date.parse(row.last_updated))
    )
      continue
    t.price = row.current_price
    t.volume = Number(row.total_volume)
    t.cap = Number(row.market_cap)
    t.change = Number(row.price_change_percentage_24h)
    if (Array.isArray(row.sparkline_in_7d?.price))
      t.spark = row.sparkline_in_7d.price.filter(Number.isFinite).slice(-24)
    latest = Math.max(latest, Date.parse(row.last_updated))
  }
  if (latest)
    marketTime = 'CoinGecko · ' + new Date(latest).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}
function external(data: Record<string, any>) {
  try {
    if (
      typeof data.id !== 'string' ||
      data.id.length > 44 ||
      !Number.isInteger(data.decimals) ||
      data.decimals < 0 ||
      data.decimals > 12
    )
      return
    const id = address(data.id)
    const known = registry.get(id)
    if (known?.slug) return known
    const symbol = String(data.symbol || '')
      .replace(/[^a-zA-Z0-9.$_-]/g, '')
      .slice(0, 12)
    if (!symbol) return
    const asset: Asset = {
      id,
      symbol,
      name: String(data.name || symbol)
        .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/gu, '')
        .slice(0, 42),
      decimals: data.decimals,
      price: Number(data.usdPrice),
      cap: Number(data.mcap),
      volume: Number(data.stats24h?.buyVolume) + Number(data.stats24h?.sellVolume),
      change: Number(data.stats24h?.priceChange),
      spark: [],
      launchpad: data.launchpad,
      icon:
        typeof data.icon === 'string' &&
        /^https:\/\/static\.datapi\.jup\.ag\/token-icons\/[a-z0-9.-]+$/i.test(data.icon)
          ? data.icon
          : '',
    }
    registry.set(id, asset)
    return asset
  } catch {
    return
  }
}
export async function discover(query?: string) {
  const data = await get(
    'https://api.jup.ag/tokens/v2/' + (query ? 'search?query=' + encodeURIComponent(query) : 'recent'),
  )
  if (!Array.isArray(data)) throw new Error()
  return data
    .slice(0, 40)
    .map(external)
    .filter((t): t is Asset => !!t && (!!query || t.launchpad === 'pump.fun'))
}
export function findToken(query: string) {
  const term = query.trim().toLowerCase()
  return [...registry.values()].filter(
    (t) => t.id === query.trim() || (t.symbol + ' ' + t.name).toLowerCase().includes(term),
  )
}
const periods: Record<string, [string, number]> = {
  '1H': ['1_MINUTE', 60],
  '1D': ['15_MINUTE', 96],
  '1W': ['1_HOUR', 168],
  '1M': ['4_HOUR', 180],
  '1Y': ['1_DAY', 365],
}
const svgNS = 'http://www.w3.org/2000/svg'
export function svgNode(tag: string, attrs: Record<string, string | number>, content = '') {
  const node = document.createElementNS(svgNS, tag)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value))
  node.textContent = content
  return node
}
export function sparkline(t: Asset) {
  if (t.spark.length < 2) return make('span', '', '—')
  const svg = svgNode('svg', { viewBox: '0 0 102 34', class: 'spark', 'aria-hidden': 'true' })
  const min = Math.min(...t.spark),
    delta = Math.max(...t.spark) - min || 1
  const points = t.spark
    .map(
      (v, i) =>
        (1 + (i * 100) / (t.spark.length - 1)).toFixed(2) + ',' + (29 - ((v - min) / delta) * 24).toFixed(2),
    )
    .join(' ')
  svg.append(
    svgNode('polyline', {
      points,
      stroke: t.change < 0 ? 'var(--down)' : 'var(--accent)',
      fill: 'none',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'stroke-width': 1.7,
    }),
  )
  return svg
}

const plot = by('plot')
const chart = document.getElementById('chart-art')!
let bars: Bar[] = []
let period = '1D',
  candleMode = false,
  selected = featured[0],
  requestId = 0
let index = -1,
  xs: number[] = [],
  ys: number[] = []
const labelTime = (bar: Bar) =>
  new Date(bar.time * 1000).toLocaleString(
    'en-US',
    period === '1H' || period === '1D'
      ? { hour: '2-digit', minute: '2-digit', hour12: false }
      : { month: 'short', ...(period === '1Y' ? { year: '2-digit' } : { day: 'numeric' }) },
  )
function cursor(i: number) {
  index = i
  const tip = by('chart-tip'),
    rule = by('cursor')
  const b = bars[i]
  tip.hidden = rule.hidden = !b
  if (!b) return
  rule.style.left = xs[i] + 'px'
  rule.style.setProperty('--point', ys[i] + 'px')
  tip.style.left = Math.max(3, Math.min(plot.clientWidth - 172, xs[i] - 80)) + 'px'
  tip.textContent =
    labelTime(b) +
    ' · ' +
    usd(b.close, true) +
    (candleMode
      ? '\nO ' +
        usd(b.open, true) +
        '  H ' +
        usd(b.high, true) +
        '\nL ' +
        usd(b.low, true) +
        '  C ' +
        usd(b.close, true)
      : '')
}
function draw() {
  cursor(-1)
  chart.replaceChildren()
  const last = bars.at(-1)
  const duration = period === '1D' ? '24h' : period.toLowerCase()
  put('high-label', duration + ' high')
  put('low-label', duration + ' low')
  put('period-label', duration)
  put('chart-price', usd(last?.close ?? selected.price))
  percent(
    by('chart-change'),
    last ? (last.close / bars[0].open - 1) * 100 : period === '1D' ? selected.change : NaN,
  )
  put('cap', money(selected.cap))
  put('volume', money(selected.volume))
  put('high', last ? usd(Math.max(...bars.map((b) => b.high)), true) : '—')
  put('low', last ? usd(Math.min(...bars.map((b) => b.low)), true) : '—')
  by('no-chart').hidden = !!last
  if (!last) return
  const w = plot.clientWidth || 640,
    h = plot.clientHeight || 260
  const right = w - (last.close < 0.01 ? 98 : last.close < 2 ? 73 : 62)
  const bottom = h - 30
  const max = Math.max(...bars.map((b) => (candleMode ? b.high : b.close)))
  const min = Math.min(...bars.map((b) => (candleMode ? b.low : b.close)))
  const pad = (max - min) * 0.08 || max * 0.002
  const hi = max + pad,
    lo = min - pad
  const x = (i: number) => 5 + (i * (right - 12)) / (bars.length - 1)
  const y = (value: number) => 10 + ((hi - value) / (hi - lo)) * (bottom - 10)
  const defs = svgNode('defs', {})
  const gradient = svgNode('linearGradient', { id: 'area', x1: 0, y1: 0, x2: 0, y2: 1 })
  gradient.append(
    svgNode('stop', { offset: '0%', 'stop-color': 'var(--accent)', 'stop-opacity': 0.28 }),
    svgNode('stop', { offset: '100%', 'stop-color': 'var(--accent)', 'stop-opacity': 0 }),
  )
  defs.append(gradient)
  chart.append(defs)
  for (let i = 0; i < 5; i++) {
    const value = lo + ((hi - lo) * i) / 4
    chart.append(
      svgNode('line', {
        x1: 0,
        x2: right,
        y1: y(value),
        y2: y(value),
        stroke: 'var(--line)',
        'stroke-dasharray': '4 5',
      }),
      svgNode('text', { x: w - 1, y: y(value) + 4, 'text-anchor': 'end' }, usd(value, true).slice(1)),
    )
  }
  for (let i = 0, n = w < 480 ? 3 : 5; i < n; i++) {
    const j = Math.round(((bars.length - 1) * i) / (n - 1))
    chart.append(
      svgNode(
        'text',
        { x: x(j), y: h - 4, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' },
        labelTime(bars[j]),
      ),
    )
  }
  xs = bars.map((_, i) => x(i))
  ys = bars.map((b) => y(b.close))
  if (candleMode) {
    const width = Math.max(1, (right / bars.length) * 0.69)
    bars.forEach((b, i) => {
      const color = b.close >= b.open ? 'var(--accent)' : 'var(--down)'
      chart.append(
        svgNode('line', { x1: x(i), x2: x(i), y1: y(b.low), y2: y(b.high), stroke: color }),
        svgNode('rect', {
          x: x(i) - width / 2,
          y: y(Math.max(b.open, b.close)),
          width,
          height: Math.max(1, Math.abs(y(b.open) - y(b.close))),
          fill: color,
        }),
      )
    })
  } else {
    const path = xs.map((v, i) => (i ? 'L' : 'M') + v + ' ' + ys[i]).join(' ')
    const end = xs.at(-1)!,
      cy = ys.at(-1)!
    chart.append(
      svgNode('path', { d: path + ' L' + end + ' ' + bottom + ' L5 ' + bottom + ' Z', fill: 'url(#area)' }),
      svgNode('path', {
        d: path,
        stroke: 'var(--accent)',
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round',
        'stroke-width': 2.3,
        fill: 'none',
      }),
      svgNode('circle', { cx: end, cy, r: 7, fill: 'var(--accent)', opacity: 0.2 }),
      svgNode('circle', { cx: end, cy, r: 3.5, fill: 'var(--accent)' }),
    )
  }
}
plot.onpointermove = (e) => {
  if (!bars.length) return
  const f = (e.clientX - plot.getBoundingClientRect().left - xs[0]) / (xs.at(-1)! - xs[0])
  cursor(Math.max(0, Math.min(bars.length - 1, Math.round(f * (bars.length - 1)))))
}
plot.onpointerleave = plot.onblur = () => cursor(-1)
plot.onkeydown = (e) => {
  if (e.key === 'Escape') cursor(-1)
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    cursor(
      index < 0
        ? bars.length - 1
        : Math.max(0, Math.min(bars.length - 1, index + (e.key === 'ArrowRight' ? 1 : -1))),
    )
  }
}
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(draw).observe(plot)
export async function loadChart(token: Asset) {
  const id = ++requestId
  const same = selected.id === token.id && by('periods').dataset.loaded === period
  selected = token
  by('chart-icon').replaceChildren(icon(token))
  put('chart-name', token.name)
  put('chart-symbol', token.symbol)
  if (!same) bars = token === featured[0] && period === '1D' ? snapshot.bars : []
  put('live-state', bars.length ? 'Updating' : 'Loading')
  by('live-state').classList.remove('live')
  by('periods').dataset.loaded = period
  draw()
  const [interval, count] = periods[period]
  try {
    const result = await get(
      'https://datapi.jup.ag/v2/charts/' +
        token.id +
        '?interval=' +
        interval +
        '&candles=' +
        count +
        '&to=' +
        Date.now(),
    )
    if (id !== requestId) return
    const series: Bar[] = result.candles
      .filter((b: Bar) => [b.open, b.close, b.low, b.high, b.time].every((v) => Number.isFinite(v) && v > 0))
      .slice(-count)
    if (series.length < 2) throw new Error()
    bars = series
    if (Date.now() - bars.at(-1)!.time * 1000 < (bars.at(-1)!.time - bars.at(-2)!.time) * 1000 + 180000) {
      put('live-state', 'Updated ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
      by('live-state').classList.add('live')
    } else put('live-state', 'Last trade ' + new Date(bars.at(-1)!.time * 1000).toLocaleDateString())
  } catch {
    if (id !== requestId) return
    put(
      'live-state',
      bars.length ? 'Snapshot ' + new Date(bars.at(-1)!.time * 1000).toLocaleDateString() : 'Retry chart',
    )
  }
  draw()
}
for (const item of document.querySelectorAll<HTMLButtonElement>('[data-period]'))
  item.onclick = () => {
    period = item.dataset.period!
    for (const btn of document.querySelectorAll('[data-period]'))
      btn.setAttribute('aria-pressed', String(btn === item))
    void loadChart(selected)
  }
for (const id of ['line', 'candles'])
  button(id).onclick = () => {
    candleMode = id === 'candles'
    for (const btn of ['line', 'candles']) by(btn).setAttribute('aria-pressed', String(btn === id))
    draw()
  }
