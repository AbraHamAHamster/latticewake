import { vertex, fragment } from './sculpture.ts'

// A single canvas travels between the lab and the token preview. If WebGL
// is unavailable, a still render of the same model stays in its place.
type Surface = {
  paint: (time: number, pitch: number, yaw: number, pulse: number, coin: boolean) => void
}

export function meshGrid() {
  const coords = new Uint16Array(65 * 289 * 2)
  for (let v = 0, n = 0; v <= 64; v++) {
    for (let u = 0; u <= 288; u++) {
      coords[n++] = u
      coords[n++] = v
    }
  }
  const grid = new Uint16Array(64 * 288 * 6)
  for (let j = 0, n = 0; j < 64; j++) {
    for (let i = 0; i < 288; i++) {
      const first = j * 289 + i
      grid[n++] = first
      grid[n++] = first + 1
      grid[n++] = first + 289
      grid[n++] = first + 1
      grid[n++] = first + 290
      grid[n++] = first + 289
    }
  }
  return { coords, indices: grid }
}

function createSurface(canvas: HTMLCanvasElement): Surface | undefined {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    depth: true,
    powerPreference: 'low-power',
  })
  if (!gl) return
  const program = gl.createProgram()
  if (!program) return
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) return
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return
  }
  gl.useProgram(program)
  const { coords, indices } = meshGrid()
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, coords, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.UNSIGNED_SHORT, false, 0, 0)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
  gl.enable(gl.DEPTH_TEST)
  const frame = gl.getUniformLocation(program, 'frame')
  const settings = gl.getUniformLocation(program, 'settings')
  return {
    paint(time, pitch, yaw, pulse, coin) {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.uniform4f(frame, time, pitch, yaw, pulse)
      gl.uniform2f(settings, coin ? 1 : 0, document.documentElement.dataset.theme === 'light' ? 1 : 0)
      gl.drawElementsInstanced(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0, coin ? 1 : 2)
    },
  }
}

export function mountMotion() {
  const rings = document.getElementById('signing-rings')!
  const token = document.getElementById('launch-token')!
  const scenes = [rings, token]
  const switches = Array.from(document.querySelectorAll<HTMLButtonElement>('.motion-switch'))
  const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  let paused = !!preference?.matches
  let tick = 0,
    last = 0,
    time = 0,
    pitch = 0,
    yaw = 0,
    impulse = 0
  let x = 0,
    y = 0,
    visible = false,
    failed = false
  let current: HTMLElement | undefined
  let surface: Surface | undefined
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')

  function updateSwitches() {
    document.documentElement.dataset.motion = paused ? 'paused' : 'playing'
    for (const item of switches) {
      item.title = paused ? 'Play animation' : 'Pause animation'
      item.setAttribute('aria-label', item.title)
      item.hidden = !surface && !failed
    }
  }
  function paint() {
    if (!surface || !current || !visible || document.hidden) return
    surface.paint(time, pitch, yaw, impulse, current === token)
    current.classList.add('rendered')
  }
  function frame(now: number) {
    tick = 0
    if (!visible || !current || paused || document.hidden || !surface) return
    const dt = Math.min(0.055, (now - last) / 1000)
    if (dt >= 0.031) {
      last = now
      time += dt
      const ease = 1 - Math.exp(-5 * dt)
      pitch += (y - pitch) * ease
      yaw += (x - yaw) * ease
      impulse *= Math.exp(-2.5 * dt)
      paint()
    }
    tick = window.requestAnimationFrame(frame)
  }
  function sync() {
    if (tick) window.cancelAnimationFrame(tick)
    tick = 0
    if (!current || !visible || document.hidden) return
    if (!surface && !failed) {
      try {
        if (window.WebGL2RenderingContext) surface = createSurface(canvas)
      } catch {
        /* Retain the still render and CSS motion. */
      }
      failed = !surface
      updateSwitches()
    }
    if (!surface) return
    if (canvas.parentElement !== current) current.prepend(canvas)
    const scale = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.max(1, Math.min(1280, Math.round(current.clientWidth * scale)))
    const height = Math.round(width * (current === rings ? 1.48 / 2.36 : 1))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    paint()
    last = window.performance.now()
    if (!paused) tick = window.requestAnimationFrame(frame)
  }
  function setPaused(value: boolean) {
    paused = value
    x = y = impulse = 0
    updateSwitches()
    sync()
  }
  for (const item of switches) item.onclick = () => setPaused(!paused)
  preference?.addEventListener?.('change', (event) => setPaused(event.matches))
  for (const host of scenes) {
    host.onpointermove = (event) => {
      if (paused || host !== current) return
      const box = host.getBoundingClientRect()
      const clamp = (v: number) => Math.min(1, Math.max(-1, v))
      x = clamp(((event.clientX - box.left) * 2) / box.width - 1) * (host === rings ? 0.24 : 0.48)
      y = clamp(((event.clientY - box.top) * 2) / box.height - 1) * (host === rings ? 0.135 : 0.3)
    }
    host.onpointerleave = host.onpointercancel = () => {
      x = y = 0
    }
  }
  const active =
    typeof IntersectionObserver === 'undefined'
      ? undefined
      : new IntersectionObserver((entries) => {
          for (const entry of entries) if (entry.target === current) visible = entry.isIntersecting
          sync()
        })
  const sizing = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(sync)
  const select = () => {
    const page = document.body.dataset.page
    const next =
      page === 'lab'
        ? rings
        : page === 'launchpad' && document.getElementById('preview-image')!.hidden
          ? token
          : undefined
    if (current === next) return
    active?.disconnect()
    sizing?.disconnect()
    current?.classList.remove('rendered')
    current = next
    visible = !!current && !active
    pitch = yaw = x = y = impulse = 0
    if (current) {
      active?.observe(current)
      sizing?.observe(current)
    }
    sync()
  }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    current?.classList.remove('rendered')
    surface = undefined
    failed = true
    sync()
  })
  canvas.addEventListener('webglcontextrestored', () => {
    failed = false
    sync()
  })
  new MutationObserver(select).observe(document.getElementById('preview-image')!, {
    attributes: true,
    attributeFilter: ['hidden'],
  })
  new MutationObserver(sync).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
  new MutationObserver(() => {
    if (paused || current !== rings || !visible) return
    const result = document.getElementById('results')!.dataset.result
    impulse = result === 'valid' ? 0.75 : result === 'invalid' ? -0.62 : 0
  }).observe(document.getElementById('results')!, { attributes: true, attributeFilter: ['data-result'] })
  window.addEventListener('hashchange', select)
  document.addEventListener('visibilitychange', sync)
  updateSwitches()
  select()
}
