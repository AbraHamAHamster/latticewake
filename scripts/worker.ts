import { build } from 'esbuild'
import { readFileSync, readdirSync } from 'node:fs'
import { extname } from 'node:path'

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.zip': 'application/zip',
}
const files: Record<string, [string,string]> = {}
for (const path of readdirSync('dist', { recursive: true, encoding: 'utf8', withFileTypes: true })) {
  if (!path.isFile()) continue
  const type = types[extname(path.name)]
  if (!type) throw new Error('Unexpected static file ' + path.name)
  const name = path.parentPath.replaceAll('\\', '/') + '/' + path.name
  files[name.slice('dist'.length)] = [type, readFileSync(name).toString('base64')]
}
await build({
  entryPoints: ['server/index.ts'], bundle: true, minify: true, platform: 'browser',
  format: 'esm', target: 'es2022', outfile: 'dist/server/index.js',
  define: { PUBLIC_FILES: JSON.stringify(files) },
})
