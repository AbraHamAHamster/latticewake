import {
  address,
  blockhash,
  pipe,
  getAddressEncoder,
  getBase58Decoder,
  getBase64Decoder,
  getBase64Encoder,
  getProgramDerivedAddress,
  getTransactionEncoder,
  compileTransaction,
  createTransactionMessage,
  appendTransactionMessageInstructions,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Instruction,
} from '@solana/kit'
import { equalBytes } from '@noble/curves/utils.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { MAINNET, TOKEN, rpc, type Rpc } from './pump.ts'
import { withApprovals, signedReceipt } from './approvals.ts'

export const SOL = 'So11111111111111111111111111111111111111112'
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const SPL = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
const SYSTEM = address('11111111111111111111111111111111')
const ATA = address('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')
const JUP = address('JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4')
const API = 'https://api.jup.ag/swap/v1/'
type Asset = { id: string; decimals: number }
export type Order = { pay: Asset; receive: Asset; amount: bigint; bps: number }
type Route = { swapInfo: { label: string; inputMint: string; outputMint: string }; bps: number }
export type Quote = {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  otherAmountThreshold: string
  swapMode: string
  slippageBps: number
  routePlan: Route[]
  instructionVersion: string
  platformFee: unknown
  priceImpactPct: string
}
type Account = { owner: string; lamports: number; data: [string, string] }
type Accounts = { value: (Account | null)[] }
type RouteInstruction = {
  programId: string
  data: string
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]
}
const base64 = (x: string) => Uint8Array.from(getBase64Encoder().encode(x))
const raw = (x: Address) => Uint8Array.from(getAddressEncoder().encode(x))
const read = (address: Address) => ({ address, role: 0 as const })
const write = (address: Address) => ({ address, role: 1 as const })
const signer = (address: Address) => ({ address, role: 3 as const })
const max = (1n << 64n) - 1n
const confirmed = { commitment: 'confirmed' }
const fail = (message: string): never => {
  throw new Error(message)
}

export function units(value: string, decimals: number) {
  if (
    value.length > 35 ||
    !/^\d+(\.\d*)?$/.test(value) ||
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > 12
  ) {
    throw new Error('Enter a valid amount.')
  }
  const [whole, fraction = ''] = value.split('.')
  if (fraction.length > decimals) throw new Error('Use up to ' + decimals + ' decimal places.')
  const n = BigInt(whole + fraction.padEnd(decimals, '0'))
  if (n <= 0n || n > max) throw new Error('Amount out of range.')
  return n
}
export function formatUnits(n: bigint, decimals: number) {
  if (!decimals) return String(n)
  const digits = n.toString().padStart(decimals + 1, '0')
  return (digits.slice(0, -decimals) + '.' + digits.slice(-decimals)).replace(/\.?0+$/, '')
}

