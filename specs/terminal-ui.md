# Migração do Phantom de Electron para Interface de Terminal (TUI)

## 1. Objetivo Principal
Substituir a aplicação Electron por uma aplicação de terminal interativa (no estilo do Claude Code: abre uma interface, navega, acessa, edita e configura), preservando o propósito do Phantom — armazenar e consumir links úteis, offline-first, com sync opcional para um servidor externo — e reduzindo o custo de manutenção do empacotamento desktop.

## 2. Requisitos
- **Stack:** Node.js ≥ 20, [Ink 6](https://github.com/vadimdemedes/ink) + React 19 para a interface, esbuild para gerar um único arquivo `dist/phantom.mjs`. Sem dependências nativas.
- **Separação de camadas:** `src/core/` contém toda a lógica (persistência, links, workspaces, tags, sync, análise) sem dependência de UI; `src/tui/` contém apenas apresentação e teclado.
- **Compatibilidade de dados:** ler e escrever o mesmo `config.json` do `electron-store` (mesmas chaves: `workspaces`, `links`, `tags`, `syncConfig`, `syncAnalysis`, `urls`). Chaves desconhecidas são preservadas. Escrita atômica, permissão `0600`.
- **Offline-first:** toda mutação é persistida localmente antes; a replicação remota só acontece quando conectado e nunca bloqueia a UI.
- **Contrato de API inalterado:** mesmas rotas do backend (`/health`, `/admin/verify`, `GET/POST /sync`, `PATCH/DELETE /sync/link/{uuid}`, `DELETE /sync/workspace/{uuid}`) e mesmos payloads.

## 3. Mapa de Funcionalidades (Electron → TUI)

| Funcionalidade no Electron | Na TUI | Atalho |
| :--- | :--- | :--- |
| Workspaces (criar, selecionar, remover em cascata) | Mantido | `n`, `↑↓`/`1–9`, `d` |
| Links (criar, editar, remover, apelido) | Mantido | `a`, `e`, `d` |
| Detecção de link duplicado no workspace | Mantido | — |
| Mover link (dropdown / arrastar) | Seletor de workspace | `m` |
| Copiar URL | Clipboard do sistema (wl-copy/xclip/xsel/pbcopy/clip) com fallback OSC 52 | `y` |
| Tags (máx. 3, texto livre, case-insensitive) | Mantido (separadas por vírgula) | no formulário |
| Filtro por tags (E lógico) | Seletor múltiplo | `t`, `c` |
| Busca global agrupada por workspace | Mantido, com debounce | `/` |
| Configuração da API (URL + token) e teste de conexão | Tela de configurações; conecta automaticamente ao abrir | `s`, `r` |
| Sync de workspace / de link / pull + análise | Mantido, com indicadores `✓ ◐ ○ ⇡` | `u`, `r` |
| Replicação remota de edição/movimento/remoção | Mantido | — |
| Reconciliação de UUID de workspace por nome | Mantido | — |
| Migração de URLs legadas e do diretório "Mini Browser" | Mantido | — |
| Navegador embutido (webview) | Abre no navegador padrão, num comando configurável ou num navegador de terminal (w3m/lynx/carbonyl) que assume o TTY | `Enter`/`o` |
| Barra lateral do Bitwarden | Abre o cofre web no navegador | `b` |
| Atualização automática (electron-updater) | Aviso de nova versão + comando de instalação | `U` |
| `Ctrl + Q` para sair | Mantido (também `q`) | `q`, `Ctrl+Q` |
| Always on top, Mini Player, janela frameless, splash, fundo interativo, favicons | **Removidos** — são recursos de janela gráfica sem equivalente em terminal (o terminal do usuário controla posição/tamanho) | — |

### Limitação conhecida
A chave `urls_v2` (formato anterior a workspaces) era criptografada com o `safeStorage` do Electron e não pode ser lida fora dele. Na prática ela já havia sido migrada para workspaces pelo app desktop; apenas a chave legada `urls` (texto puro) é migrada pela TUI.

## 4. Exemplos de I/O
- **Adicionar link:** `a` → URL `example.com/x`, Nome `Exemplo`, Tags `news, dev` → salvo como `https://example.com/x` com 2 tags; toast "Link adicionado com sucesso!".
- **Tags demais:** Tags `a, b, c, d` → formulário permanece aberto com "Máximo de 3 tags por link".
- **Sync:** com API configurada, `u` no painel de workspaces envia `POST /sync` com `{ workspace: { uuid, name }, links: [{ uuid, url, name, description, tags: [{ uuid, name }] }] }`, depois executa o pull e recalcula a análise.

## 5. Restrições (Anti-objetivos)
- **Não** alterar o backend nem o contrato da API.
- **Não** exigir rede para nenhuma operação local.
- **Não** tentar renderizar páginas web dentro da TUI.
- **Não** introduzir dependências nativas (o bundle deve rodar com `node` puro).

## 6. Etapas
1. Core UI-agnóstico (`src/core`) portado dos hooks React e do `electron/main.js`, com testes (`test/`, `node --test`) contra um mock do backend.
2. Interface Ink (`src/tui`): painéis de workspaces e links, modais (formulário, confirmação, seletor, busca, ajuda, configurações).
3. Distribuição: `scripts/build.mjs` → `dist/phantom.mjs`; `install.sh`/`uninstall.sh` instalam em `~/.local` e removem a versão desktop preservando os dados; workflow de release publica o bundle.
4. Documentação (README, INSTALL, esta spec).

## 7. Próximos passos sugeridos
- Executáveis standalone (Node SEA ou Bun) para dispensar o Node instalado.
- Script de instalação para Windows (PowerShell).
- Subcomandos não interativos (`phantom add <url>`, `phantom open <busca>`).
