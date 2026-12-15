import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Phantom } from '../src/core/phantom.js'
import { runAnalysis } from '../src/core/analysis.js'
import { tempStore, startMockServer, settle } from './helpers.js'

async function connected(server, initial) {
    const { store } = tempStore(initial)
    const phantom = new Phantom({ store })
    phantom.setSyncConfig({ apiUrl: server.url, apiToken: server.token })
    const result = await phantom.testConnection()
    assert.equal(result.ok, true, result.error)
    return phantom
}

test('testConnection reports invalid tokens and protocols', async () => {
    const server = await startMockServer()
    try {
        const { store } = tempStore()
        const phantom = new Phantom({ store })
        assert.equal(phantom.connectionStatus, 'unconfigured')

        phantom.setSyncConfig({ apiUrl: server.url, apiToken: 'wrong' })
        const bad = await phantom.testConnection()
        assert.equal(bad.ok, false)
        assert.match(bad.error, /Token inválido/)
        assert.equal(phantom.connectionStatus, 'disconnected')

        phantom.setSyncConfig({ apiUrl: 'ftp://x', apiToken: 'x' })
        assert.match((await phantom.testConnection()).error, /Invalid protocol/)
    } finally {
        await server.close()
    }
})

test('push workspace, then pull marks everything synced', async () => {
    const server = await startMockServer()
    try {
        const phantom = await connected(server)
        phantom.createLink('a.com', 'A', ['dev'])
        phantom.createLink('b.com', '', [])
        const ws = phantom.selectedWorkspace

        // Analysis after connecting: nothing on the server yet
        assert.equal(phantom.workspaceSyncStatus(ws.uuid), 'unsynced')

        const result = await phantom.syncWorkspace(ws.uuid)
        assert.equal(result.ok, true)
        assert.ok(phantom.syncConfig.lastSynced)
        assert.equal(server.state.links.length, 2)
        assert.deepEqual(server.state.links[0].tags.map((t) => t.name), ['dev'])
        assert.equal(phantom.workspaceSyncStatus(ws.uuid), 'synced')
        assert.equal(phantom.isLinkUnsynced(phantom.links[0].uuid), false)
    } finally {
        await server.close()
    }
})

test('single link sync updates link and workspace status', async () => {
    const server = await startMockServer()
    try {
        const phantom = await connected(server)
        await phantom.syncWorkspace()
        const { link: l1 } = phantom.createLink('one.com', '', [])
        const { link: l2 } = phantom.createLink('two.com', '', [])
        await phantom.applyPull()
        const ws = phantom.selectedWorkspaceId
        assert.equal(phantom.workspaceSyncStatus(ws), 'partial')
        assert.equal(phantom.isLinkUnsynced(l1.uuid), true)

        await phantom.syncSingleLink(l1.uuid)
        assert.equal(phantom.isLinkUnsynced(l1.uuid), false)
        assert.equal(phantom.workspaceSyncStatus(ws), 'partial')
        await phantom.syncSingleLink(l2.uuid)
        assert.equal(phantom.workspaceSyncStatus(ws), 'synced')
    } finally {
        await server.close()
    }
})

test('local edits, moves and deletions replicate while connected', async () => {
    const server = await startMockServer()
    try {
        const phantom = await connected(server)
        const { workspace: other } = phantom.addWorkspace('Outro')
        phantom.selectWorkspace(phantom.workspaces[0].uuid)
        const { link } = phantom.createLink('a.com', 'A', [])
        await phantom.syncWorkspace()
        await phantom.syncWorkspace(other.uuid)

        phantom.editLink(link.uuid, 'a.org', 'A2', ['x'])
        await settle()
        assert.equal(server.state.links[0].url, 'https://a.org/')
        assert.deepEqual(server.state.links[0].tags, [{ uuid: phantom.tags[0].uuid, name: 'x' }])

        phantom.moveLink(link.uuid, other.uuid)
        await settle()
        assert.equal(server.state.links[0].workspace_uuid, other.uuid)

        phantom.removeLink(link.uuid)
        await settle()
        assert.equal(server.state.links.length, 0)

        phantom.removeWorkspace(other.uuid)
        await settle()
        assert.equal(server.state.workspaces.some((w) => w.uuid === other.uuid), false)
    } finally {
        await server.close()
    }
})

test('pull merges remote data and reconciles workspace UUIDs by name', async () => {
    const server = await startMockServer()
    try {
        server.state.workspaces.push({ uuid: 'srv-ws', name: 'Default' }, { uuid: 'srv-2', name: 'Remoto' })
        server.state.links.push(
            { uuid: 'srv-l1', url: 'https://remote.com/', name: 'R', workspace_uuid: 'srv-2', tags: [{ uuid: 'tg', name: 'remote' }] }
        )
        const phantom = await connected(server, {
            workspaces: [{ id: 1, uuid: 'local-ws', name: 'Default' }],
            links: [{ id: 1, uuid: 'local-l', url: 'https://local.com/', name: '', workspaceId: 'local-ws', tagUuids: [] }]
        })

        // Local "Default" adopted the server UUID, and its link followed
        assert.deepEqual(phantom.workspaces.map((w) => w.uuid), ['srv-ws', 'srv-2'])
        assert.equal(phantom.selectedWorkspaceId, 'srv-ws')
        assert.equal(phantom.links.find((l) => l.uuid === 'local-l').workspaceId, 'srv-ws')
        assert.equal(phantom.links.find((l) => l.uuid === 'srv-l1').workspaceId, 'srv-2')
        assert.deepEqual(phantom.tags.map((t) => t.name), ['remote'])
        assert.equal(phantom.workspaceSyncStatus('srv-ws'), 'partial')
    } finally {
        await server.close()
    }
})

test('offline: local changes work and never hit the network', async () => {
    const server = await startMockServer()
    try {
        const { store } = tempStore()
        const phantom = new Phantom({ store })
        phantom.setSyncConfig({ apiUrl: server.url, apiToken: server.token })
        const { link } = phantom.createLink('a.com', '', [])
        phantom.removeLink(link.uuid)
        await settle()
        assert.equal(server.state.calls.length, 0)
        assert.equal((await phantom.syncWorkspace()).ok, false)
    } finally {
        await server.close()
    }
})

test('runAnalysis matches links by URL, then by name', () => {
    const { analysis } = runAnalysis(
        [{ uuid: 'w', name: 'W' }],
        [
            { uuid: 'a', url: 'https://a/', name: '', workspaceId: 'w' },
            { uuid: 'b', url: 'https://changed/', name: 'B', workspaceId: 'w' },
            { uuid: 'c', url: 'https://c/', name: '', workspaceId: 'w' }
        ],
        { workspaces: [{ uuid: 'w', name: 'w' }], links: [{ url: 'https://a/' }, { url: 'https://b/', name: 'B' }] }
    )
    assert.deepEqual(analysis.links, { a: 'synced', b: 'synced', c: 'unsynced' })
    assert.equal(analysis.workspaces.w, 'partial')
})
