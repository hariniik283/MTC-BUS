#!/usr/bin/env node
// Writes docs/openapi.json and docs/openapi.yaml (open them in https://editor.swagger.io or import into Postman).
//   npm run openapi
import fs from 'node:fs'
import { buildOpenApi } from '../src/openapi.js'

// Minimal YAML writer for plain JSON-like data. Strings use JSON quoting, which is valid YAML.
function toYaml(v, indent = 0) {
  const pad = '  '.repeat(indent)
  const scalar = x => (typeof x === 'string' ? JSON.stringify(x) : String(x))
  if (v === null || typeof v !== 'object') return scalar(v) + '\n'
  if (Array.isArray(v)) {
    if (!v.length) return '[]\n'
    return v.map(item => {
      if (item !== null && typeof item === 'object' && (Array.isArray(item) ? item.length : Object.keys(item).length)) {
        const inner = toYaml(item, indent + 1).split('\n')
        inner[0] = inner[0].trimStart()
        return `${pad}- ${inner.join('\n')}`.replace(/\n$/, '') + '\n'
      }
      return `${pad}- ${toYaml(item, indent + 1)}`
    }).join('')
  }
  const keys = Object.keys(v)
  if (!keys.length) return '{}\n'
  return keys.map(k => {
    const val = v[k]
    const key = /^[A-Za-z_][\w-]*$/.test(k) ? k : JSON.stringify(k)
    if (val !== null && typeof val === 'object' && (Array.isArray(val) ? val.length : Object.keys(val).length)) {
      return `${pad}${key}:\n${toYaml(val, indent + 1)}`
    }
    return `${pad}${key}: ${toYaml(val, indent + 1)}`
  }).join('')
}

const spec = buildOpenApi({ publicUrl: process.env.PUBLIC_URL || '' })
const out = new URL('../docs/', import.meta.url)
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(new URL('openapi.json', out), JSON.stringify(spec, null, 2) + '\n')
fs.writeFileSync(new URL('openapi.yaml', out), toYaml(spec))
console.log('Wrote docs/openapi.json and docs/openapi.yaml')
