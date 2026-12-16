import { utf8ToBytes, bytesToHex } from '@noble/hashes/utils.js'
import { sha256 } from '@noble/hashes/sha2.js'

export type Metadata = { name: string; symbol: string; image: string; description: string; website?: string }
export function ipfsUrl(value: string) {
  const cid = value.trim().replace(/^(?:ipfs:\/\/|https:\/\/(?:ipfs\.io|gateway\.pinata\.cloud|[a-z0-9-]+\.mypinata\.cloud)\/ipfs\/)/i, '')
  if (!/^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{58})$/.test(cid)) {
    throw new Error('Enter a public IPFS file CID or an IPFS link to a single file.')
  }
  return 'https://ipfs.io/ipfs/' + cid
}

function field(input: unknown, key: string, bytes: number, required = true) {
  if (typeof input !== 'string' || (required && !input.trim()) || utf8ToBytes(input).length > bytes ||
      /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(input)) {
    throw new Error(key + ' must be ' + (required ? '1–' : 'at most ') + bytes + ' UTF-8 bytes.')
  }
  return input
}
export function labels(name: string, symbol: string) {
  field(name, 'Name', 32)
  field(symbol, 'Symbol', 10)
  if (name !== name.trim() || /[\n\t]/.test(name)) throw new Error('Use a single line for the name without surrounding spaces.')
  if (!/^[A-Za-z0-9]{1,10}$/.test(symbol)) throw new Error('Use 1–10 letters or numbers for the symbol.')
  return { name, symbol }
}
export type Details = Omit<Metadata, 'image'>
export function details(input: unknown): Details {
  if (!input || typeof input !== 'object') throw new Error('Expected a metadata JSON object.')
  const data = input as Record<string,string>
  const names = labels(data.name, data.symbol)
  const description = field(data.description ?? '', 'Description', 1000, false)
  if (data.website) {
    const website = field(data.website, 'Website', 300)
    const url = new URL(website)
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Use an HTTPS website URL.')
    return { ...names, description, website }
  }
  return { ...names, description }
}

export function metadata(input: unknown): Metadata {
  const result = details(input)
  const image = ipfsUrl(field((input as Metadata).image, 'Image URI', 256))
  return { ...result, image }
}
export const MAX_IMAGE = 2 * 1024 * 1024

export function imageType(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > MAX_IMAGE) throw new Error('Choose an image up to 2 MiB.')
  const header = bytesToHex(bytes.subarray(0,8))
  if (header.startsWith('ffd8ff')) return 'image/jpeg'
  if (header === '89504e470d0a1a0a') return 'image/png'
  throw new Error('Select a PNG or JPEG image.')
}

// A separate human-readable approval binds a public upload to one origin,
// one creator, the image and all metadata. It cannot authorize a transaction.
export function pinApproval(origin: string, creator: string, time: number, info: Details, bytes: Uint8Array) {
  return utf8ToBytes([
    'Latticewake public IPFS upload', 'Site ' + origin, 'Wallet ' + creator,
    'Publish ' + info.name + ' (' + info.symbol + ') on Pinata.',
    'Metadata SHA-256 ' + bytesToHex(sha256(utf8ToBytes(JSON.stringify(details(info))))),
    'Image SHA-256 ' + bytesToHex(sha256(bytes)),
    'Issued ' + new Date(time).toISOString(), 'Valid for 2 minutes. No SOL transfer.',
  ].join('\n'))
}

export function pinataGateway(uri: string) {
  return ipfsUrl(uri).replace('https://ipfs.io/', 'https://gateway.pinata.cloud/')
}

export async function loadMetadata(value: string, request: typeof fetch = fetch) {
  const uri = ipfsUrl(value)
  const max = 32 * 1024
  let response
  let gateway = uri
  for (gateway of [uri, pinataGateway(uri)]) {
    try {
      response = await request(gateway, {
        signal: AbortSignal.timeout(12000), credentials: 'omit', referrerPolicy: 'no-referrer',
      })
      if (response.ok && response.body) break
      await response.body?.cancel()
    } catch { /* the other public gateway can still serve this CID */ }
  }
  if (!response?.ok || !response.body) throw new Error('Metadata unavailable. Check the CID and wait for IPFS propagation.')
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  let text = ''
  while (true) {
    const { value: chunk, done } = await reader.read()
    if (done) break
    size += chunk.length
    if (size > max) {
      await reader.cancel()
      throw new Error('Metadata is larger than 32 KiB. Use the CID for the JSON file.')
    }
    text += decoder.decode(chunk, { stream: true })
  }
  let json
  try { json = JSON.parse(text + decoder.decode()) }
  catch { throw new Error('Use the CID of a valid metadata JSON file.') }
  return { ...metadata(json), uri, gateway }
}
