import { pinApi, type PinEnv } from './pinata.ts'

// The build embeds only the versioned public files. No server environment
// variables or local files enter the browser bundle.
declare const PUBLIC_FILES: Record<string, [string, string]>
const files = PUBLIC_FILES
function decode(encoded: string) {
  const binary = atob(encoded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
export default {
  async fetch(request: Request, env: PinEnv) {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/pinata') return pinApi(request, env)
    const key = pathname === '/' ? '/index.html' : pathname
    if (!Object.hasOwn(files, key)) return new Response('Not found', { status: 404 })
    if (!['HEAD','GET'].includes(request.method)) return new Response(null, { status: 405 })
    const [type, contents] = files[key]
    const headers = new Headers({
      'Content-Type': type, 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': key.startsWith('/assets/') ? 'public,max-age=31536000,immutable' : 'no-cache',
      'Referrer-Policy': 'no-referrer',
    })
    if (key.endsWith('.zip')) headers.set('Content-Disposition', 'attachment; filename="latticewake.zip"')
    const body = request.method === 'HEAD' ? null : decode(contents)
    return new Response(body, { headers })
  },
}
