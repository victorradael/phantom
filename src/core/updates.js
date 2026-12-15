const LATEST_RELEASE_URL = 'https://api.github.com/repos/victorradael/phantom/releases/latest'
export const INSTALL_COMMAND = 'curl -fsSL https://raw.githubusercontent.com/victorradael/phantom/master/scripts/install.sh | bash'

const parse = (v) => String(v).replace(/^v/, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0)

export function isNewer(candidate, current) {
    const a = parse(candidate)
    const b = parse(current)
    for (let i = 0; i < 3; i++) {
        if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0)
    }
    return false
}

// Returns { version, url } when a newer GitHub release exists, otherwise null.
export async function checkForUpdate(currentVersion) {
    try {
        const res = await fetch(LATEST_RELEASE_URL, {
            headers: { Accept: 'application/vnd.github+json' },
            signal: AbortSignal.timeout(5000)
        })
        if (!res.ok) return null
        const release = await res.json()
        if (!release?.tag_name || !isNewer(release.tag_name, currentVersion)) return null
        return { version: release.tag_name.replace(/^v/, ''), url: release.html_url }
    } catch {
        return null
    }
}
