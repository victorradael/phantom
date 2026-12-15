import { randomUUID } from 'crypto'
import * as defaultApi from './api.js'
import { runAnalysis } from './analysis.js'
import { sanitizeUrl } from './url.js'

export const MAX_TAGS_PER_LINK = 3

const now = () => new Date().toISOString()

const EMPTY_SYNC_CONFIG = { apiUrl: '', apiToken: '', lastSynced: null }
const EMPTY_ANALYSIS = { workspaces: {}, links: {}, lastAnalyzedAt: null }
// browserCommand: empty = system default browser. openInTerminal: run it attached to the TTY (w3m, lynx…)
const DEFAULT_PREFERENCES = { browserCommand: '', openInTerminal: false }

/**
 * UI-agnostic application core. Owns the offline-first data (workspaces, links,
 * tags) persisted in the local store, and the optional sync with the backend.
 * Every local mutation is persisted immediately; remote replication is
 * best-effort and only happens while connected.
 */
export class Phantom {
    constructor({ store, api = defaultApi }) {
        this.store = store
        this.api = api
        this.listeners = new Set()
        this.noticeListeners = new Set()
        this.version = 0

        this.workspaces = store.get('workspaces', [])
        this.links = store.get('links', [])
        this.tags = store.get('tags', [])
        this.syncConfig = { ...EMPTY_SYNC_CONFIG, ...store.get('syncConfig', {}) }
        this.syncAnalysis = { ...EMPTY_ANALYSIS, ...store.get('syncAnalysis', {}) }
        this.preferences = { ...DEFAULT_PREFERENCES, ...store.get('preferences', {}) }

        // Session-only state
        this.connectionStatus = this.isSyncConfigured() ? 'disconnected' : 'unconfigured' // 'unconfigured' | 'testing' | 'connected' | 'disconnected'
        this.syncStatus = 'idle' // 'idle' | 'syncing' | 'success' | 'error'
        this.syncError = null
        this.syncingWorkspaceUuid = null
        this.syncingLinkUuid = null

        this.runInitialMigration()
        this.selectedWorkspaceId = this.workspaces[0]?.uuid || null
    }

    // ---- Change notification -------------------------------------------------

    subscribe(fn) {
        this.listeners.add(fn)
        return () => this.listeners.delete(fn)
    }

    onNotice(fn) {
        this.noticeListeners.add(fn)
        return () => this.noticeListeners.delete(fn)
    }

    emit() {
        this.version++
        this.listeners.forEach((fn) => fn(this.version))
    }

    notify(message, type = 'info') {
        this.noticeListeners.forEach((fn) => fn({ message, type }))
    }

    // ---- Persistence ---------------------------------------------------------

    setWorkspaces(workspaces) {
        this.workspaces = workspaces
        this.store.set('workspaces', workspaces)
    }

    setLinks(links) {
        this.links = links
        this.store.set('links', links)
    }

    setTags(tags) {
        this.tags = tags
        this.store.set('tags', tags)
    }

    setSyncAnalysis(analysis) {
        this.syncAnalysis = analysis
        this.store.set('syncAnalysis', analysis)
    }

    saveSyncConfig(patch) {
        this.syncConfig = { ...this.syncConfig, ...patch }
        this.store.set('syncConfig', this.syncConfig)
    }

    setPreferences(patch) {
        this.preferences = { ...this.preferences, ...patch }
        this.store.set('preferences', this.preferences)
        this.emit()
    }

    // Migration: ensure at least one workspace exists and import legacy URLs
    runInitialMigration() {
        if (this.workspaces.length > 0) return

        const defaultWorkspace = {
            id: Date.now(),
            uuid: randomUUID(),
            name: 'Default',
            createdAt: now(),
            updatedAt: now()
        }

        // `urls_v2` was encrypted with Electron's safeStorage and cannot be
        // read outside Electron; only the plain legacy `urls` key is migrated.
        const oldUrls = this.store.get('urls', [])
        const migratedLinks = oldUrls.map((u) => ({
            id: u.id,
            uuid: randomUUID(),
            url: u.url,
            name: u.alias || '',
            description: '',
            workspaceId: defaultWorkspace.uuid,
            tagUuids: [],
            createdAt: now(),
            updatedAt: now()
        }))

        this.setWorkspaces([defaultWorkspace])
        if (migratedLinks.length > 0) this.setLinks([...this.links, ...migratedLinks])
    }

