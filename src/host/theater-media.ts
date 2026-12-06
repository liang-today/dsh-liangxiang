import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { TheaterProgram } from '../shared/theater.ts'

const pending = new Map<string, Promise<Buffer>>()
const valid = (media: Buffer, program: TheaterProgram): boolean =>
  media.length === program.bytes && createHash('sha256').update(media).digest('hex') === program.sha256

/** A short or interrupted transfer can resume on the mirror. Publish only verified whole files. */
export async function fetchTheaterMedia(program: TheaterProgram, request: typeof fetch = fetch): Promise<Buffer> {
  const target = Buffer.alloc(program.bytes)
  let offset = 0
  const base = '/liang-today/dsh-liangxiang/releases/download/' + encodeURIComponent(program.tag) + '/'
  const mirror = 'https://github.com' + base + encodeURIComponent(program.githubFile)
  const sources = ['https://gitcode.com' + base + encodeURIComponent(program.gitcodeFile), mirror, mirror]
  for (const source of sources) {
    const stop = new AbortController()
    // Larger films may take longer than the original samples. Keep making progress on a slow link.
    const idle = setTimeout(() => stop.abort(), 18_000)
    const deadline = setTimeout(() => stop.abort(), 5 * 60_000)
    try {
      const response = await request(source, { headers: offset ? { Range: 'bytes=' + offset + '-' } : {}, signal: stop.signal })
      idle.refresh()
      if (response.status === 200) offset = 0
      else if (response.status !== 206 || response.headers.get('content-range') !== 'bytes ' + offset + '-' + (program.bytes - 1) + '/' + program.bytes) {
        throw new Error('unavailable media range')
      }
      if (!response.body) continue
      const reader = response.body.getReader()
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (value.length > program.bytes - offset) { offset = 0; throw new Error('oversize media') }
          idle.refresh()
          target.set(value, offset)
          offset += value.length
        }
      } finally { reader.releaseLock() }
      if (offset === program.bytes && valid(target, program)) return target
    } catch { /* Try the next mirror, retaining only this in-memory prefix. */ }
    finally { stop.abort(); clearTimeout(idle); clearTimeout(deadline) }
    if (offset >= program.bytes) offset = 0
  }
  throw new Error('节目暂时下载失败，稍后可重试。')
}

export function theaterMedia(program: TheaterProgram, directory = join(process.env.DSH_HOME?.trim() || join(homedir(), '.dsh'), 'cache', 'liangxiang', 'theater'), request: typeof fetch = fetch): Promise<Buffer> {
  const file = join(directory, program.sha256 + '.mp4')
  const existing = pending.get(file)
  if (existing) return existing
  const task = (async () => {
    try {
      if ((await stat(file)).size === program.bytes) {
        const media = await readFile(file)
        if (valid(media, program)) return media
      }
    } catch { /* First play or missing cache. */ }
    const media = await fetchTheaterMedia(program, request)
    const temporary = file + '.' + randomUUID() + '.tmp'
    try {
      await mkdir(directory, {recursive: true, mode: 0o700})
      await writeFile(temporary, media, {flag:'wx', mode:0o600})
      await rename(temporary, file)
    } catch { /* A read-only profile can still play verified bytes. */ }
    finally { await rm(temporary, {force:true}).catch(() => undefined) }
    return media
  })().finally(() => pending.delete(file))
  pending.set(file, task)
  return task
}
