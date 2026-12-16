import { readFileSync, writeFileSync } from 'node:fs'
import { zipSync } from 'fflate'

// Only publish the named project files. Keep environment, keys and local receipts out.
const names = [
  'README.md', 'docs/protocol.md', '.gitignore', 'package.json', 'package-lock.json', 'tsconfig.json',
  'src/protocol.ts', 'src/sandbox.ts', 'scripts/demo.ts', 'scripts/verify.ts', 'scripts/package.ts',
  'src/pump.ts', 'src/metadata.ts', 'server/index.ts', 'server/pinata.ts', 'scripts/worker.ts',
  'web/launch.ts', 'web/launch.css', 'docs/launchpad.md', 'tests/pump-create-v2.json',
  'tests/pump.test.ts', 'tests/launch.test.ts',
  'src/approvals.ts', 'src/swap.ts', 'web/download.ts', 'web/exchange.ts', 'web/exchange.css', 'web/market.ts', 'web/markets.json',
  'tests/home.test.ts', 'tests/swap.test.ts', 'tests/jupiter-route.json', 'docs/exchange.md',
  ...'SOL USDC JUP BONK PUMP RAY WIF USDT JTO PYTH ORCA JITOSOL'.split(' ').map(symbol => 'web/public/tokens/' + symbol + '.webp'),
  'tests/lab.test.ts', 'tests/transfer.test.ts', 'web/index.html', 'web/style.css', 'web/main.ts',
  'web/design.css', 'web/sculpture.ts', 'web/motion.ts', 'web/public/links.webp', 'web/public/token.webp',
  'web/public/mark.svg', 'web/public/protocol.svg', 'web/public/verification.svg', 'web/public/latticewake.png', 'web/public/THIRD-PARTY.txt',
]
const files = Object.fromEntries(names.map(name => ['latticewake/' + name, readFileSync(name)]))
writeFileSync('web/public/latticewake.zip', zipSync(files, { level: 6 }))
