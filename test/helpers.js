import http from 'http'
import fs from 'fs'
import os from 'os'
import { join } from 'path'
import { JsonStore } from '../src/core/store.js'

export function tempStore(initial) {
    const dir = fs.mkdtempSync(join(os.tmpdir(), 'phantom-test-'))
    const file = join(dir, 'config.json')
    if (initial) fs.writeFileSync(file, JSON.stringify(initial))
    return { store: new JsonStore(file), file, dir }
}

/**
 * In-memory stand-in for the FastAPI sync backend (same routes and payloads).
 */
export async function startMockServer({ token = 'secret' } = {}) {
    const state = { workspaces: [], links: [], calls: [] }

    const server = http.createServer(async (req, res) => {
        let body = ''
        for await (const chunk of req) body += chunk
        const json = body ? JSON.parse(body) : undefined
        state.calls.push({ method: req.method, url: req.url, body: json })

        const send = (status, data) => {
            res.writeHead(status, { 'Content-Type': 'application/json' })
            res.end(data === undefined ? '' : JSON.stringify(data))
        }

        if (req.url === '/health') return send(200, { status: 'ok' })
        if (req.headers.authorization !== `Bearer ${token}`) return send(401, { detail: 'unauthorized' })
        if (req.url === '/admin/verify') return send(200, { ok: true })

        if (req.url === '/sync' && req.method === 'GET') {
            return send(200, { workspaces: state.workspaces, links: state.links })
        }
        if (req.url === '/sync' && req.method === 'POST') {
            const { workspace, links } = json
            if (!state.workspaces.find((w) => w.uuid === workspace.uuid)) state.workspaces.push(workspace)
            for (const l of links) {
                state.links = state.links.filter((x) => x.uuid !== l.uuid)
                state.links.push({ ...l, workspace_uuid: workspace.uuid })
            }
            return send(200, { workspace_id: 1, synced_links: links.length, message: 'ok' })
        }
        const linkMatch = req.url.match(/^\/sync\/link\/(.+)$/)
        if (linkMatch && req.method === 'PATCH') {
            const link = state.links.find((l) => l.uuid === decodeURIComponent(linkMatch[1]))
            if (!link) return send(404, { detail: 'not found' })
            Object.assign(link, Object.fromEntries(Object.entries(json).filter(([, v]) => v !== null)))
            return send(204)
        }
        if (linkMatch && req.method === 'DELETE') {
            state.links = state.links.filter((l) => l.uuid !== decodeURIComponent(linkMatch[1]))
            return send(204)
        }
        const wsMatch = req.url.match(/^\/sync\/workspace\/(.+)$/)
        if (wsMatch && req.method === 'DELETE') {
            const uuid = decodeURIComponent(wsMatch[1])
            state.workspaces = state.workspaces.filter((w) => w.uuid !== uuid)
            state.links = state.links.filter((l) => l.workspace_uuid !== uuid)
            return send(204)
        }
        send(404, { detail: 'not found' })
    })

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${server.address().port}`
    return { url, token, state, close: () => new Promise((r) => server.close(r)) }
}

// Lets fire-and-forget replication requests reach the mock server
export const settle = () => new Promise((r) => setTimeout(r, 100))