    // ---- Workspaces ----------------------------------------------------------

    get selectedWorkspace() {
        return this.workspaces.find((w) => w.uuid === this.selectedWorkspaceId) || null
    }

    selectWorkspace(uuid) {
        this.selectedWorkspaceId = uuid
        this.emit()
    }

    addWorkspace(name) {
        const trimmedName = (name || '').trim()
        if (!trimmedName) return { workspace: null, isDuplicate: false }

        const existing = this.workspaces.find((w) => w.name.toLowerCase() === trimmedName.toLowerCase())
        if (existing) {
            this.selectWorkspace(existing.uuid)
            return { workspace: existing, isDuplicate: true }
        }

        const workspace = {
            id: Date.now(),
            uuid: randomUUID(),
            name: trimmedName,
            createdAt: now(),
            updatedAt: now()
        }
        this.setWorkspaces([...this.workspaces, workspace])
        this.selectedWorkspaceId = workspace.uuid
        this.emit()
        return { workspace, isDuplicate: false }
    }

    removeWorkspace(uuid) {
        const wsLinks = this.getLinksForWorkspace(uuid)
        this.setLinks(this.links.filter((l) => l.workspaceId !== uuid))
        const remaining = this.workspaces.filter((w) => w.uuid !== uuid)
        this.setWorkspaces(remaining)
        if (this.selectedWorkspaceId === uuid) {
            this.selectedWorkspaceId = remaining[0]?.uuid || null
        }
        this.removeAnalysisEntries({ workspaceUuid: uuid, linkUuids: wsLinks.map((l) => l.uuid) })
        this.emit()
        this.replicate(() => this.api.deleteSyncedWorkspace({ ...this.credentials(), uuid }), 'Falha ao remover workspace no servidor')
    }

    // ---- Links ---------------------------------------------------------------

    getLinksForWorkspace(workspaceId) {
        return this.links.filter((l) => l.workspaceId === workspaceId)
    }

    resolveTagNames(tagNames) {
        return tagNames.map((name) => this.getOrCreateTag(name)).filter(Boolean)
    }

    createLink(urlRaw, alias, tagNames = [], workspaceId = this.selectedWorkspaceId) {
        if (!urlRaw || !workspaceId) return { ok: false, error: 'URL e workspace são obrigatórios' }
        const url = sanitizeUrl(urlRaw)
        if (!url) return { ok: false, error: 'URL inválida ou protocolo não suportado. Use http:// ou https://' }
        if (tagNames.length > MAX_TAGS_PER_LINK) return { ok: false, error: `Máximo de ${MAX_TAGS_PER_LINK} tags por link` }

        const trimmedName = alias?.trim() || ''
        const existing = this.links.find((l) => l.url === url && l.workspaceId === workspaceId)
        if (existing) {
            if (trimmedName) {
                this.setLinks(this.links.map((l) =>
                    l.uuid === existing.uuid ? { ...l, name: trimmedName, updatedAt: now() } : l
                ))
                this.emit()
            }
            return { ok: false, isDuplicate: true, link: existing, error: 'Este link já existe neste workspace.' }
        }

        const tagUuids = this.resolveTagNames(tagNames).map((t) => t.uuid)
        const link = {
            id: Date.now(),
            uuid: randomUUID(),
            url,
            name: trimmedName,
            description: '',
            workspaceId,
            tagUuids: tagUuids.slice(0, MAX_TAGS_PER_LINK),
            createdAt: now(),
            updatedAt: now()
        }
        this.setLinks([...this.links, link])
        this.emit()
        return { ok: true, link }
    }

