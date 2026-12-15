import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import { Phantom, MAX_TAGS_PER_LINK } from '../src/core/phantom.js'
import { JsonStore } from '../src/core/store.js'
import { sanitizeUrl, cleanUrl } from '../src/core/url.js'
import { isNewer } from '../src/core/updates.js'
import { tempStore } from './helpers.js'

test('sanitizeUrl adds https and rejects non-http protocols', () => {
    assert.equal(sanitizeUrl('example.com'), 'https://example.com/')
    assert.equal(sanitizeUrl('http://a.com/x?y=1#z'), 'http://a.com/x?y=1#z')
    assert.equal(sanitizeUrl('javascript://alert(1)'), null)
    assert.equal(sanitizeUrl('file:///etc/passwd'), null)
    assert.equal(sanitizeUrl('   '), null)
    assert.equal(cleanUrl('https://a.com/b/'), 'a.com/b')
})

test('first run creates a Default workspace and migrates legacy urls', () => {
    const { store } = tempStore({ urls: [{ id: 1, url: 'https://old.com', alias: 'Old' }] })
    const phantom = new Phantom({ store })
    assert.equal(phantom.workspaces.length, 1)
    assert.equal(phantom.workspaces[0].name, 'Default')
    assert.equal(phantom.links.length, 1)
    assert.equal(phantom.links[0].name, 'Old')
    assert.equal(phantom.links[0].workspaceId, phantom.workspaces[0].uuid)
    assert.equal(phantom.selectedWorkspaceId, phantom.workspaces[0].uuid)
})

test('reads data written by the Electron app (electron-store format)', () => {
    const { store, file } = tempStore({
        workspaces: [{ id: 1, uuid: 'w1', name: 'Trabalho' }],
        links: [{ id: 1, uuid: 'l1', url: 'https://a.com/', name: 'A', workspaceId: 'w1', tagUuids: ['t1'] }],
        tags: [{ uuid: 't1', name: 'dev' }],
        syncConfig: { apiUrl: 'http://x', apiToken: 'tok', lastSynced: null },
        someUnknownKey: 42
    })
    const phantom = new Phantom({ store })
    assert.equal(phantom.selectedWorkspace.name, 'Trabalho')
    assert.deepEqual(phantom.tagsForLink(phantom.links[0]).map((t) => t.name), ['dev'])
    assert.equal(phantom.connectionStatus, 'disconnected')

    phantom.createLink('b.com', 'B', [])
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.equal(saved.someUnknownKey, 42, 'unknown keys are preserved')
    assert.equal(saved.links.length, 2)
    // Windows has no POSIX permission bits
    if (process.platform !== 'win32') assert.equal((fs.statSync(file).mode & 0o777), 0o600)
})

test('workspaces: duplicate names select the existing one; removal cascades links', () => {
    const { store } = tempStore()
    const phantom = new Phantom({ store })
    const { workspace } = phantom.addWorkspace('Estudos')
    assert.equal(phantom.selectedWorkspaceId, workspace.uuid)
    phantom.createLink('a.com', '', [])

    const dup = phantom.addWorkspace('estudos')
    assert.equal(dup.isDuplicate, true)
    assert.equal(phantom.workspaces.length, 2)

    phantom.removeWorkspace(workspace.uuid)
    assert.equal(phantom.workspaces.length, 1)
    assert.equal(phantom.links.length, 0)
    assert.equal(phantom.selectedWorkspaceId, phantom.workspaces[0].uuid)
})

test('links: create, duplicate detection, edit, move, remove', () => {
    const { store } = tempStore()
    const phantom = new Phantom({ store })
    const wsA = phantom.selectedWorkspaceId
    const { workspace: wsB } = phantom.addWorkspace('B')
    phantom.selectWorkspace(wsA)

    const created = phantom.createLink('example.com', ' Exemplo ', ['Dev', 'docs'])
    assert.equal(created.ok, true)
    assert.equal(created.link.url, 'https://example.com/')
    assert.equal(created.link.name, 'Exemplo')
    assert.deepEqual(phantom.tagsForLink(created.link).map((t) => t.name), ['dev', 'docs'])

    const dup = phantom.createLink('https://example.com/', 'Renamed', [])
    assert.equal(dup.isDuplicate, true)
    assert.equal(phantom.links.find((l) => l.uuid === created.link.uuid).name, 'Renamed')

    assert.equal(phantom.createLink('ftp://x.com', '', []).ok, false)
    assert.equal(phantom.createLink('x.com', '', ['a', 'b', 'c', 'd']).ok, false)

    assert.equal(phantom.editLink(created.link.uuid, 'example.org', 'Org', ['news']).ok, true)
    const edited = phantom.links.find((l) => l.uuid === created.link.uuid)
    assert.equal(edited.url, 'https://example.org/')
    assert.deepEqual(phantom.tagsForLink(edited).map((t) => t.name), ['news'])

    phantom.moveLink(created.link.uuid, wsB.uuid)
    assert.equal(phantom.getLinksForWorkspace(wsB.uuid).length, 1)

    phantom.removeLink(created.link.uuid)
    assert.equal(phantom.links.length, 0)
})

test('tags are case-insensitive, reused, limited per link and scoped per workspace', () => {
    const { store } = tempStore()
    const phantom = new Phantom({ store })
    phantom.createLink('a.com', '', ['JS'])
    phantom.createLink('b.com', '', ['js', 'tutorial'])
    assert.equal(phantom.tags.length, 2)
    assert.deepEqual(phantom.workspaceTags(phantom.selectedWorkspaceId).map((t) => t.name), ['js', 'tutorial'])
    assert.equal(MAX_TAGS_PER_LINK, 3)
})

test('global search is case-insensitive and grouped by workspace', () => {
    const { store } = tempStore()
    const phantom = new Phantom({ store })
    phantom.createLink('github.com/one', 'One', [])
    phantom.addWorkspace('Outro')
    phantom.createLink('gitlab.com', 'GitHub mirror', [])
    phantom.createLink('example.com', '', [])

    const groups = phantom.searchLinks('GITHUB')
    assert.equal(groups.length, 2)
    assert.deepEqual(groups.map((g) => g.workspaceName), ['Default', 'Outro'])
    assert.deepEqual(phantom.searchLinks(''), [])
})

test('corrupt config is backed up instead of silently lost', () => {
    const { file, dir } = tempStore()
    fs.writeFileSync(file, '{not json')
    const store = new JsonStore(file)
    assert.deepEqual(store.data, {})
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('config.json.corrupt-')))
})

test('update version comparison', () => {
    assert.equal(isNewer('v3.0.0', '2.22.0'), true)
    assert.equal(isNewer('2.22.0', '2.22.0'), false)
    assert.equal(isNewer('2.21.9', '2.22.0'), false)
})
