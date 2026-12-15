import { apiBase } from './url.js'

// HTTP client for the Phantom sync backend (FastAPI). Every call resolves to
// `{ ok, data?, error? }` and never throws, matching the old Electron IPC contract.

const INVALID_PROTOCOL = { ok: false, error: 'Invalid protocol — use http or https' }

async function request(apiUrl, apiToken, path, { method = 'GET', body, timeout = 10000, allow404 = false, json = false } = {}) {
    const base = apiBase(apiUrl)
    if (!base) return INVALID_PROTOCOL
    try {
        const headers = { Authorization: `Bearer ${apiToken}` }
        if (body !== undefined) headers['Content-Type'] = 'application/json'
        const res = await fetch(`${base}${path}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(timeout)
        })
        if (res.ok) return json ? { ok: true, data: await res.json() } : { ok: true }
        if (allow404 && res.status === 404) return { ok: true }
        const errorText = json ? await res.text().catch(() => '') : ''
        return { ok: false, error: `HTTP ${res.status}${errorText ? ': ' + errorText : ''}` }
    } catch (err) {
        return { ok: false, error: err.message || 'Request failed' }
    }
}

export async function testConnection({ apiUrl, apiToken }) {
    const base = apiBase(apiUrl)
    if (!base) return INVALID_PROTOCOL
    try {
        const healthRes = await fetch(`${base}/health`, { signal: AbortSignal.timeout(5000) })
        if (!healthRes.ok) return { ok: false, error: `HTTP ${healthRes.status}` }

        const authRes = await fetch(`${base}/admin/verify`, {
            headers: { Authorization: `Bearer ${apiToken}` },
            signal: AbortSignal.timeout(5000)
        })
        if (authRes.ok) return { ok: true }
        if (authRes.status === 401 || authRes.status === 403) {
            return { ok: false, error: 'Token inválido ou sem permissão' }
        }
        return { ok: false, error: `HTTP ${authRes.status}` }
    } catch (err) {
        return { ok: false, error: err.message || 'Connection failed' }
    }
}

export const pullSync = ({ apiUrl, apiToken }) =>
    request(apiUrl, apiToken, '/sync', { json: true })

export const pushWorkspace = ({ apiUrl, apiToken, workspace, links }) =>
    request(apiUrl, apiToken, '/sync', { method: 'POST', body: { workspace, links }, timeout: 15000, json: true })

export const updateSyncedLink = ({ apiUrl, apiToken, uuid, payload }) =>
    request(apiUrl, apiToken, `/sync/link/${encodeURIComponent(uuid)}`, { method: 'PATCH', body: payload })

export const deleteSyncedLink = ({ apiUrl, apiToken, uuid }) =>
    request(apiUrl, apiToken, `/sync/link/${encodeURIComponent(uuid)}`, { method: 'DELETE', allow404: true })

export const deleteSyncedWorkspace = ({ apiUrl, apiToken, uuid }) =>
    request(apiUrl, apiToken, `/sync/workspace/${encodeURIComponent(uuid)}`, { method: 'DELETE', allow404: true })
