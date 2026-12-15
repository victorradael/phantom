import { useState, useEffect, useMemo } from 'react'
import { Box, Text, useInput } from 'ink'
import TextInput from './TextInput.jsx'
import { Modal } from './Modals.jsx'
import { theme } from '../theme.js'
import { cleanUrl } from '../../core/url.js'
import { scrollWindow, truncate } from '../hooks.js'

const DEBOUNCE_MS = 150

/**
 * Global search across every workspace (URL or name, case-insensitive),
 * with results grouped by workspace.
 */
export default function Search({ phantom, onOpen, onReveal, onCancel, height = 12, width = 72 }) {
    const [query, setQuery] = useState('')
    const [debouncedQuery, setDebouncedQuery] = useState('')
    const [index, setIndex] = useState(0)
    const [offset, setOffset] = useState(0)

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedQuery(query.trim()), DEBOUNCE_MS)
        return () => clearTimeout(timer)
    }, [query])

    // Flatten groups into renderable rows; only link rows are selectable
    const rows = useMemo(() => {
        const out = []
        for (const group of phantom.searchLinks(debouncedQuery)) {
            out.push({ type: 'group', key: `g-${group.workspaceId}`, label: group.workspaceName, count: group.links.length })
            for (const link of group.links) out.push({ type: 'link', key: link.uuid, link })
        }
        return out
    }, [debouncedQuery, phantom, phantom.version])

    const selectable = rows.map((r, i) => (r.type === 'link' ? i : -1)).filter((i) => i >= 0)
    const totalResults = selectable.length

    useEffect(() => {
        setIndex(0)
        setOffset(0)
    }, [debouncedQuery])

    const current = rows[selectable[index]]

    useInput((input, key) => {
        if (key.escape) return onCancel()
        if (key.downArrow || key.upArrow) {
            const next = Math.max(0, Math.min(totalResults - 1, index + (key.downArrow ? 1 : -1)))
            setIndex(next)
            setOffset((o) => scrollWindow(selectable[next] ?? 0, rows.length, height, o))
            return
        }
        if (!current) return
        if (key.return) return onOpen(current.link)
        if (key.tab) return onReveal(current.link)
    })

    const visible = rows.slice(offset, offset + height)

    return (
        <Modal title="Buscar links" width={width} footer="↑↓ navegar · Enter abrir · Tab ir até o link · Esc fechar">
            <Box>
                <Text color={theme.accent}>/ </Text>
                <TextInput value={query} onChange={setQuery} placeholder="Buscar por nome ou URL…" width={width - 8} />
            </Box>
            <Box flexDirection="column" marginTop={1}>
                {debouncedQuery && totalResults === 0 && (
                    <Text color={theme.muted}>Nenhum link encontrado para “{debouncedQuery}”.</Text>
                )}
                {visible.map((row) => {
                    if (row.type === 'group') {
                        return (
                            <Text key={row.key} color={theme.accent} bold>
                                ▸ {row.label} <Text color={theme.muted}>({row.count})</Text>
                            </Text>
                        )
                    }
                    const selected = current?.key === row.key
                    const title = row.link.name || cleanUrl(row.link.url)
                    return (
                        <Text key={row.key} inverse={selected} color={selected ? theme.text : theme.muted}>
                            {'  '}{truncate(title, 30).padEnd(30)} <Text color={theme.muted}>{truncate(cleanUrl(row.link.url), width - 40)}</Text>
                        </Text>
                    )
                })}
                {totalResults > 0 && (
                    <Text color={theme.muted} dimColor>{totalResults} resultado{totalResults !== 1 ? 's' : ''}</Text>
                )}
            </Box>
        </Modal>
    )
}