    editLink(uuid, urlRaw, alias, tagNames = []) {
        const url = sanitizeUrl(urlRaw)
        if (!url) return { ok: false, error: 'URL inválida ou protocolo não suportado. Use http:// ou https://' }
        if (tagNames.length > MAX_TAGS_PER_LINK) return { ok: false, error: `Máximo de ${MAX_TAGS_PER_LINK} tags por link` }

        const resolvedTags = this.resolveTagNames(tagNames)
        const name = alias?.trim() || ''
        this.setLinks(this.links.map((l) =>
            l.uuid === uuid
                ? { ...l, url, name, tagUuids: resolvedTags.map((t) => t.uuid).slice(0, MAX_TAGS_PER_LINK), updatedAt: now() }
                : l
        ))
        this.emit()
        this.replicate(() => this.api.updateSyncedLink({
            ...this.credentials(),
            uuid,
            payload: { url, name, tags: resolvedTags.map((t) => ({ uuid: t.uuid, name: t.name })) }
        }), 'Falha ao atualizar link no servidor')
        return { ok: true }
    }

    removeLink(uuid) {
        this.setLinks(this.links.filter((l) => l.uuid !== uuid))
        this.removeAnalysisEntries({ linkUuids: [uuid] })
        this.emit()
        this.replicate(() => this.api.deleteSyncedLink({ ...this.credentials(), uuid }), 'Falha ao remover link no servidor')
    }

    moveLink(uuid, targetWorkspaceId) {
        const link = this.links.find((l) => l.uuid === uuid)
        if (!link || !targetWorkspaceId || link.workspaceId === targetWorkspaceId) return
        this.setLinks(this.links.map((l) =>
            l.uuid === uuid ? { ...l, workspaceId: targetWorkspaceId, updatedAt: now() } : l
        ))
        this.emit()
        this.replicate(() => this.api.updateSyncedLink({
            ...this.credentials(),
            uuid,
            payload: { workspace_uuid: targetWorkspaceId }
        }), 'Falha ao mover link no servidor')
    }

    // Case-insensitive search over URL and name, grouped by workspace
    searchLinks(query) {
        const lowerQuery = (query || '').trim().toLowerCase()
        if (!lowerQuery) return []
        const matched = this.links.filter((l) =>
            l.url.toLowerCase().includes(lowerQuery) || (l.name || '').toLowerCase().includes(lowerQuery)
        )
        const groups = new Map()
        for (const link of matched) {
            if (!groups.has(link.workspaceId)) {
                const workspace = this.workspaces.find((w) => w.uuid === link.workspaceId)
                groups.set(link.workspaceId, {
                    workspaceId: link.workspaceId,
                    workspaceName: workspace?.name || 'Sem Workspace',
                    links: []
                })
            }
            groups.get(link.workspaceId).links.push(link)
        }
        return Array.from(groups.values())
    }

    // ---- Tags ----------------------------------------------------------------

    /**
     * Returns an existing tag matching `name` (case-insensitive) or creates a new one.
     */
    getOrCreateTag(name) {
        const trimmed = (name || '').trim().toLowerCase()
        if (!trimmed) return null
        const existing = this.tags.find((t) => t.name.toLowerCase() === trimmed)
        if (existing) return existing
        const tag = { uuid: randomUUID(), name: trimmed, updatedAt: now() }
        this.setTags([...this.tags, tag])
        return tag
    }

    mergeTags(remoteTags) {
        if (!remoteTags?.length) return
        const existingUuids = new Set(this.tags.map((t) => t.uuid))
        const incoming = remoteTags
            .filter((t) => !existingUuids.has(t.uuid))
            .map((t) => ({ uuid: t.uuid, name: t.name, updatedAt: now() }))
        if (incoming.length > 0) this.setTags([...this.tags, ...incoming])
    }

    tagsForLink(link) {
        return (link.tagUuids || [])
            .map((uuid) => this.tags.find((t) => t.uuid === uuid))
            .filter(Boolean)
    }

    // Unique tags used by links in a workspace (for the filter bar)
    workspaceTags(workspaceId) {
        const usedUuids = new Set(this.getLinksForWorkspace(workspaceId).flatMap((l) => l.tagUuids || []))
        return this.tags.filter((t) => usedUuids.has(t.uuid))
    }

