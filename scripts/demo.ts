import { writeFile } from 'node:fs/promises'
import { createSigner, createDraft, approve, assemble } from '../src/protocol.ts'
import { Sandbox } from '../src/sandbox.ts'

const sender = createSigner()
const payer = createSigner()
const chain = new Sandbox(sender.identity, payer.identity)
const draft = createDraft(sender.identity, payer.identity, 250_000_000)
const proof = assemble(draft, approve(draft, 'sender', sender), approve(draft, 'feePayer', payer))
const result = chain.submit(proof)
console.log('Two ML-DSA-44 approvals verified. Local LiteSVM transaction', result.signature)
console.table({ before: result.before, after: result.after })
console.log('Fee charged to fee payer (lamports)', result.fee)
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(proof, null, 2), { flag: 'wx' })
