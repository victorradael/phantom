import { useEffect, useState, useSyncExternalStore } from 'react'
import { useStdout } from 'ink'

// Re-renders whenever the Phantom core emits a change.
export function usePhantom(phantom) {
    useSyncExternalStore(
        (cb) => phantom.subscribe(cb),
        () => phantom.version
    )
    return phantom
}

export function useTerminalSize() {
    const { stdout } = useStdout()
    const [size, setSize] = useState({ columns: stdout.columns || 80, rows: stdout.rows || 24 })
    useEffect(() => {
        const onResize = () => setSize({ columns: stdout.columns || 80, rows: stdout.rows || 24 })
        stdout.on('resize', onResize)
        return () => stdout.off('resize', onResize)
    }, [stdout])
    return size
}

// Keeps `index` inside a window of `size` rows, scrolling only when needed.
export function scrollWindow(index, total, size, offset) {
    if (total <= size) return 0
    let next = offset
    if (index < next) next = index
    if (index >= next + size) next = index - size + 1
    return Math.max(0, Math.min(next, total - size))
}

export const truncate = (text, width) => {
    const str = String(text ?? '')
    if (width <= 0) return ''
    return str.length > width ? str.slice(0, Math.max(0, width - 1)) + '…' : str
}
