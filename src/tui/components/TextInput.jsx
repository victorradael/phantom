import { useState, useEffect } from 'react'
import { Text, useInput } from 'ink'
import { theme } from '../theme.js'

/**
 * Single-line controlled text input with a movable cursor.
 * Enter/Escape/Tab/arrows up-down are left to the parent.
 */
export default function TextInput({ value, onChange, isActive = true, placeholder = '', mask = false, width }) {
    const [cursor, setCursor] = useState(value.length)

    useEffect(() => {
        if (cursor > value.length) setCursor(value.length)
    }, [value, cursor])

    useInput((input, key) => {
        if (key.return || key.escape || key.tab || key.upArrow || key.downArrow) return
        if (key.leftArrow) return setCursor((c) => Math.max(0, c - 1))
        if (key.rightArrow) return setCursor((c) => Math.min(value.length, c + 1))
        if (key.ctrl && input === 'a') return setCursor(0)
        if (key.ctrl && input === 'e') return setCursor(value.length)
        if (key.ctrl && input === 'u') {
            onChange(value.slice(cursor))
            return setCursor(0)
        }
        if (key.backspace || key.delete) {
            if (cursor === 0) return
            onChange(value.slice(0, cursor - 1) + value.slice(cursor))
            return setCursor(cursor - 1)
        }
        if (key.ctrl || key.meta || !input) return
        // Pasted text may contain newlines; keep it single-line
        const clean = input.replace(/[\r\n]+/g, ' ')
        onChange(value.slice(0, cursor) + clean + value.slice(cursor))
        setCursor(cursor + clean.length)
    }, { isActive })

    const shown = mask ? '•'.repeat(value.length) : value

    if (!shown && placeholder) {
        return (
            <Text>
                {isActive ? <Text inverse> </Text> : null}
                <Text color={theme.muted}>{placeholder}</Text>
            </Text>
        )
    }

    // Keep the cursor visible when the value is wider than the field
    let start = 0
    if (width && shown.length + 1 > width) start = Math.max(0, cursor - width + 1)
    const visible = width ? shown.slice(start, start + width) : shown
    const rel = cursor - start

    if (!isActive) return <Text color={theme.text}>{visible}</Text>

    return (
        <Text color={theme.text}>
            {visible.slice(0, rel)}
            <Text inverse>{visible[rel] || ' '}</Text>
            {visible.slice(rel + 1)}
        </Text>
    )
}
