// Validates URL and restricts to http/https only.
const ALLOWED_PROTOCOLS = ['https:', 'http:']

export const sanitizeUrl = (raw) => {
    let candidate = (raw || '').trim()
    if (!candidate) return null
    if (!/^[a-zA-Z][a-zA-Z0-9+\-.]*:\/\//.test(candidate)) {
        candidate = 'https://' + candidate
    }
    try {
        const parsed = new URL(candidate)
        if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) return null
        return parsed.origin + parsed.pathname + parsed.search + parsed.hash
    } catch {
        return null
    }
}

export const cleanUrl = (url) => url.replace(/^https?:\/\//i, '').replace(/\/$/, '')

// Returns `origin + path` without trailing slash, or null for non-http(s) URLs.
export const apiBase = (apiUrl) => {
    try {
        const parsed = new URL(apiUrl)
        if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) return null
        return parsed.origin + parsed.pathname.replace(/\/$/, '')
    } catch {
        return null
    }
}