    // ---- Sync ----------------------------------------------------------------

    isSyncConfigured() {
        return Boolean(this.syncConfig.apiUrl && this.syncConfig.apiToken)
    }

    isConnected() {
        return this.connectionStatus === 'connected' && Boolean(this.syncConfig.apiUrl)
    }

    credentials() {
        return { apiUrl: this.syncConfig.apiUrl, apiToken: this.syncConfig.apiToken }
    }

    // Fire-and-forget remote replication of a local change (only while connected)
    replicate(call, failureMessage) {
        if (!this.isConnected()) return
        Promise.resolve(call()).then((result) => {
            if (!result?.ok) this.notify(`${failureMessage}: ${result?.error || 'erro desconhecido'}`, 'error')
        })
    }

    setSyncConfig({ apiUrl, apiToken }) {
        const patch = {}
        if (apiUrl !== undefined) patch.apiUrl = apiUrl.trim()
        if (apiToken !== undefined) patch.apiToken = apiToken.trim()
        this.saveSyncConfig(patch)
        this.connectionStatus = this.isSyncConfigured() ? 'disconnected' : 'unconfigured'
        this.emit()
    }

    async testConnection() {
        if (!this.isSyncConfigured()) return { ok: false, error: 'URL e token são obrigatórios' }
        this.connectionStatus = 'testing'
        this.emit()
        const result = await this.api.testConnection(this.credentials())
        this.connectionStatus = result.ok ? 'connected' : 'disconnected'
        this.emit()
        if (result.ok) await this.applyPull()
        return result
    }

    async applyPull() {
        if (!this.isConnected()) return { ok: false, error: 'Not connected to API' }
        const result = await this.api.pullSync(this.credentials())
        if (!result.ok || !result.data) return result

        const serverData = { workspaces: result.data.workspaces || [], links: result.data.links || [] }
        const { uuidReconciliation } = runAnalysis(this.workspaces, this.links, serverData)
        for (const [oldUuid, newUuid] of Object.entries(uuidReconciliation)) {
            this.reconcileWorkspaceUuid(oldUuid, newUuid)
        }
        this.mergeWorkspaces(serverData.workspaces)
        this.mergeLinks(serverData.links)
        // Analyse again after merging so data that just arrived counts as synced
        this.setSyncAnalysis(runAnalysis(this.workspaces, this.links, serverData).analysis)

        // Merge tags from remote links into local tag store
        const remoteTags = []
        const seen = new Set()
        for (const link of serverData.links) {
            for (const tag of (link.tags || [])) {
                if (!seen.has(tag.uuid)) {
                    remoteTags.push(tag)
                    seen.add(tag.uuid)
                }
            }
        }
        this.mergeTags(remoteTags)
        this.emit()
        return { ok: true }
    }

    reconcileWorkspaceUuid(oldUuid, newUuid) {
        this.setWorkspaces(this.workspaces.map((ws) => ws.uuid === oldUuid ? { ...ws, uuid: newUuid } : ws))
        this.setLinks(this.links.map((l) => l.workspaceId === oldUuid ? { ...l, workspaceId: newUuid } : l))
        if (this.selectedWorkspaceId === oldUuid) this.selectedWorkspaceId = newUuid
    }

    // Adds remote workspaces missing locally (by uuid), ignores existing
    mergeWorkspaces(remoteWorkspaces) {
        const existingUuids = new Set(this.workspaces.map((w) => w.uuid))
        const incoming = remoteWorkspaces
            .filter((w) => !existingUuids.has(w.uuid))
            .map((w) => ({
                id: Date.now() + Math.random(),
                uuid: w.uuid,
                name: w.name,
                createdAt: now(),
                updatedAt: now()
            }))
        if (incoming.length > 0) this.setWorkspaces([...this.workspaces, ...incoming])
    }

