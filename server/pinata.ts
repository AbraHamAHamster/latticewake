import { ed25519 } from '@noble/curves/ed25519.js'
import { hexToBytes } from '@noble/hashes/utils.js'
import { getBase58Encoder } from '@solana/kit'
import { details, imageType, ipfsUrl, MAX_IMAGE, pinApproval } from '../src/metadata.ts'

export type PinEnv = { PINATA_JWT?: string; PINATA_CREATORS?: string }
function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function upload(jwt: string, file: Blob, filename: string, request: typeof fetch) {
  const body = new FormData()
  body.append('network', 'public')
  body.append('file', file, filename)
  const response = await request('https://uploads.pinata.cloud/v3/files', {
    method: 'POST', headers: { Authorization: 'Bearer ' + jwt },
    redirect: 'error', signal: AbortSignal.timeout(30000), body,
  })
  if (!response.ok) throw new Error('Pinata rejected upload.')
  const result = await response.json() as { data: { cid: string } }
  return ipfsUrl(result.data.cid)
}

export async function pinApi(req: Request, env: PinEnv, request: typeof fetch = fetch) {
  const url = new URL(req.url)
  const allowed = new Set((env.PINATA_CREATORS ?? '').split(',').map(v => v.trim()).filter(Boolean))
  const enabled = !!env.PINATA_JWT && allowed.size > 0
  if (req.method === 'GET') {
    return json({ enabled: enabled && allowed.has(url.searchParams.get('creator') ?? '') })
  }
  if (req.method !== 'POST') return json({error:'Unsupported method.'}, 405)
  if (!enabled) return json({error:'Direct uploads are not configured.'}, 503)
  const creator = req.headers.get('X-Creator') ?? ''
  if (req.headers.get('Origin') !== url.origin || !allowed.has(creator)) {
    return json({error:'This wallet cannot use hosted uploads.'}, 403)
  }
  const length = Number(req.headers.get('Content-Length'))
  if (!Number.isSafeInteger(length) || length <= 0 || length > MAX_IMAGE + 16384) return json({error:'Invalid size.'}, 413)
  const time = Number(req.headers.get('X-Issued'))
  if (!Number.isSafeInteger(time) || time > Date.now() + 10000 || time < Date.now() - 120000) {
    return json({error:'Upload approval expired.'}, 403)
  }

  let info, image, type
  try {
    const data = await req.formData()
    info = details(JSON.parse(String(data.get('metadata'))))
    image = data.get('image')
    if (!(image instanceof Blob)) throw new Error()
    const bytes = new Uint8Array(await image.arrayBuffer())
    type = imageType(bytes)
    const key = Uint8Array.from(getBase58Encoder().encode(creator))
    const sig = hexToBytes(req.headers.get('X-Approval') ?? '')
    if (!ed25519.verify(sig, pinApproval(url.origin, creator, time, info, bytes), key, { zip215: false })) {
      return json({error:'Invalid wallet approval.'}, 403)
    }
  } catch {
    return json({error:'Invalid upload or approval.'}, 400)
  }

  try {
    const imageUrl = await upload(env.PINATA_JWT!, image.slice(0, image.size, type), type === 'image/png' ? 'coin.png' : 'coin.jpg', request)
    const record = { ...info, image: imageUrl, showName: true }
    const uri = await upload(env.PINATA_JWT!, new Blob([JSON.stringify(record)], { type: 'application/json' }), 'metadata.json', request)
    return json({ ...record, uri })
  } catch {
    return json({error:'Pinata upload failed. Check the pinned files before retrying.'}, 502)
  }
}
