import { stat, readFile } from 'node:fs/promises'
import { MAX_FILE, inspectProof } from '../src/protocol.ts'
import { Sandbox } from '../src/sandbox.ts'

try {
  const path = process.argv[2]
  if (!path || (process.argv[3] && process.argv[3] !== '--execute')) {
    throw new Error('Usage: npm run verify -- proof.json [--execute]')
  }
  const info = await stat(path)
  if (!info.isFile() || info.size > MAX_FILE) throw new Error('Expected a proof file up to 24 KiB')
  const { proof, valid, sender, feePayer, digest } = inspectProof(JSON.parse(await readFile(path, 'utf8')))
  console.table({ sender, feePayer })
  if (!valid) throw new Error('Invalid signatures')
  console.log('Verified message SHA-256', digest)
  console.log('Transfer (lamports)', proof.lamports, 'to', proof.recipient)
  if (process.argv[3] === '--execute') {
    // Only replay into a *fresh* VM with disposable balances.
    const chain = new Sandbox(proof.sender, proof.feePayer)
    console.log(chain.submit(proof))
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Rejected proof')
  process.exitCode = 1
}
