import { Box, Text } from 'ink'
import { theme, GHOST } from '../theme.js'
import { cleanUrl } from '../../core/url.js'
import { truncate } from '../hooks.js'

const SYNC_MARK = {
    synced: { char: '✓', color: theme.success },
    partial: { char: '◐', color: theme.warning },
    unsynced: { char: '○', color: theme.error }
}

const CONNECTION = {
    unconfigured: { label: 'sync desativado', color: theme.muted },
    testing: { label: 'conectando…', color: theme.warning },
    connected: { label: 'conectado', color: theme.success },
    disconnected: { label: 'offline', color: theme.error }
}

export function Header({ phantom, version, update, width }) {
    const conn = CONNECTION[phantom.connectionStatus]
    return (
        <Box width={width} justifyContent="space-between" paddingX={1}>
            <Text>
                <Text>{GHOST} </Text>
                <Text bold color={theme.accent}>Phantom</Text>
                <Text color={theme.muted}> v{version}</Text>
                {update && <Text color={theme.warning}>  ⬆ v{update.version} disponível (U)</Text>}
            </Text>
            <Text>
                <Text color={conn.color}>● </Text>
                <Text color={theme.muted}>{conn.label}</Text>
                {phantom.syncStatus === 'syncing' && <Text color={theme.warning}>  ⟳ sincronizando</Text>}
                {phantom.syncStatus === 'success' && <Text color={theme.success}>  ✓ sincronizado</Text>}
                {phantom.syncStatus === 'error' && <Text color={theme.error}>  ✖ {truncate(phantom.syncError, 30)}</Text>}
            </Text>
        </Box>
    )
}

export function WorkspacesPane({ phantom, focused, index, width, height }) {
    const { workspaces, selectedWorkspaceId, syncConfig } = phantom
    return (
        <Box
            flexDirection="column"
            width={width}
            height={height}
            borderStyle="round"
            borderColor={focused ? theme.borderFocus : theme.border}
            paddingX={1}
        >
            <Text bold color={focused ? theme.accent : theme.muted}>Workspaces</Text>
            <Box flexDirection="column" flexGrow={1} marginTop={1}>
                {workspaces.map((ws, i) => {
                    const isSelected = ws.uuid === selectedWorkspaceId
                    const isCursor = focused && i === index
                    const mark = SYNC_MARK[phantom.workspaceSyncStatus(ws.uuid)]
                    const syncing = phantom.syncingWorkspaceUuid === ws.uuid
                    const count = phantom.getLinksForWorkspace(ws.uuid).length
                    return (
                        <Box key={ws.uuid} justifyContent="space-between">
                            <Text inverse={isCursor} color={isSelected ? theme.text : theme.muted} bold={isSelected}>
                                {i < 9 ? `${i + 1} ` : '  '}
                                {isSelected ? '▸ ' : '  '}
                                {truncate(ws.name, width - 14)}
                            </Text>
                            <Text>
                                <Text color={theme.muted}>{count} </Text>
                                {syncing
                                    ? <Text color={theme.warning}>⟳</Text>
                                    : mark ? <Text color={mark.color}>{mark.char}</Text> : <Text> </Text>}
                            </Text>
                        </Box>
                    )
                })}
            </Box>
            <Box flexDirection="column" borderStyle="single" borderTop borderBottom={false} borderLeft={false} borderRight={false} borderColor={theme.border}>
                <Text color={theme.muted}>
                    Sync: {syncConfig.apiUrl ? truncate(cleanUrl(syncConfig.apiUrl), width - 10) : 'não configurado'}
                </Text>
                {syncConfig.lastSynced && (
                    <Text color={theme.muted} dimColor>
                        {truncate(`Último: ${new Date(syncConfig.lastSynced).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}`, width - 4)}
                    </Text>
                )}
            </Box>
        </Box>
    )
}

export function LinksPane({ phantom, focused, links, total, index, offset, visibleCount, activeTagFilter, width, height }) {
    const workspace = phantom.selectedWorkspace
    const workspaceTags = workspace ? phantom.workspaceTags(workspace.uuid) : []
    const inner = width - 4

    return (
        <Box
            flexDirection="column"
            width={width}
            height={height}
            borderStyle="round"
            borderColor={focused ? theme.borderFocus : theme.border}
            paddingX={1}
        >
            <Text>
                <Text bold color={focused ? theme.accent : theme.muted}>{workspace ? workspace.name : 'Links'}</Text>
                {workspace && (
                    <Text color={theme.muted}>
                        {' · '}{links.length}{links.length !== total ? `/${total}` : ''} link{total !== 1 ? 's' : ''}
                    </Text>
                )}
            </Text>
            <Text color={theme.muted}>
                {workspaceTags.length === 0
                    ? ' '
                    : activeTagFilter.length === 0
                        ? `Filtrar (t): ${truncate(workspaceTags.map((t) => t.name).join(' · '), inner - 14)}`
                        : <>
                            Filtro: {activeTagFilter.map((uuid) => phantom.tags.find((t) => t.uuid === uuid)?.name).filter(Boolean).map((name) => (
                                <Text key={name} color={theme.tag}>[{name}] </Text>
                            ))}
                            <Text dimColor>(c limpar)</Text>
                          </>}
            </Text>

            <Box flexDirection="column" marginTop={1} flexGrow={1}>
                {!workspace && (
                    <Text color={theme.muted}>Nenhum workspace selecionado. Crie um com “n” no painel de workspaces.</Text>
                )}
                {workspace && total === 0 && (
                    <Box flexDirection="column" alignItems="center" marginTop={1}>
                        <Text>{GHOST}</Text>
                        <Text color={theme.muted}>Nenhum link ainda. Pressione “a” para adicionar.</Text>
                    </Box>
                )}
                {workspace && total > 0 && links.length === 0 && (
                    <Text color={theme.muted}>Nenhum link com todas as tags selecionadas.</Text>
                )}
                {links.slice(offset, offset + visibleCount).map((link, i) => {
                    const isCursor = offset + i === index
                    const unsynced = phantom.isLinkUnsynced(link.uuid)
                    const syncing = phantom.syncingLinkUuid === link.uuid
                    const tags = phantom.tagsForLink(link)
                    const tagText = tags.map((t) => `[${t.name}]`).join(' ')
                    const title = link.name || cleanUrl(link.url)
                    const titleWidth = Math.max(10, inner - tagText.length - 6)
                    return (
                        <Box key={link.uuid} flexDirection="column">
                            <Box justifyContent="space-between">
                                <Text inverse={focused && isCursor} bold color={isCursor ? theme.text : theme.text}>
                                    {isCursor ? '› ' : '  '}{truncate(title, titleWidth)}
                                </Text>
                                <Text>
                                    <Text color={theme.tag}>{tagText}</Text>
                                    {syncing && <Text color={theme.warning}> ⟳</Text>}
                                    {!syncing && unsynced && <Text color={theme.error}> ⇡</Text>}
                                </Text>
                            </Box>
                            <Text color={unsynced ? theme.error : theme.muted} dimColor={!unsynced}>
                                {'  '}{truncate(link.name ? cleanUrl(link.url) : 'Enter para abrir', inner - 2)}
                            </Text>
                        </Box>
                    )
                })}
            </Box>
            {links.length > visibleCount && (
                <Text color={theme.muted} dimColor>{index + 1}/{links.length} ↕</Text>
            )}
        </Box>
    )
}