export function validateQuote(order: Order, quote: Quote) {
  const { pay, receive, amount, bps } = order
  const route = quote.routePlan?.[0]
  if (
    pay.id === receive.id ||
    amount <= 0n ||
    amount > max ||
    ![10, 50, 100, 200].includes(bps) ||
    quote.inputMint !== pay.id ||
    quote.outputMint !== receive.id ||
    quote.inAmount !== String(amount) ||
    quote.swapMode !== 'ExactIn' ||
    quote.slippageBps !== bps ||
    quote.platformFee ||
    quote.instructionVersion !== 'V2' ||
    quote.routePlan?.length !== 1 ||
    route.bps !== 10000 ||
    route.swapInfo.inputMint !== pay.id ||
    route.swapInfo.outputMint !== receive.id
  ) {
    throw new Error('No matching direct swap route.')
  }
  const output = BigInt(quote.outAmount)
  const minimum = (output * BigInt(10000 - bps)) / 10000n
  const threshold = BigInt(quote.otherAmountThreshold)
  if (
    minimum <= 0n ||
    output > max ||
    threshold < minimum ||
    threshold > minimum + 1n ||
    !Number.isFinite(Number(quote.priceImpactPct))
  )
    throw new Error('Unexpected output or slippage.')
  return minimum
}
async function jupiter(path: string, request: typeof fetch, body?: object) {
  const res = await request(API + path, {
    signal: AbortSignal.timeout(14000),
    credentials: 'omit',
    redirect: 'error',
    ...(body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })
  if (!res.ok)
    throw new Error(
      res.status === 429
        ? 'Quote limit reached. Try again in a minute.'
        : 'No direct route available. Try another pair or amount.',
    )
  return res.json()
}
export async function getQuote(order: Order, request: typeof fetch = fetch): Promise<Quote> {
  const params = new URLSearchParams({
    inputMint: order.pay.id,
    outputMint: order.receive.id,
    amount: String(order.amount),
    slippageBps: String(order.bps),
    onlyDirectRoutes: 'true',
    asLegacyTransaction: 'true',
    instructionVersion: 'V2',
    maxAccounts: '28',
  })
  const quote = await jupiter('quote?' + params, request)
  validateQuote(order, quote)
  return quote
}
function mintProgram(asset: Asset, account: Account | null) {
  if (!account || (account.owner !== SPL && account.owner !== TOKEN)) return fail('Unsupported token program.')
  const bytes = base64(account.data[0])
  if (bytes.length < 82 || bytes[44] !== asset.decimals || bytes[45] !== 1)
    throw new Error('Token decimals or initialization mismatch.')
  return address(account.owner)
}
async function associated(owner: Address, id: string, program: Address) {
  return (
    await getProgramDerivedAddress({ programAddress: ATA, seeds: [raw(owner), raw(program), raw(address(id))] })
  )[0]
}
const accountData = (a: Account) => base64(a.data[0])
function tokenBalance(a: Account | null, asset: Asset, owner: Address, program: Address) {
  if (!a) return 0n
  const b = accountData(a)
  if (
    a.owner !== program ||
    b.length < 165 ||
    !equalBytes(b.subarray(0, 32), raw(address(asset.id))) ||
    !equalBytes(b.subarray(32, 64), raw(owner)) ||
    b[108] !== 1 ||
    b[72] !== 0 ||
    b[129] !== 0
  ) {
    throw new Error('Unexpected token account ownership, permissions or state.')
  }
  return new DataView(b.buffer).getBigUint64(64, true)
}
export async function balance(owner: Address, asset: Asset, call: Rpc = rpc) {
  if (asset.id === SOL) return BigInt((await call<{ value: number }>('getBalance', [owner, confirmed])).value)
  const mint = await call<{ value: Account }>('getAccountInfo', [asset.id, { ...confirmed, encoding: 'base64' }])
  const program = mintProgram(asset, mint.value)
  const ata = await associated(owner, asset.id, program)
  const a = await call<{ value: Account | null }>('getAccountInfo', [ata, { ...confirmed, encoding: 'base64' }])
  return tokenBalance(a.value, asset, owner, program)
}

// Accept only Jupiter's direct route_v2. Build wrap, ATA, cleanup, memo and
// the transaction locally. Never sign an API-provided serialized transaction.
function routeInstruction(
  ix: RouteInstruction,
  order: Order,
  quote: Quote,
  owner: Address,
  accounts: Address[],
  programs: Address[],
): Instruction {
  const data = base64(ix.data)
  const d = new DataView(data.buffer)
  const expected = [
    owner,
    ...accounts,
    order.pay.id,
    order.receive.id,
    ...programs,
    JUP,
    'D8cy77BBepLMngZx6ZukaTff5hCt1HrWyKk3Hnd9oitf',
    JUP,
  ]
  if (
    ix.programId !== JUP ||
    ix.accounts.length > 45 ||
    ix.accounts.length < 11 ||
    expected.some((key, i) => ix.accounts[i]?.pubkey !== key) ||
    !ix.accounts[0].isSigner ||
    !ix.accounts[1].isWritable ||
    !ix.accounts[2].isWritable ||
    data.length < 39 ||
    bytesToHex(data.subarray(0, 8)) !== 'bb64facc31c4af14' ||
    d.getBigUint64(8, true) !== order.amount ||
    d.getBigUint64(16, true) !== BigInt(quote.outAmount) ||
    d.getUint16(24, true) !== order.bps ||
    d.getUint32(26, true) !== 0 ||
    d.getUint32(30, true) !== 1 ||
    bytesToHex(data.slice(-4)) !== '10270001'
  )
    throw new Error('Jupiter instruction differs from the quote.')
  return {
    programAddress: JUP,
    data,
    accounts: ix.accounts.map((a) => {
      if (a.isSigner && a.pubkey !== owner) throw new Error('Unexpected additional signer.')
      return { address: address(a.pubkey), role: a.isSigner ? 2 : a.isWritable ? 1 : 0 }
    }),
  }
}

export async function previewSwap(
  order: Order,
  quote: Quote,
  owner: Address,
  call: Rpc = rpc,
  request: typeof fetch = fetch,
) {
  const minimum = validateQuote(order, quote)
  if (Math.abs(Number(quote.priceImpactPct)) > 0.05) throw new Error('Price impact exceeds 5%. Reduce the amount.')
  if ((await call<string>('getGenesisHash', [])) !== MAINNET) throw new Error('Expected Solana mainnet.')
  const readAccounts = async (keys: string[]) =>
    (await call<Accounts>('getMultipleAccounts', [keys, { ...confirmed, encoding: 'base64' }])).value
  const assets = [order.pay, order.receive]
  const [built, mints] = await Promise.all([
    jupiter('swap-instructions', request, {
      quoteResponse: quote,
      userPublicKey: owner,
      asLegacyTransaction: true,
      wrapAndUnwrapSol: true,
      useSharedAccounts: false,
      skipUserAccountsRpcCalls: true,
    }),
    readAccounts(assets.map((a) => a.id)),
  ])
  const programs = assets.map((a, i) => mintProgram(a, mints[i]))
  const atas = await Promise.all(assets.map((a, i) => associated(owner, a.id, programs[i])))
  const route = routeInstruction(built.swapInstruction, order, quote, owner, atas, programs)
  const writable = [
    ...new Set(route.accounts!.filter((a) => a.role === 1 && !atas.includes(a.address)).map((a) => a.address)),
  ]
  const [wallet, source, destination, ...others] = await readAccounts([owner, ...atas, ...writable])
  if (!wallet || wallet.owner !== SYSTEM || !Number.isSafeInteger(wallet.lamports))
    throw new Error('Fund this Solana wallet first.')
  for (const a of others) {
    if (a && (a.owner === SPL || a.owner === TOKEN) && equalBytes(accountData(a).slice(32, 64), raw(owner))) {
      throw new Error('Unexpected writable account belonging to this wallet.')
    }
  }
  const existing = [source, destination]
  const before = assets.map((a, i) => tokenBalance(existing[i], a, owner, programs[i]))
  if ((order.pay.id === SOL ? BigInt(wallet.lamports) : before[0]) < order.amount)
    throw new Error('Insufficient balance.')
  const instructions: Instruction[] = []
  // Leave any pre-existing wrapped SOL account alone. Create a temporary
  // associated account non-idempotently so a racing deposit aborts the swap.
  for (const [i, asset] of assets.entries()) {
    const native = asset.id === SOL
    if (native && existing[i])
      throw new Error(
        'A wrapped SOL account already exists. Unwrap it in your wallet before using native SOL here.',
      )
    if (native || (i === 1 && !destination)) {
      instructions.push({
        programAddress: ATA,
        accounts: [
          signer(owner),
          write(atas[i]),
          read(owner),
          read(address(asset.id)),
          read(SYSTEM),
          read(programs[i]),
        ],
        data: native ? new Uint8Array() : Uint8Array.of(1),
      })
    }
    if (native && i === 0) {
      const data = new Uint8Array(12)
      data[0] = 2
      new DataView(data.buffer).setBigUint64(4, order.amount, true)
      instructions.push(
        { programAddress: SYSTEM, accounts: [signer(owner), write(atas[i])], data },
        { programAddress: SPL, accounts: [write(atas[i])], data: Uint8Array.of(17) },
      )
    }
  }
  instructions.push(route)
  const native = assets.findIndex((a) => a.id === SOL)
  if (native >= 0)
    instructions.push({
      programAddress: SPL,
      accounts: [write(atas[native]), write(owner), signer(owner)],
      data: Uint8Array.of(9),
    })
  const { value: life } = await call<{ value: { blockhash: string; lastValidBlockHeight: number } }>(
    'getLatestBlockhash',
    [confirmed],
  )
  const tx = withApprovals('swap', (memo) => {
    const compiled = pipe(
      createTransactionMessage({ version: 'legacy' }),
      (tx) => setTransactionMessageFeePayer(owner, tx),
      (tx) =>
        setTransactionMessageLifetimeUsingBlockhash(
          { blockhash: blockhash(life.blockhash), lastValidBlockHeight: BigInt(life.lastValidBlockHeight) },
          tx,
        ),
      (tx) => appendTransactionMessageInstructions([...instructions, memo], tx),
      (tx) => compileTransaction(tx),
    )
    const wire = Uint8Array.from(getTransactionEncoder().encode(compiled))
    if (wire.length > 1232 || wire[0] !== 1)
      throw new Error('This route is too large. Refresh the quote or try another pair.')
    return { wire, expires: life.lastValidBlockHeight }
  })
  const sim = await call<{
    value: { err: unknown; accounts: (Account | null)[]; preBalances?: number[]; fee?: number }
  }>('simulateTransaction', [
    getBase64Decoder().decode(tx.wire),
    {
      ...confirmed,
      encoding: 'base64',
      sigVerify: false,
      accounts: { addresses: [owner, ...atas], encoding: 'base64' },
    },
  ])
  if (sim.value.err || !sim.value.accounts?.[0])
    throw new Error('Simulation failed. Check SOL for rent and fees, then refresh the quote.')
  const [post, from, to] = sim.value.accounts
  const fee = BigInt(sim.value.fee ?? 5000)
  const rent = !destination && order.receive.id !== SOL ? BigInt(to?.lamports ?? 0) : 0n
  const nativeDelta = BigInt(post.lamports) - BigInt(sim.value.preBalances?.[0] ?? wallet.lamports) + fee + rent
  const spent = native === 0 ? -nativeDelta : before[0] - tokenBalance(from, order.pay, owner, programs[0])
  const received = native === 1 ? nativeDelta : tokenBalance(to, order.receive, owner, programs[1]) - before[1]
  if (
    spent !== order.amount ||
    received < minimum ||
    fee > 50000n ||
    rent > 10000000n ||
    (native === -1 && nativeDelta !== 0n) ||
    (native >= 0 && (sim.value.accounts[native + 1]?.lamports ?? 0) !== 0)
  ) {
    throw new Error('Simulated balance changes differ from the quoted swap.')
  }
  return { ...tx, minimum, received, fee, rent, owner }
}
export type SwapReview = Awaited<ReturnType<typeof previewSwap>>
export function verifySwap(review: SwapReview, signed: Uint8Array) {
  if (signed[0] !== 1 || !equalBytes(review.wire.subarray(65), signed.subarray(65)))
    throw new Error('The wallet changed the swap. Nothing sent.')
  const proof = signedReceipt(signed, review.approvals)
  return { proof, signature: getBase58Decoder().decode(signed.slice(1, 65)), encoded: proof.wire }
}