    mergeLinks(remoteLinks) {
        const existingUuids = new Set(this.links.map((l) => l.uuid))
        const incoming = remoteLinks
            .filter((l) => !existingUuids.has(l.uuid))
            .map((l) => ({
                id: Date.now() + Math.random(),
                uuid: l.uuid,
                url: l.url,
                name: l.name || '',
                description: l.description || '',
                workspaceId: l.workspace_uuid,
                tagUuids: (l.tags || []).map((t) => t.uuid),
                createdAt: now(),
                updatedAt: now()
            }))
        if (incoming.length > 0) this.setLinks([...this.links, ...incoming])
    }

    linkPayload(link) {
        return {
            uuid: link.uuid,
            url: link.url,
            name: link.name || null,
            description: link.description || null,
            tags: this.tagsForLink(link).map((t) => ({ uuid: t.uuid, name: t.name }))
        }
    }

    async syncWorkspace(workspaceUuid = this.selectedWorkspaceId) {
        const workspace = this.workspaces.find((w) => w.uuid === workspaceUuid)
        if (!workspace) return { ok: false, error: 'Workspace não encontrado' }
        if (!this.isConnected()) return { ok: false, error: 'Not connected to API' }

        this.syncStatus = 'syncing'
        this.syncError = null
        this.syncingWorkspaceUuid = workspaceUuid
        this.emit()

        const result = await this.api.pushWorkspace({
            ...this.credentials(),
            workspace: { uuid: workspace.uuid, name: workspace.name },
            links: this.getLinksForWorkspace(workspaceUuid).map((l) => this.linkPayload(l))
        })

        if (result.ok) {
            this.saveSyncConfig({ lastSynced: now() })
            this.syncStatus = 'success'
        } else {
            this.syncStatus = 'error'
            this.syncError = result.error
        }
        this.syncingWorkspaceUuid = null
        this.emit()
        await this.applyPull()
        return result
    }

    /**
     * Syncs a single link to the server (auto-creates the workspace there).
     * Updates syncAnalysis for the link and recalculates its workspace status.
     */
    async syncSingleLink(linkUuid) {
        const link = this.links.find((l) => l.uuid === linkUuid)
        const workspace = link && this.workspaces.find((w) => w.uuid === link.workspaceId)
        if (!workspace) return { ok: false, error: 'Workspace não encontrado' }
        if (!this.isConnected()) return { ok: false, error: 'Not connected to API' }

        this.syncingLinkUuid = linkUuid
        this.emit()
        const result = await this.api.pushWorkspace({
            ...this.credentials(),
            workspace: { uuid: workspace.uuid, name: workspace.name },
            links: [this.linkPayload(link)]
        })

        if (result.ok) {
            const updatedLinks = { ...this.syncAnalysis.links, [linkUuid]: 'synced' }
            const remainingUnsynced = this.getLinksForWorkspace(workspace.uuid).filter((l) =>
                l.uuid !== linkUuid && updatedLinks[l.uuid] === 'unsynced'
            ).length
            this.setSyncAnalysis({
                ...this.syncAnalysis,
                links: updatedLinks,
                workspaces: { ...this.syncAnalysis.workspaces, [workspace.uuid]: remainingUnsynced === 0 ? 'synced' : 'partial' }
            })
        }
        this.syncingLinkUuid = null
        this.emit()
        return result
    }

    removeAnalysisEntries({ workspaceUuid, linkUuids = [] }) {
        const workspaces = { ...this.syncAnalysis.workspaces }
        const links = { ...this.syncAnalysis.links }
        if (workspaceUuid) delete workspaces[workspaceUuid]
        linkUuids.forEach((uuid) => delete links[uuid])
        this.setSyncAnalysis({ ...this.syncAnalysis, workspaces, links })
    }

    // A link is flagged when connected, analysed, and not known to the server
    isLinkUnsynced(linkUuid) {
        return this.isConnected()
            && Boolean(this.syncAnalysis.lastAnalyzedAt)
            && this.syncAnalysis.links[linkUuid] !== 'synced'
    }

    workspaceSyncStatus(workspaceUuid) {
        if (!this.isConnected() || !this.syncAnalysis.lastAnalyzedAt) return null
        return this.syncAnalysis.workspaces[workspaceUuid] || 'unsynced'
    }
}
