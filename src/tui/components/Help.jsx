import { Box, Text, useInput } from 'ink'
import { Modal } from './Modals.jsx'
import { theme } from '../theme.js'

export const KEYMAP = [
    ['Geral', [
        ['Tab / ← →', 'alternar entre workspaces e links'],
        ['/', 'buscar links em todos os workspaces'],
        ['1–9', 'ir direto para o workspace N'],
        ['s', 'configurações (sync e navegador)'],
        ['r', 'conectar / puxar dados do servidor'],
        ['b', 'abrir o cofre do Bitwarden'],
        ['U', 'detalhes da atualização disponível'],
        ['?', 'esta ajuda'],
        ['q / Ctrl+Q', 'sair']
    ]],
    ['Workspaces', [
        ['↑↓ / j k', 'navegar'],
        ['Enter', 'abrir workspace (foca os links)'],
        ['n', 'novo workspace'],
        ['u', 'sincronizar workspace'],
        ['d', 'remover workspace e seus links']
    ]],
    ['Links', [
        ['↑↓ / j k', 'navegar'],
        ['Enter / o', 'abrir no navegador'],
        ['a', 'adicionar link'],
        ['e', 'editar link'],
        ['y', 'copiar URL'],
        ['m', 'mover para outro workspace'],
        ['t', 'filtrar por tags (E lógico)'],
        ['c', 'limpar filtro'],
        ['u', 'sincronizar link (⇡ = pendente)'],
        ['d', 'remover link']
    ]]
]

const Section = ([section, keys]) => (
    <Box key={section} flexDirection="column" marginBottom={1}>
        <Text bold color={theme.accent}>{section}</Text>
        {keys.map(([key, desc]) => (
            <Text key={key}>
                <Text color={theme.text}>{`  ${key}`.padEnd(14)}</Text>
                <Text color={theme.muted}>{desc}</Text>
            </Text>
        ))}
    </Box>
)

export default function Help({ onClose, width = 100 }) {
    useInput(() => onClose())
    const [general, ...panes] = KEYMAP
    return (
        <Modal title="Atalhos do Phantom" width={width} footer="Qualquer tecla para fechar">
            <Box>
                <Box flexDirection="column" width={Math.floor((width - 4) / 2)}>{Section(general)}</Box>
                <Box flexDirection="column">{panes.map(Section)}</Box>
            </Box>
        </Modal>
    )
}
