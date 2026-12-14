import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const DIST_DIR = path.resolve(process.cwd(), 'dist')
const MIN_BYTES = 256
const COMPRESSIBLE_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.css',
  '.html',
  '.svg',
  '.json',
  '.txt',
  '.xml',
])

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await walk(fullPath)))
    } else if (entry.isFile()) {
      files.push(fullPath)
    }
  }
  return files
}

async function main() {
  const files = await walk(DIST_DIR)
  let compressedCount = 0
  let rawBytes = 0
  let brBytes = 0
  let gzBytes = 0

  for (const file of files) {
    const ext = path.extname(file).toLowerCase()
    if (!COMPRESSIBLE_EXTENSIONS.has(ext)) continue
    const info = await stat(file)
    if (info.size < MIN_BYTES) continue

    const source = await readFile(file)
    const br = brotliCompressSync(source, {
      params: {
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
        [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
        [constants.BROTLI_PARAM_SIZE_HINT]: source.length,
      },
    })
    const gz = gzipSync(source, { level: 9 })

    rawBytes += source.length
    if (br.length < source.length) {
      await writeFile(`${file}.br`, br)
      brBytes += br.length
    } else {
      brBytes += source.length
    }
    if (gz.length < source.length) {
      await writeFile(`${file}.gz`, gz)
      gzBytes += gz.length
    } else {
      gzBytes += source.length
    }
    compressedCount += 1
  }

  console.log(
    `Pre-compressed ${compressedCount} files: raw ${(rawBytes / 1024).toFixed(1)} KB -> br ${(brBytes / 1024).toFixed(1)} KB, gz ${(gzBytes / 1024).toFixed(1)} KB`,
  )
}

await main()
