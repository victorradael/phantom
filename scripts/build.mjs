// Bundles the TUI into a single self-contained ESM file (only Node.js >= 20 required).
import { build } from 'esbuild'
import { readFileSync, chmodSync } from 'fs'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const outfile = 'dist/phantom.mjs'

// Ink only connects to React DevTools when DEV=true; replace it with an empty stub
const stubDevtools = {
    name: 'stub-react-devtools',
    setup(b) {
        b.onResolve({ filter: /^react-devtools-core$/ }, () => ({ path: 'react-devtools-core', namespace: 'stub' }))
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default { initialize() {}, connectToDevTools() {} }', loader: 'js' }))
    }
}

await build({
    entryPoints: ['src/tui/main.jsx'],
    outfile,
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    jsx: 'automatic',
    minify: process.env.NODE_ENV === 'production',
    legalComments: 'none',
    plugins: [stubDevtools],
    define: {
        'process.env.NODE_ENV': '"production"',
        __PHANTOM_VERSION__: JSON.stringify(version)
    },
    banner: {
        js: [
            '#!/usr/bin/env node',
            "import { createRequire as __phantomCreateRequire } from 'module';",
            'const require = __phantomCreateRequire(import.meta.url);'
        ].join('\n')
    }
})

chmodSync(outfile, 0o755)
console.log(`Built ${outfile} (v${version})`)
