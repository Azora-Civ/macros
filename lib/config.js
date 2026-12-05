/*
 * Persistent config variables. Definitions live in ../config.js.
 *
 * Only values the user explicitly set are stored, in <game dir>/config/jsMacros/azora_data/config.json.
 * That location is outside both the dev folder and the auto-updated cache folder (which is wiped on
 * every update), so values survive sessions and new versions.
 *
 * Usable without the `bot` global: require("./lib/config.js").get("name")
 */
const Paths = Java.type("java.nio.file.Paths")
const Files = Java.type("java.nio.file.Files")
const StandardCopyOption = Java.type("java.nio.file.StandardCopyOption")

const DATA_DIR = Paths.get("config", "jsMacros", "azora_data").toAbsolutePath()
const FILE = DATA_DIR.resolve("config.json")
const FILE_VERSION = 1

const TYPES = {
    boolean: {
        parse(text) {
            const t = text.trim().toLowerCase()
            if (["true", "on", "yes", "1"].includes(t)) return true
            if (["false", "off", "no", "0"].includes(t)) return false
            throw new Error(`'${text}' is not a boolean (use true/false)`)
        },
        valid: v => typeof v === "boolean",
    },
    int: {
        parse(text) {
            const t = text.trim()
            if (!/^[+-]?\d+$/.test(t)) throw new Error(`'${text}' is not a whole number`)
            const v = Number(t)
            if (!Number.isSafeInteger(v)) throw new Error(`'${text}' is out of range`)
            return v
        },
        valid: v => Number.isSafeInteger(v),
    },
    number: {
        parse(text) {
            const t = text.trim()
            const v = Number(t)
            if (t === "" || !Number.isFinite(v)) throw new Error(`'${text}' is not a number`)
            return v
        },
        valid: v => typeof v === "number" && Number.isFinite(v),
    },
    string: {
        parse: text => text,
        valid: v => typeof v === "string",
    },
}

/** @type {Map<string, {name: string, description: string, type: string, default: any}>} */
const definitions = load_definitions()

function load_definitions() {
    const map = new Map()
    for (const def of require("../config.js")) {
        const where = `config.js entry '${def?.name}'`
        if (typeof def?.name !== "string" || !/^[a-z0-9_]+$/.test(def.name))
            throw new Error(`${where}: name must be lowercase letters, digits or underscores`)
        if (def.name === "reset")
            throw new Error(`${where}: 'reset' is reserved for /bot config reset`)
        if (map.has(def.name))
            throw new Error(`${where}: duplicate name`)
        if (!TYPES[def.type])
            throw new Error(`${where}: unknown type '${def.type}' (use ${Object.keys(TYPES).join(", ")})`)
        if (!TYPES[def.type].valid(def.default))
            throw new Error(`${where}: default ${JSON.stringify(def.default)} is not a valid ${def.type}`)
        map.set(def.name, Object.freeze({ description: "", ...def }))
    }
    return map
}

// ---- storage ----

let cache = null
let cache_mtime = null

function mtime() {
    return Files.exists(FILE) ? Files.getLastModifiedTime(FILE).toMillis() : null
}

/** @returns {Record<string, any>} stored user values, including ones for no-longer-defined variables */
function read_values() {
    const now = mtime()
    if (cache && now === cache_mtime) return cache

    let values = {}
    if (now !== null) {
        try {
            const data = JSON.parse(String(Files.readString(FILE)))
            if (data && typeof data.values === "object" && data.values !== null)
                values = data.values
        } catch (e) {
            // Keep the unreadable file around instead of silently losing it.
            const backup = DATA_DIR.resolve(`config.broken-${Date.now()}.json`)
            Files.move(FILE, backup, StandardCopyOption.REPLACE_EXISTING)
            Chat.log(`[config] Could not read ${FILE} (${e.message}); moved it to ${backup.getFileName()} and using defaults.`)
        }
    }

    cache = values
    cache_mtime = mtime()
    return cache
}

function write_values(values) {
    Files.createDirectories(DATA_DIR)
    const tmp = DATA_DIR.resolve("config.json.tmp")
    Files.writeString(tmp, JSON.stringify({ version: FILE_VERSION, values }, null, 2))
    Files.move(tmp, FILE, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
    cache = values
    cache_mtime = mtime()
}

// ---- api ----

function definition(name) {
    const def = definitions.get(name)
    if (!def) throw new Error(`Unknown config variable '${name}'. Known: ${names().join(", ") || "(none)"}`)
    return def
}

function names() {
    return [...definitions.keys()]
}

module.exports = {
    TYPES: Object.keys(TYPES),
    FILE: String(FILE),

    names,
    definition,

    has(name) {
        return definitions.has(name)
    },

    /** Current value, or the default if unset (or if the stored value no longer fits the type). */
    get(name) {
        const def = definition(name)
        const values = read_values()
        if (Object.prototype.hasOwnProperty.call(values, name) && TYPES[def.type].valid(values[name]))
            return values[name]
        return def.default
    },

    /** Whether the user has explicitly set this variable. */
    is_set(name) {
        definition(name)
        return Object.prototype.hasOwnProperty.call(read_values(), name)
    },

    set(name, value) {
        const def = definition(name)
        if (!TYPES[def.type].valid(value))
            throw new Error(`${JSON.stringify(value)} is not a valid ${def.type} for '${name}'`)
        write_values({ ...read_values(), [name]: value })
    },

    /** Parse text (e.g. from chat) according to the variable's type, then set it. Returns the parsed value. */
    set_from_text(name, text) {
        const def = definition(name)
        const value = TYPES[def.type].parse(String(text))
        this.set(name, value)
        return value
    },

    /** Reset one variable, or every defined variable when no name is given. */
    reset(name = null) {
        const values = { ...read_values() }
        for (const n of name === null ? names() : [definition(name).name]) delete values[n]
        write_values(values)
    },

    format(value) {
        return typeof value === "string" ? JSON.stringify(value) : String(value)
    },
}
