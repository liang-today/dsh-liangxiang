#!/usr/bin/env node
/** Report payload growth and verify that the built client loads in DSH. */
import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { runInNewContext } from 'node:vm'
import { createRequire } from 'node:module'

const client = await readFile(new URL('../lib/client.js', import.meta.url))
// Project reference sizes. Review growth against the installed UI and report it.
const rawReference = 740_000
const gzipReference = 430_000
const gzipBytes = gzipSync(client, { level: 9 }).byteLength

const size = bytes => bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(2)} MB` : `${(bytes / 1_000).toFixed(2)} KB`
console.log(`client.js: ${size(client.byteLength)} raw, ${size(gzipBytes)} gzip`)
if (client.byteLength > rawReference || gzipBytes > gzipReference) {
  console.warn(
    `client.js exceeds the project reference (raw ${size(rawReference)}, gzip ${size(gzipReference)}). `
      + 'Check dependency changes, compare installed loading and interactions, and record the impact before updating the reference.',
  )
}

// Output minification must preserve the DSH wrapper; an ESM export or a broken
// factory can fit the byte budget and still fail every installed WebUI at boot.
let loaded
runInNewContext(client.toString('utf8'), {
  window: { __ModuleLoader__: { load: value => { loaded = value } } },
})
if (loaded?.id !== 'dsh-liangxiang' || typeof loaded.factory !== 'function') {
  throw new Error('client.js must register the DSH CommonJS factory')
}
const plugin = loaded.factory(createRequire(import.meta.url))
if (typeof plugin?.apply !== 'function' || !Array.isArray(plugin.inject) || !plugin.inject.includes('slots')) {
  throw new Error('client.js must export the DSH apply function and slots injection')
}
