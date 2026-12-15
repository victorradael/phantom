import { spawn, spawnSync } from 'child_process'
import { sanitizeUrl } from './url.js'

const hasCommand = (cmd) => {
    const probe = process.platform === 'win32' ? 'where' : 'which'
    return spawnSync(probe, [cmd], { stdio: 'ignore' }).status === 0
}

// Splits a user-provided command like `firefox --new-window` into argv.
const splitCommand = (command) => command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map((p) => p.replace(/^["']|["']$/g, '')) || []

function defaultOpener() {
    if (process.platform === 'darwin') return ['open']
    if (process.platform === 'win32') return ['rundll32', 'url.dll,FileProtocolHandler']
    return ['xdg-open']
}

/**
 * Opens an http(s) URL. `browserCommand` (from settings or $PHANTOM_BROWSER)
 * overrides the system default, e.g. `firefox` or `chromium --app`.
 * Terminal browsers (w3m, lynx, carbonyl…) take over the TTY — use runInTerminal.
 */
export function openUrl(rawUrl, browserCommand = process.env.PHANTOM_BROWSER || '') {
    const url = sanitizeUrl(rawUrl)
    if (!url) return Promise.resolve({ ok: false, error: 'URL inválida' })

    const [cmd, ...args] = browserCommand ? splitCommand(browserCommand) : defaultOpener()
    if (!cmd) return Promise.resolve({ ok: false, error: 'Comando de navegador inválido' })

    return new Promise((resolve) => {
        try {
            const child = spawn(cmd, [...args, url], { detached: true, stdio: 'ignore' })
            child.on('error', (err) => resolve({ ok: false, error: `${cmd}: ${err.message}` }))
            child.on('spawn', () => {
                child.unref()
                resolve({ ok: true })
            })
        } catch (err) {
            resolve({ ok: false, error: err.message })
        }
    })
}

/**
 * Runs a terminal browser attached to the current TTY and resolves when it exits.
 */
export function runInTerminal(command, rawUrl) {
    const url = sanitizeUrl(rawUrl)
    if (!url) return Promise.resolve({ ok: false, error: 'URL inválida' })
    const [cmd, ...args] = splitCommand(command)
    return new Promise((resolve) => {
        const child = spawn(cmd, [...args, url], { stdio: 'inherit' })
        child.on('error', (err) => resolve({ ok: false, error: `${cmd}: ${err.message}` }))
        child.on('exit', () => resolve({ ok: true }))
    })
}

const clipboardCommands = () => [
    process.env.WAYLAND_DISPLAY && ['wl-copy'],
    process.env.DISPLAY && ['xclip', '-selection', 'clipboard'],
    process.env.DISPLAY && ['xsel', '--clipboard', '--input'],
    process.platform === 'darwin' && ['pbcopy'],
    ['clip.exe'],
    process.platform === 'win32' && ['clip']
].filter(Boolean)

/**
 * Copies text to the system clipboard using the first available tool,
 * falling back to the OSC 52 escape sequence (works over SSH in most terminals).
 */
export function copyToClipboard(text, stdout = process.stdout) {
    for (const [cmd, ...args] of clipboardCommands()) {
        if (!hasCommand(cmd)) continue
        const result = spawnSync(cmd, args, { input: text, stdio: ['pipe', 'ignore', 'ignore'], timeout: 2000 })
        if (result.status === 0) return { ok: true, method: cmd }
    }
    stdout.write(`\x1b]52;c;${Buffer.from(text).toString('base64')}\x07`)
    return { ok: true, method: 'osc52' }
}
