import { resolve } from 'node:path'
import configs from '../../tsdown.config.ts'

const configured = process.env.LIANGXIANG_REHEARSAL_PAIRED_PORTS
const ports = configured ? configured.split(',').map(Number) : []
if (configured && (ports.length !== 2 || new Set(ports).size !== 2 || ports.some(p => !Number.isInteger(p) || p < 1 || p > 65535))) {
  throw new Error('Expected two distinct local rehearsal ports')
}

export default {
  ...configs[2],
  define: { ...configs[2]?.define, __LIANGXIANG_REHEARSAL_PAIRED_PORTS__: JSON.stringify(ports) },
  entry: { client: resolve('src/client/index.ts') },
  outDir: process.env.LIANGXIANG_REHEARSAL_UI_OUT || resolve('dist/rehearsal-ui'),
  plugins: [{
    name: 'private-pond-controls',
    resolveId(source: string, importer?: string) {
      if (source === './Panel.tsx' && importer?.endsWith('/src/client/Badge.tsx')) return resolve('scripts/rehearsal-ui/Panel.tsx')
    },
  }],
}
