import os from 'os'
import fs from 'fs'
import { join } from 'path'

// Mirrors Electron's app.getPath('appData') so the TUI reads the same
// config.json the desktop app (electron-store) used to write.
export function appDataDir() {
    if (process.platform === 'win32') {
        return process.env.APPDATA || join(os.homedir(), 'AppData', 'Roaming')
    }
    if (process.platform === 'darwin') {
        return join(os.homedir(), 'Library', 'Application Support')
    }
    return process.env.XDG_CONFIG_HOME || join(os.homedir(), '.config')
}

export function configDir() {
    return process.env.PHANTOM_CONFIG_DIR || join(appDataDir(), 'Phantom')
}

export function configFile() {
    return join(configDir(), 'config.json')
}

// MIGRATION: users upgrading straight from Mini Browser keep their data.
export function runLegacyDirMigration() {
    const phantomPath = configDir()
    const miniBrowserPath = join(appDataDir(), 'Mini Browser')
    if (process.env.PHANTOM_CONFIG_DIR) return
    if (!fs.existsSync(miniBrowserPath)) return
    if (fs.existsSync(phantomPath)) return

    try {
        fs.renameSync(miniBrowserPath, phantomPath)
    } catch (renameErr) {
        // Cross-device rename fails with EXDEV; fall back to recursive copy
        if (renameErr.code !== 'EXDEV') return
        try {
            fs.cpSync(miniBrowserPath, phantomPath, { recursive: true })
            fs.rmSync(miniBrowserPath, { recursive: true, force: true })
        } catch { /* keep legacy dir untouched on failure */ }
    }
}
