import { useState } from 'react'
import { Box, Text, useInput } from 'ink'
import TextInput from './TextInput.jsx'
import { theme } from '../theme.js'
import { scrollWindow, truncate } from '../hooks.js'

export function Modal({ title, children, footer, width = 64 }) {
    return (
        <Box flexDirection="column" borderStyle="round" borderColor={theme.borderFocus} paddingX={1} width={width}>
            <Text bold color={theme.accent}>{title}</Text>
            <Box flexDirection="column" marginTop={1}>{children}</Box>
            {footer && <Box marginTop={1}><Text color={theme.muted}>{footer}</Text></Box>}
        </Box>
    )
}

/**
 * Multi-field form. `fields`: [{ key, label, placeholder?, mask?, hint?, type? }]
 * where `type: 'toggle'` renders a checkbox flipped with Space.
 * Tab/↑↓ move between fields, Enter on the last field (or Ctrl+S) submits,
 * Esc cancels. `onSubmit` may return an error string to keep the form open.
 */
export function Form({ title, fields, initialValues = {}, submitLabel = 'Salvar', onSubmit, onCancel, width = 64 }) {
    const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, initialValues[f.key] ?? ''])))
    const [focus, setFocus] = useState(0)
    const [error, setError] = useState(null)
    const [busy, setBusy] = useState(false)

    const submit = async () => {
        setBusy(true)
        const result = await onSubmit(values)
        setBusy(false)
        if (typeof result === 'string') setError(result)
    }

    useInput((input, key) => {
        if (busy) return
        if (key.escape) return onCancel()
        if (key.downArrow || (key.tab && !key.shift)) return setFocus((f) => (f + 1) % fields.length)
        if (key.upArrow || (key.tab && key.shift)) return setFocus((f) => (f - 1 + fields.length) % fields.length)
        if ((key.ctrl && input === 's') || (key.return && focus === fields.length - 1)) return submit()
        if (key.return) return setFocus((f) => f + 1)
        if (input === ' ' && fields[focus].type === 'toggle') {
            setValues((prev) => ({ ...prev, [fields[focus].key]: !prev[fields[focus].key] }))
        }
    })

    return (
        <Modal title={title} width={width} footer={`Tab/↑↓ campos · Enter ${submitLabel.toLowerCase()} · Esc cancelar`}>
            {fields.map((field, i) => (
                <Box key={field.key} flexDirection="column" marginBottom={i < fields.length - 1 ? 1 : 0}>
                    <Text color={focus === i ? theme.accent : theme.muted}>{focus === i ? '› ' : '  '}{field.label}</Text>
                    <Box paddingLeft={2}>
                        {field.type === 'toggle' ? (
                            <Text color={theme.text}>{values[field.key] ? '[x] sim' : '[ ] não'}</Text>
                        ) : (
                        <TextInput
                            value={values[field.key]}
                            onChange={(v) => { setError(null); setValues((prev) => ({ ...prev, [field.key]: v })) }}
                            isActive={focus === i && !busy}
                            placeholder={field.placeholder}
                            mask={field.mask}
                            width={width - 8}
                        />
                        )}
                    </Box>
                    {field.hint && focus === i && <Box paddingLeft={2}><Text color={theme.muted} dimColor>{field.hint}</Text></Box>}
                </Box>
            ))}
            {busy && <Box marginTop={1}><Text color={theme.info}>Aguarde…</Text></Box>}
            {error && <Box marginTop={1}><Text color={theme.error}>✖ {error}</Text></Box>}
        </Modal>
    )
}

export function Confirm({ title, message, onConfirm, onCancel }) {
    useInput((input, key) => {
        if (input === 'y' || input === 's' || key.return) return onConfirm()
        if (input === 'n' || key.escape) return onCancel()
    })
    return (
        <Modal title={title} footer="Enter/s confirmar · Esc/n cancelar">
            <Text color={theme.text}>{message}</Text>
        </Modal>
    )
}

/**
 * Selectable list. `items`: [{ key, label, detail?, active? }]. With `multi`,
 * Space toggles and the selection is applied live through `onToggle`.
 */
export function Picker({ title, items, onSelect, onCancel, onToggle, multi = false, emptyText = 'Nada aqui.', footer, height = 10, width = 64 }) {
    const [index, setIndex] = useState(0)
    const [offset, setOffset] = useState(0)

    const move = (next) => {
        const clamped = Math.max(0, Math.min(items.length - 1, next))
        setIndex(clamped)
        setOffset((o) => scrollWindow(clamped, items.length, height, o))
    }

    useInput((input, key) => {
        if (key.escape || input === 'q') return onCancel()
        if (key.downArrow || input === 'j') return move(index + 1)
        if (key.upArrow || input === 'k') return move(index - 1)
        if (!items[index]) return
        if (multi && input === ' ') return onToggle(items[index])
        if (key.return) return multi ? onCancel() : onSelect(items[index])
    })

    const visible = items.slice(offset, offset + height)
    return (
        <Modal
            title={title}
            width={width}
            footer={footer || (multi ? '↑↓ navegar · Espaço alternar · Enter/Esc fechar' : '↑↓ navegar · Enter selecionar · Esc cancelar')}
        >
            {items.length === 0 && <Text color={theme.muted}>{emptyText}</Text>}
            {visible.map((item, i) => {
                const selected = offset + i === index
                return (
                    <Text key={item.key} color={selected ? theme.text : theme.muted} inverse={selected}>
                        {multi ? (item.active ? '[x] ' : '[ ] ') : (selected ? '› ' : '  ')}
                        {truncate(item.label, width - 12)}
                        {item.detail ? <Text color={theme.muted}>  {item.detail}</Text> : null}
                    </Text>
                )
            })}
            {items.length > height && (
                <Text color={theme.muted} dimColor>{index + 1}/{items.length}</Text>
            )}
        </Modal>
    )
}
