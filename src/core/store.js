import fs from 'fs'
import { dirname } from 'path'

// Minimal electron-store compatible JSON store: same file format, same keys.
// Writes are atomic (tmp + rename) and the file is kept private (0600) since
// it holds the sync API token.
export class JsonStore {
    constructor(file) {
        this.file = file
        this.data = {}
        try {
            this.data = JSON.parse(fs.readFileSync(file, 'utf8')) || {}
        } catch (err) {
            if (err.code !== 'ENOENT') {
                // Never overwrite a file we failed to parse — keep a backup first
                try { fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`) } catch { /* ignore */ }
            }
            this.data = {}
        }
    }

    get(key, defaultValue) {
        return key in this.data ? this.data[key] : defaultValue
    }

    set(key, value) {
        this.data[key] = value
        this.save()
    }

    delete(key) {
        delete this.data[key]
        this.save()
    }

    save() {
        fs.mkdirSync(dirname(this.file), { recursive: true })
        const tmp = `${this.file}.${process.pid}.tmp`
        fs.writeFileSync(tmp, JSON.stringify(this.data, null, '\t'), { mode: 0o600 })
        fs.renameSync(tmp, this.file)
    }
}
