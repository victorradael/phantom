import { useState, useEffect, useRef } from 'react'
import { Box, Text, useApp, useInput } from 'ink'
import { Header, WorkspacesPane, LinksPane } from './components/Panes.jsx'
import { Form, Confirm, Picker, Modal } from './components/Modals.jsx'
import Search from './components/Search.jsx'
import Help from './components/Help.jsx'
import { usePhantom, useTerminalSize, scrollWindow } from './hooks.js'
import { theme } from './theme.js'
import { MAX_TAGS_PER_LINK } from '../core/phantom.js'
import { cleanUrl } from '../core/url.js'
import { openUrl, runInTerminal, copyToClipboard } from '../core/system.js'
import { checkForUpdate, INSTALL_COMMAND } from '../core/updates.js'

const BITWARDEN_VAULT_URL = 'https://vault.bitwarden.com'
const TOAST_COLORS = { info: theme.info, success: theme.success, error: theme.error }

const parseTags = (raw) => [...new Set(raw.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))]

/**
 * `ui` is a mutable object owned by main.jsx so navigation state survives
 * the unmount/remount cycle used to hand the TTY to terminal browsers.
 */
export default function App({ phantom, version, ui, onSuspend }) {
    usePhantom(phantom)
    const { exit } = useApp()
    const { columns, rows } = useTerminalSize()

    const [focus, setFocus] = useState(ui.focus || 'workspaces') // 'workspaces' | 'links'
    const [wsIndex, setWsIndex] = useState(() => Math.max(0, phantom.workspaces.findIndex((w) => w.uuid === phantom.selectedWorkspaceId)))
    const [linkIndex, setLinkIndex] = useState(ui.linkIndex || 0)
    const [linkOffset, setLinkOffset] = useState(0)
    const [activeTagFilter, setActiveTagFilter] = useState(ui.activeTagFilter || [])
    const [modal, setModal] = useState(null)
    const [toast, setToast] = useState(null)
    const [update, setUpdate] = useState(ui.update || null)
    const toastTimer = useRef(null)

    const showToast = (message, type = 'info') => {
        setToast({ message, type })
        if (toastTimer.current) clearTimeout(toastTimer.current)
        toastTimer.current = setTimeout(() => setToast(null), 3500)
    }

    // Surface background replication failures from the core
    useEffect(() => phantom.onNotice(({ message, type }) => showToast(message, type)), [phantom])

    // Startup: connect to the sync server when configured and look for updates (once per session)
    useEffect(() => {
        if (ui.lastError) {
            showToast(`Falha ao abrir no terminal: ${ui.lastError}`, 'error')
            ui.lastError = null
        }
        if (ui.started) return
        ui.started = true
        if (phantom.isSyncConfigured()) phantom.testConnection()
        checkForUpdate(version).then((info) => {
            ui.update = info
            setUpdate(info)
        })
    }, [])

    // Clear the "synced" badge after a moment, like the desktop app did
    useEffect(() => {
        if (phantom.syncStatus !== 'success') return
        const timer = setTimeout(() => { phantom.syncStatus = 'idle'; phantom.emit() }, 3000)
        return () => clearTimeout(timer)
    }, [phantom.syncStatus])

    // ---- Derived data ------------------------------------------------------

    const workspace = phantom.selectedWorkspace
    const workspaceLinks = workspace ? phantom.getLinksForWorkspace(workspace.uuid) : []
    // AND filter: only links carrying ALL active tags
    const filteredLinks = activeTagFilter.length === 0
        ? workspaceLinks
        : workspaceLinks.filter((l) => activeTagFilter.every((uuid) => (l.tagUuids || []).includes(uuid)))

    const sidebarWidth = Math.min(36, Math.max(24, Math.floor(columns * 0.3)))
    const mainHeight = Math.max(8, rows - 3)
    const linksWidth = columns - sidebarWidth
    const visibleCount = Math.max(1, Math.floor((mainHeight - 6) / 2))
    const currentLink = filteredLinks[linkIndex]
    const modalWidth = Math.min(76, columns - 2)

    // Keep cursors in range as data changes
    useEffect(() => {
        if (linkIndex > Math.max(0, filteredLinks.length - 1)) setLinkIndex(Math.max(0, filteredLinks.length - 1))
        setLinkOffset((o) => scrollWindow(Math.min(linkIndex, Math.max(0, filteredLinks.length - 1)), filteredLinks.length, visibleCount, o))
    }, [filteredLinks.length, visibleCount, linkIndex])

    useEffect(() => {
        const i = phantom.workspaces.findIndex((w) => w.uuid === phantom.selectedWorkspaceId)
        if (i >= 0) setWsIndex(i)
    }, [phantom.selectedWorkspaceId, phantom.workspaces.length])

    useEffect(() => {
        Object.assign(ui, { focus, linkIndex, activeTagFilter })
    }, [focus, linkIndex, activeTagFilter])

    // ---- Actions -----------------------------------------------------------

    const selectWorkspace = (uuid) => {
        if (uuid === phantom.selectedWorkspaceId) return
        phantom.selectWorkspace(uuid)
        setActiveTagFilter([])
        setLinkIndex(0)
        setLinkOffset(0)
    }

    const moveLinkCursor = (next) => {
        const clamped = Math.max(0, Math.min(filteredLinks.length - 1, next))
        setLinkIndex(clamped)
        setLinkOffset((o) => scrollWindow(clamped, filteredLinks.length, visibleCount, o))
    }

    const openLink = async (url) => {
        const { browserCommand, openInTerminal } = phantom.preferences
        if (openInTerminal && browserCommand) {
            onSuspend(() => runInTerminal(browserCommand, url))
            exit()
            return
        }
        const result = await openUrl(url, browserCommand || undefined)
        if (result.ok) showToast(`Abrindo ${cleanUrl(url)}`, 'info')
        else showToast(`Não foi possível abrir: ${result.error}`, 'error')
    }

    const openBitwarden = async () => {
        // The web vault needs a full browser: always use the graphical one here
        const result = await openUrl(BITWARDEN_VAULT_URL, phantom.preferences.openInTerminal ? undefined : (phantom.preferences.browserCommand || undefined))
        showToast(result.ok ? 'Abrindo o cofre do Bitwarden no navegador' : `Não foi possível abrir: ${result.error}`, result.ok ? 'info' : 'error')
    }

    const refreshFromServer = async () => {
        if (!phantom.isSyncConfigured()) {
            showToast('Configure a URL e o token da API em Configurações (s).', 'error')
            return
        }
        const result = phantom.isConnected() ? await phantom.applyPull() : await phantom.testConnection()
        showToast(result.ok ? 'Dados atualizados do servidor' : `Falha na sincronização: ${result.error}`, result.ok ? 'success' : 'error')
    }

    const syncSelectedWorkspace = async () => {
        if (!phantom.isConnected()) return showToast('Não conectado à API. Use “r” para conectar.', 'error')
        const ws = phantom.workspaces[wsIndex]
        if (!ws) return
        const result = await phantom.syncWorkspace(ws.uuid)
        showToast(result.ok ? `Workspace “${ws.name}” sincronizado` : `Falha ao sincronizar: ${result.error}`, result.ok ? 'success' : 'error')
    }

    const syncCurrentLink = async () => {
        if (!currentLink) return
        if (!phantom.isConnected()) return showToast('Não conectado à API. Use “r” para conectar.', 'error')
        if (!phantom.isLinkUnsynced(currentLink.uuid)) return showToast('Este link já está sincronizado.', 'info')
        const result = await phantom.syncSingleLink(currentLink.uuid)
        showToast(result.ok ? 'Link sincronizado' : `Falha ao sincronizar: ${result.error}`, result.ok ? 'success' : 'error')
    }

    const copyCurrentLink = () => {
        if (!currentLink) return
        copyToClipboard(currentLink.url)
        showToast('Link copiado para a área de transferência', 'info')
    }

    const quit = () => {
        onSuspend(null)
        exit()
    }

    // ---- Keyboard ----------------------------------------------------------

    useInput((input, key) => {
        if (modal) return

        if ((key.ctrl && input === 'q') || input === 'q') return quit()
        if (input === '?') return setModal({ type: 'help' })
        if (input === '/') return setModal({ type: 'search' })
        if (input === 's') return setModal({ type: 'settings' })
        if (input === 'b') return openBitwarden()
        if (input === 'r') return refreshFromServer()
        if (input === 'U' && update) return setModal({ type: 'update' })
        if (/^[1-9]$/.test(input)) {
            const ws = phantom.workspaces[Number(input) - 1]
            if (ws) selectWorkspace(ws.uuid)
            return
        }
        if (key.tab || key.leftArrow || key.rightArrow || input === 'h' || input === 'l') {
            const toLinks = key.tab ? focus === 'workspaces' : (key.rightArrow || input === 'l')
            return setFocus(toLinks ? 'links' : 'workspaces')
        }

        if (focus === 'workspaces') {
            const count = phantom.workspaces.length
            if (key.downArrow || input === 'j') {
                const next = Math.min(count - 1, wsIndex + 1)
                setWsIndex(next)
                return phantom.workspaces[next] && selectWorkspace(phantom.workspaces[next].uuid)
            }
            if (key.upArrow || input === 'k') {
                const next = Math.max(0, wsIndex - 1)
                setWsIndex(next)
                return phantom.workspaces[next] && selectWorkspace(phantom.workspaces[next].uuid)
            }
            if (key.return) return setFocus('links')
            if (input === 'n' || input === 'a') return setModal({ type: 'addWorkspace' })
            if (input === 'u') return syncSelectedWorkspace()
            if ((input === 'd' || key.delete) && phantom.workspaces[wsIndex]) {
                return setModal({ type: 'deleteWorkspace', workspace: phantom.workspaces[wsIndex] })
            }
            return
        }

        // Links pane
        if (key.escape) {
            if (activeTagFilter.length > 0) return setActiveTagFilter([])
            return setFocus('workspaces')
        }
        if (key.downArrow || input === 'j') return moveLinkCursor(linkIndex + 1)
        if (key.upArrow || input === 'k') return moveLinkCursor(linkIndex - 1)
        if (key.pageDown) return moveLinkCursor(linkIndex + visibleCount)
        if (key.pageUp) return moveLinkCursor(linkIndex - visibleCount)
        if (input === 'g') return moveLinkCursor(0)
        if (input === 'G') return moveLinkCursor(filteredLinks.length - 1)
        if (input === 'a' || input === 'n') return workspace && setModal({ type: 'addLink' })
        if (input === 't' || input === 'f') return workspace && setModal({ type: 'filter' })
        if (input === 'c') return setActiveTagFilter([])
        if (!currentLink) return
        if (key.return || input === 'o') return openLink(currentLink.url)
        if (input === 'e') return setModal({ type: 'editLink', link: currentLink })
        if (input === 'y') return copyCurrentLink()
        if (input === 'm') return setModal({ type: 'move', link: currentLink })
        if (input === 'u') return syncCurrentLink()
        if (input === 'd' || key.delete) return setModal({ type: 'deleteLink', link: currentLink })
    })

    // ---- Modals ------------------------------------------------------------

    const closeModal = () => setModal(null)

    const renderModal = () => {
        switch (modal?.type) {
        case 'help':
            return <Help onClose={closeModal} width={Math.min(110, columns - 2)} />

        case 'search':
            return (
                <Search
                    phantom={phantom}
                    width={modalWidth}
                    height={Math.max(4, rows - 12)}
                    onCancel={closeModal}
                    onOpen={(link) => {
                        selectWorkspace(link.workspaceId)
                        closeModal()
                        openLink(link.url)
                    }}
                    onReveal={(link) => {
                        selectWorkspace(link.workspaceId)
                        setActiveTagFilter([])
                        const i = phantom.getLinksForWorkspace(link.workspaceId).findIndex((l) => l.uuid === link.uuid)
                        setLinkIndex(Math.max(0, i))
                        setFocus('links')
                        closeModal()
                    }}
                />
            )

        case 'addWorkspace':
            return (
                <Form
                    title="Novo workspace"
                    width={modalWidth}
                    submitLabel="Criar"
                    fields={[{ key: 'name', label: 'Nome', placeholder: 'Trabalho, Estudos…' }]}
                    onCancel={closeModal}
                    onSubmit={({ name }) => {
                        if (!name.trim()) return 'Informe um nome'
                        const { isDuplicate } = phantom.addWorkspace(name)
                        showToast(isDuplicate ? 'Workspace já existe — selecionado.' : 'Workspace criado', isDuplicate ? 'info' : 'success')
                        setActiveTagFilter([])
                        setLinkIndex(0)
                        closeModal()
                    }}
                />
            )

        case 'deleteWorkspace':
            return (
                <Confirm
                    title="Remover workspace"
                    message={`Remover “${modal.workspace.name}” e seus ${phantom.getLinksForWorkspace(modal.workspace.uuid).length} links?${phantom.isConnected() ? ' Também será removido do servidor.' : ''}`}
                    onCancel={closeModal}
                    onConfirm={() => {
                        phantom.removeWorkspace(modal.workspace.uuid)
                        setActiveTagFilter([])
                        setLinkIndex(0)
                        showToast('Workspace removido', 'info')
                        closeModal()
                    }}
                />
            )

        case 'addLink':
        case 'editLink': {
            const editing = modal.type === 'editLink'
            const link = modal.link
            return (
                <Form
                    title={editing ? 'Editar link' : `Novo link em “${workspace?.name}”`}
                    width={modalWidth}
                    submitLabel={editing ? 'Salvar' : 'Adicionar'}
                    initialValues={editing ? {
                        url: link.url,
                        name: link.name || '',
                        tags: phantom.tagsForLink(link).map((t) => t.name).join(', ')
                    } : {}}
                    fields={[
                        { key: 'url', label: 'URL', placeholder: 'https://exemplo.com' },
                        { key: 'name', label: 'Nome (opcional)', placeholder: 'Apelido do link' },
                        { key: 'tags', label: `Tags (opcional, até ${MAX_TAGS_PER_LINK})`, placeholder: 'javascript, tutorial', hint: 'Separe por vírgula' }
                    ]}
                    onCancel={closeModal}
                    onSubmit={({ url, name, tags }) => {
                        const tagNames = parseTags(tags)
                        const result = editing
                            ? phantom.editLink(link.uuid, url, name, tagNames)
                            : phantom.createLink(url, name, tagNames)
                        if (!result.ok && !result.isDuplicate) return result.error
                        if (result.isDuplicate) showToast(result.error, 'error')
                        else showToast(editing ? 'Link atualizado' : 'Link adicionado com sucesso!', 'success')
                        if (!editing && result.ok) {
                            setActiveTagFilter([])
                            const i = phantom.getLinksForWorkspace(workspace.uuid).findIndex((l) => l.uuid === result.link.uuid)
                            setLinkIndex(Math.max(0, i))
                            setFocus('links')
                        }
                        closeModal()
                    }}
                />
            )
        }

        case 'deleteLink':
            return (
                <Confirm
                    title="Remover link"
                    message={`Remover “${modal.link.name || cleanUrl(modal.link.url)}”?`}
                    onCancel={closeModal}
                    onConfirm={() => {
                        phantom.removeLink(modal.link.uuid)
                        showToast('Link removido', 'info')
                        closeModal()
                    }}
                />
            )

        case 'move':
            return (
                <Picker
                    title={`Mover “${modal.link.name || cleanUrl(modal.link.url)}” para…`}
                    width={modalWidth}
                    emptyText="Nenhum outro workspace."
                    items={phantom.workspaces
                        .filter((w) => w.uuid !== modal.link.workspaceId)
                        .map((w) => ({ key: w.uuid, label: w.name }))}
                    onCancel={closeModal}
                    onSelect={(item) => {
                        phantom.moveLink(modal.link.uuid, item.key)
                        showToast(`Link movido para “${item.label}”`, 'success')
                        closeModal()
                    }}
                />
            )

        case 'filter':
            return (
                <Picker
                    multi
                    title="Filtrar por tags (links com TODAS as tags)"
                    width={modalWidth}
                    emptyText="Nenhuma tag usada neste workspace."
                    items={phantom.workspaceTags(workspace.uuid).map((t) => ({
                        key: t.uuid,
                        label: t.name,
                        active: activeTagFilter.includes(t.uuid)
                    }))}
                    onToggle={(item) => {
                        setLinkIndex(0)
                        setActiveTagFilter((prev) => prev.includes(item.key) ? prev.filter((u) => u !== item.key) : [...prev, item.key])
                    }}
                    onCancel={closeModal}
                />
            )

        case 'settings':
            return (
                <Form
                    title="Configurações"
                    width={modalWidth}
                    submitLabel="Salvar"
                    initialValues={{
                        apiUrl: phantom.syncConfig.apiUrl,
                        apiToken: phantom.syncConfig.apiToken,
                        browserCommand: phantom.preferences.browserCommand,
                        openInTerminal: phantom.preferences.openInTerminal
                    }}
                    fields={[
                        { key: 'apiUrl', label: 'URL da API de sync', placeholder: 'http://localhost:8000', hint: 'Deixe vazio para usar apenas offline' },
                        { key: 'apiToken', label: 'Token da API', placeholder: 'API Token', mask: true },
                        { key: 'browserCommand', label: 'Comando do navegador', placeholder: 'padrão do sistema', hint: 'Ex.: firefox, chromium --app, w3m, carbonyl' },
                        { key: 'openInTerminal', label: 'Abrir links dentro do terminal (navegador de terminal)', type: 'toggle', hint: 'Espaço alterna. Requer um comando como w3m, lynx ou carbonyl' }
                    ]}
                    onCancel={closeModal}
                    onSubmit={async ({ apiUrl, apiToken, browserCommand, openInTerminal }) => {
                        if (openInTerminal && !browserCommand.trim()) return 'Informe o comando do navegador de terminal'
                        phantom.setPreferences({ browserCommand: browserCommand.trim(), openInTerminal })
                        const changed = apiUrl.trim() !== phantom.syncConfig.apiUrl || apiToken.trim() !== phantom.syncConfig.apiToken
                        if (changed) phantom.setSyncConfig({ apiUrl, apiToken })
                        if (changed && phantom.isSyncConfigured()) {
                            const result = await phantom.testConnection()
                            if (!result.ok) return `Configurações salvas, mas a conexão falhou: ${result.error}`
                            showToast('Conectado ao servidor de sync', 'success')
                        } else {
                            showToast('Configurações salvas', 'success')
                        }
                        closeModal()
                    }}
                />
            )

        case 'update':
            return <UpdateInfo update={update} width={modalWidth} onClose={closeModal} />

        default:
            return null
        }
    }

    const footerHints = focus === 'workspaces'
        ? '↑↓ navegar · Enter abrir · n novo · u sync · d remover · / buscar · s config · ? ajuda · q sair'
        : 'Enter abrir · a adicionar · e editar · y copiar · m mover · t filtrar · u sync · d remover · ? ajuda'

    return (
        <Box flexDirection="column" width={columns} height={rows}>
            <Header phantom={phantom} version={version} update={update} width={columns} />
            {modal ? (
                <Box flexGrow={1} justifyContent="center" alignItems="center">
                    {renderModal()}
                </Box>
            ) : (
                <Box flexGrow={1}>
                    <WorkspacesPane
                        phantom={phantom}
                        focused={focus === 'workspaces'}
                        index={wsIndex}
                        width={sidebarWidth}
                        height={mainHeight}
                    />
                    <LinksPane
                        phantom={phantom}
                        focused={focus === 'links'}
                        links={filteredLinks}
                        total={workspaceLinks.length}
                        index={linkIndex}
                        offset={linkOffset}
                        visibleCount={visibleCount}
                        activeTagFilter={activeTagFilter}
                        width={linksWidth}
                        height={mainHeight}
                    />
                </Box>
            )}
            <Box paddingX={1} justifyContent="space-between">
                {toast
                    ? <Text color={TOAST_COLORS[toast.type]}>{toast.type === 'error' ? '✖ ' : toast.type === 'success' ? '✓ ' : '• '}{toast.message}</Text>
                    : <Text color={theme.muted} dimColor>{modal ? ' ' : footerHints}</Text>}
            </Box>
        </Box>
    )
}

function UpdateInfo({ update, width, onClose }) {
    useInput(() => onClose())
    return (
        <Modal title={`Nova versão disponível: v${update.version}`} width={width} footer="Qualquer tecla para fechar">
            <Text color={theme.text}>Para atualizar, saia do Phantom e execute:</Text>
            <Box marginY={1}><Text color={theme.accent}>{INSTALL_COMMAND}</Text></Box>
            <Text color={theme.muted}>Notas da versão: {update.url}</Text>
        </Modal>
    )
}
