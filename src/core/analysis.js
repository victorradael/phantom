/**
 * Compares local workspaces/links against server data to determine sync status.
 * Workspace matching: by name (server UUID is authoritative on conflict).
 * Link matching: by URL first, then by name as fallback.
 *
 * Returns { analysis, uuidReconciliation } where uuidReconciliation is a map of
 * localUuid -> serverUuid for workspaces whose UUID needed updating.
 */
export function runAnalysis(localWorkspaces, localLinks, serverData) {
    const { workspaces: serverWorkspaces = [], links: serverLinks = [] } = serverData

    const analysis = {
        workspaces: {},
        links: {},
        lastAnalyzedAt: new Date().toISOString()
    }

    // Index server workspaces by name (case-insensitive)
    const serverWorkspaceByName = {}
    serverWorkspaces.forEach((sw) => {
        serverWorkspaceByName[sw.name.toLowerCase()] = sw
    })

    const uuidReconciliation = {}

    // Step 1: Determine which local workspaces exist on server
    for (const localWs of localWorkspaces) {
        const serverMatch = serverWorkspaceByName[localWs.name.toLowerCase()]
        if (!serverMatch) {
            analysis.workspaces[localWs.uuid] = 'unsynced'
        } else {
            if (serverMatch.uuid !== localWs.uuid) {
                uuidReconciliation[localWs.uuid] = serverMatch.uuid
            }
            // Workspace exists on server — status determined by links in Step 3
            analysis.workspaces[serverMatch.uuid] = 'checking'
        }
    }

    // Step 2: Build reconciled link list (update workspaceId references)
    const reconciledLinks = localLinks.map((link) => {
        const newWsId = uuidReconciliation[link.workspaceId]
        return newWsId ? { ...link, workspaceId: newWsId } : link
    })

    const serverLinksByUrl = {}
    const serverLinksByName = {}
    serverLinks.forEach((sl) => {
        if (sl.url) serverLinksByUrl[sl.url] = sl
        if (sl.name) serverLinksByName[sl.name] = sl
    })

    // Step 3: Determine sync status for each local link
    for (const link of reconciledLinks) {
        const matchByUrl = serverLinksByUrl[link.url]
        const matchByName = link.name && serverLinksByName[link.name]
        analysis.links[link.uuid] = (matchByUrl || matchByName) ? 'synced' : 'unsynced'
    }

    // Step 4: Determine workspace status based on its links
    const effectiveWorkspaces = localWorkspaces.map((ws) => ({
        ...ws,
        uuid: uuidReconciliation[ws.uuid] || ws.uuid
    }))

    for (const ws of effectiveWorkspaces) {
        if (analysis.workspaces[ws.uuid] === 'unsynced') continue

        const wsLinks = reconciledLinks.filter((l) => l.workspaceId === ws.uuid)
        const unsyncedCount = wsLinks.filter((l) => analysis.links[l.uuid] === 'unsynced').length

        analysis.workspaces[ws.uuid] = (wsLinks.length === 0 || unsyncedCount === 0) ? 'synced' : 'partial'
    }

    return { analysis, uuidReconciliation }
}
