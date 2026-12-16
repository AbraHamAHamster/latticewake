import type { Receipt } from '../src/approvals.ts'

export function saveApproval(proof: Receipt) {
  const anchor = document.createElement('a')
  const file = new Blob([JSON.stringify(proof)], { type: 'application/json' })
  anchor.href = URL.createObjectURL(file)
  anchor.download = 'latticewake-' + proof.action + '-proof.json'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 2000)
}
