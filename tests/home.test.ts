import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { meshGrid } from '../web/motion.ts'

test('the ring surface has a complete seam and no out-of-bounds vertices', () => {
  const { coords, indices } = meshGrid()
  assert.equal(coords.length, 289 * 65 * 2)
  assert.equal(indices.length, 288 * 64 * 6)
  assert.ok(indices.every((i) => i * 2 + 1 < coords.length))
  assert.deepEqual(Array.from(coords.slice(-2)), [288, 64])
})

test('root and existing links open the correct tools without fetching prices or connecting a wallet on the lab', async (t) => {
  const { window } = new JSDOM(readFileSync('web/index.html', 'utf8'), {
    url: 'https://example.test/',
    pretendToBeVisual: true,
  })
  t.after(() => window.close())
  const { document } = window
  const get = (id: string) => document.getElementById(id)!
  Object.assign(globalThis, {
    window,
    document,
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
    MutationObserver: window.MutationObserver,
  })
  const requests: string[] = []
  globalThis.fetch = async (url) => {
    requests.push(String(url))
    throw new Error('unexpected external request')
  }
  let walletAttempts = 0
  window.addEventListener('wallet-standard:app-ready', () => walletAttempts++)
  Object.defineProperty(window, 'matchMedia', {
    value: (query: string) => ({ matches: query.includes('prefers-reduced-motion') }),
  })
  await import(process.env.LAB_BUNDLE || '../web/main.ts')
  if (!process.env.LAB_BUNDLE) await import('../web/exchange.ts')
  assert.equal(get('lab').hidden, false)
  assert.equal(get('swap').hidden, true)
  assert.equal(get('markets').hidden, true)
  assert.equal(document.body.dataset.page, 'lab')
  assert.match(document.title, /Post-quantum transactions/)
  assert.equal(get('network-label').textContent, 'Sandbox')
  assert.deepEqual(
    [...document.querySelectorAll<HTMLAnchorElement>('#nav a')].map((el) => el.hash),
    ['#lab', '#launchpad', '#swap', '#explore'],
  )
  assert.equal(document.querySelector('nav a[aria-current]')!.getAttribute('href'), '#lab')
  assert.equal(document.documentElement.dataset.motion, 'paused')
  const motion = document.querySelector<HTMLButtonElement>('#lab .motion-switch')!
  assert.equal(motion.hidden, false)
  assert.equal(motion.getAttribute('aria-label'), 'Play animation')
  assert.ok(get('signing-rings').querySelector('img.still'))
  assert.equal(get('signing-rings').querySelector('canvas'), null)
  motion.click()
  assert.equal(document.documentElement.dataset.motion, 'playing')
  assert.equal(motion.getAttribute('aria-label'), 'Pause animation')
  motion.click()
  get('sign').click()
  assert.equal(get('results').dataset.result, 'valid')
  const go = (path: string) => {
    window.history.replaceState({}, '', path)
    window.dispatchEvent(new window.Event('hashchange'))
  }
  go('/#launchpad')
  assert.equal(get('launchpad').hidden, false)
  assert.equal(get('network-label').textContent, 'Mainnet')
  assert.equal(document.querySelector('#launchpad .motion-switch')!.getAttribute('aria-label'), 'Play animation')
  assert.equal(get('launch-check').textContent, 'ML-DSA-44')
  go('/')
  assert.equal(get('verdict').textContent, 'Verified')
  assert.equal(get('network-label').textContent, 'Sandbox')
  assert.equal(walletAttempts, 0)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.deepEqual(requests, [])
})

test('WebGL drawing pauses, responds to checks and shares one context with the token preview', async (t) => {
  const { window } = new JSDOM(readFileSync('web/index.html', 'utf8'), {
    url: 'https://example.test/',
    pretendToBeVisual: true,
  })
  t.after(() => window.close())
  const { document } = window
  Object.assign(globalThis, {
    window,
    document,
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
    MutationObserver: window.MutationObserver,
  })
  const frames = new Map<number, FrameRequestCallback>()
  let seq = 0
  window.requestAnimationFrame = (cb) => {
    frames.set(++seq, cb)
    return seq
  }
  window.cancelAnimationFrame = (id) => {
    frames.delete(id)
  }
  function advance(ms: number) {
    const callbacks = [...frames.values()]
    frames.clear()
    for (const cb of callbacks) cb(ms)
  }
  let contexts = 0
  const draws: number[] = []
  let pulse = 0
  const gl = new Proxy(
    {
      createProgram: () => ({}),
      createShader: () => ({}),
      getProgramParameter: () => true,
      uniform4f: (_loc: unknown, _time: number, _pitch: number, _yaw: number, strength: number) => {
        pulse = strength
      },
      drawElementsInstanced: (
        _type: unknown,
        count: number,
        _bits: unknown,
        _offset: number,
        instances: number,
      ) => {
        assert.equal(count, 288 * 64 * 6)
        draws.push(instances)
      },
    } as Record<string, unknown>,
    { get: (obj, k) => obj[String(k)] ?? (() => {}) },
  )
  Object.defineProperty(window, 'WebGL2RenderingContext', { value: class {} })
  Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
    value: () => {
      contexts++
      return gl
    },
  })
  await import((process.env.LAB_BUNDLE || '../web/main.ts') + '?scenes')
  assert.equal(draws.at(-1), 2)
  assert.ok(document.querySelector('#signing-rings canvas'))
  document.getElementById('sign')!.click()
  await new Promise((resolve) => setImmediate(resolve))
  advance(10000)
  assert.ok(pulse > 0)
  document.getElementById('tamper')!.click()
  await new Promise((resolve) => setImmediate(resolve))
  advance(10100)
  assert.ok(pulse < 0)
  document.querySelector<HTMLButtonElement>('#lab .motion-switch')!.click()
  const count = draws.length
  advance(10200)
  assert.equal(draws.length, count)
  window.history.replaceState({}, '', '/#launchpad')
  window.dispatchEvent(new window.Event('hashchange'))
  assert.equal(draws.at(-1), 1)
  assert.equal(contexts, 1)
  assert.ok(document.querySelector('#launch-token canvas'))
  assert.equal(document.querySelector('#signing-rings canvas'), null)
  document.getElementById('preview-image')!.hidden = false
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(frames.size, 0)
})
