# Installation & Distribution Guide

Phantom is distributed as a single self-contained file, `phantom.mjs`, that runs on **Node.js 20+**.

## ⬇️ Install (Recommended)

```bash
curl -fsSL https://raw.githubusercontent.com/victorradael/phantom/master/scripts/install.sh | bash
```

The script:
1. Checks for `curl` and Node.js 20+.
2. Removes the old desktop (Electron) Phantom or Mini Browser if present — **your data in `~/.config/Phantom` is kept** and read by the terminal app.
3. Downloads `phantom.mjs` from the latest GitHub release into `~/.local/share/phantom`.
4. Creates the `phantom` launcher in `~/.local/bin`.

Override the locations with `PHANTOM_INSTALL_DIR` and `PHANTOM_BIN_DIR`.

### Manual / Windows
Download `phantom.mjs` from the [latest release](https://github.com/victorradael/phantom/releases/latest) and run:
```bash
node phantom.mjs
```

## 🧹 Uninstall

```bash
curl -fsSL https://raw.githubusercontent.com/victorradael/phantom/master/scripts/uninstall.sh | bash
```
Data in `~/.config/Phantom` is never removed. Delete it manually if you want a clean slate.

## 🗂️ Where is my data?

| OS | Path |
| :--- | :--- |
| Linux | `~/.config/Phantom/config.json` (respects `XDG_CONFIG_HOME`) |
| macOS | `~/Library/Application Support/Phantom/config.json` |
| Windows | `%APPDATA%\Phantom\config.json` |

Set `PHANTOM_CONFIG_DIR` to use another directory. The file is written atomically with `0600` permissions because it holds the sync token.

## 🛠️ Building Locally

This project uses **Yarn 4** via [Corepack](https://yarnpkg.com/corepack):
```bash
corepack enable
corepack install
yarn
yarn build          # dist/phantom.mjs
node dist/phantom.mjs
```

## 🔄 Update Flow

- On startup Phantom checks the latest GitHub release and shows `⬆ vX disponível (U)` in the header when a newer version exists. Press `U` for the update command.
- Re-running `install.sh` always installs the latest release.
- Releases are produced by semantic-release on every push to `master`: CI runs the tests and smoke-runs the bundle on Linux, macOS and Windows (Node 20 and 22), then semantic-release bumps the version, builds `dist/phantom.mjs` and attaches it to the GitHub release. No OS-specific installers are produced.
