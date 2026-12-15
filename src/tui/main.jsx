import { render } from 'ink'
import App from './App.jsx'
import { Phantom } from '../core/phantom.js'
import { JsonStore } from '../core/store.js'
import { configFile, runLegacyDirMigration } from '../core/paths.js'

/* global __PHANTOM_VERSION__ */
const VERSION = typeof __PHANTOM_VERSION__ !== 'undefined' ? __PHANTOM_VERSION__ : 'dev'

const HELP = `Phantom v${VERSION} — seus links úteis, no terminal.

Uso:
  phantom             abre a interface interativa
  phantom --version   mostra a versão
  phantom --help      mostra esta ajuda

Dentro da interface pressione ? para ver todos os atalhos.

Variáveis de ambiente:
  PHANTOM_CONFIG_DIR  diretório de dados (padrão: ~/.config/Phantom)
  PHANTOM_BROWSER     comando para abrir links (padrão: navegador do sistema)
`

const ENTER_ALT_SCREEN = '\x1b[?1049h\x1b[H'
const LEAVE_ALT_SCREEN = '\x1b[?1049l'

async function main() {
    const args = process.argv.slice(2)
    if (args.includes('--version') || args.includes('-v')) {
        console.log(VERSION)
        return
    }
    if (args.includes('--help') || args.includes('-h')) {
        console.log(HELP)
        return
    }
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        console.error('Phantom precisa de um terminal interativo (TTY).')
        process.exitCode = 1
        return
    }

    runLegacyDirMigration()
    const phantom = new Phantom({ store: new JsonStore(configFile()) })

    // Navigation state that survives remounts (see onSuspend)
    const ui = {}
    const restoreScreen = () => process.stdout.write(LEAVE_ALT_SCREEN)
    process.on('exit', restoreScreen)

    // The app unmounts itself to hand the TTY to a terminal browser, then is
    // rendered again once that program exits.
    for (;;) {
        let pending = null
        process.stdout.write(ENTER_ALT_SCREEN)
        const instance = render(
            <App phantom={phantom} version={VERSION} ui={ui} onSuspend={(task) => { pending = task }} />,
            { exitOnCtrlC: true }
        )
        await instance.waitUntilExit()
        restoreScreen()
        if (!pending) break
        const result = await pending()
        if (!result?.ok && result?.error) ui.lastError = result.error
    }
}

main().catch((err) => {
    process.stdout.write(LEAVE_ALT_SCREEN)
    console.error(err)
    process.exit(1)
})
