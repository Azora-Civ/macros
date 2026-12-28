/*
 * Persistent config variables. Definitions live in core/config.js. Set in-game with /bot config.
 *
 * Only values the user explicitly set are stored, in <game dir>/config/jsMacros/.azora/config.json.
 * That location is outside both the dev folder and the folders of installed versions (.azora/bot), so
 * values survive sessions and new versions. run.js reads the "version" setting from it too.
 *
 * Needs no globals, so scripts outside the bot can use it too: require("./lib/config.js").get("name")
 */
const Paths = Java.type("java.nio.file.Paths")
const Files = Java.type("java.nio.file.Files")
const StandardCopyOption = Java.type("java.nio.file.StandardCopyOption")

const DATA_DIR = Paths.get("config", "jsMacros", ".azora").toAbsolutePath()
/** Where the data was before. Copied, not moved: versions from before the change still use it. */
const OLD_DATA_DIR = Paths.get("config", "jsMacros", "azora_data").toAbsolutePath()
const FILE = data_file("config.json")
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

/**
 * Variables by full name ("tree.do_mine").
 * @type {Map<string, {name: string, description: string, type: string, default: any, choices?: any[], choice_help?: Record<string, string>, old_name?: string}>}
 */
const definitions = new Map()
/**
 * Categories by full name ("" is the root): the full names of the variables and categories
 * directly in each.
 * @type {Map<string, {name: string, description: string, variables: string[], categories: string[]}>}
 */
const categories = new Map()
load_definitions(require("../core/config.js"), "", "")

/** Whether `value` is allowed for `def`: of its type, and one of its choices if it has them. */
function fits(def, value) {
    return TYPES[def.type].valid(value) && (!def.choices || def.choices.includes(value))
}

/** The full name of `name` in the category `category` ("" is the root). */
function join(category, name) {
    return category ? `${category}.${name}` : name
}

function load_definitions(entries, path, description) {
    const category = { name: path, description, variables: [], categories: [] }
    categories.set(path, category)
    const seen = new Set()
    for (const def of entries) {
        const where = `config.js entry '${join(path, def?.name)}'`
        if (typeof def?.name !== "string" || !/^[a-z0-9_]+$/.test(def.name))
            throw new Error(`${where}: name must be lowercase letters, digits or underscores`)
        if (def.name === "reset")
            throw new Error(`${where}: 'reset' is reserved for /bot config reset`)
        if (seen.has(def.name))
            throw new Error(`${where}: duplicate name`)
        seen.add(def.name)
        const name = join(path, def.name)

        if (def.entries !== undefined) {
            if (!Array.isArray(def.entries))
                throw new Error(`${where}: entries must be a list`)
            category.categories.push(name)
            load_definitions(def.entries, name, def.description ?? "")
            continue
        }
        if (!TYPES[def.type])
            throw new Error(`${where}: unknown type '${def.type}' (use ${Object.keys(TYPES).join(", ")})`)
        if (def.choices !== undefined && (!Array.isArray(def.choices) || !def.choices.every(TYPES[def.type].valid)))
            throw new Error(`${where}: choices must be a list of ${def.type} values`)
        if (def.choice_help !== undefined && (def.choices === undefined
            || Object.keys(def.choice_help).some(c => !def.choices.includes(c))))
            throw new Error(`${where}: choice_help may only describe its choices`)
        if (!fits(def, def.default))
            throw new Error(`${where}: default ${JSON.stringify(def.default)} is not a valid ${def.type}`)
        category.variables.push(name)
        definitions.set(name, Object.freeze({ description: "", ...def, name }))
    }
}

// ---- storage ----

/** The path of a data file. The first time, it's copied from where it was before. */
function data_file(name) {
    const file = DATA_DIR.resolve(name)
    const old = OLD_DATA_DIR.resolve(name)
    if (!Files.exists(file) && Files.exists(old)) {
        try {
            create_data_dir()
            Files.copy(old, file)
        } catch (e) {
            // (another script may have copied it just now)
            if (!Files.exists(file)) Chat.log(`[config] Could not copy ${old}: ${e.message}`)
        }
    }
    return file
}

function create_data_dir() {
    Files.createDirectories(DATA_DIR)
    try { Files.setAttribute(DATA_DIR, "dos:hidden", true) } catch {} // Windows doesn't hide names with a dot
}

/**
 * How long values read from the file are reused. get() is called every pass of the runner (the
 * debug drawing), so it isn't read each time; values set from another script context still show
 * within this long, and set() here forgets them at once.
 */
const CACHE_MS = 1000
/** The values last read, and when (Date.now()); null: read again. */
let cache = null

/** @returns {Record<string, any>} stored user values, including ones for no-longer-defined variables */
function read_values() {
    const now = Date.now()
    if (cache && now - cache.at < CACHE_MS) return cache.values
    cache = { values: read_file(), at: now }
    return cache.values
}

function read_file() {
    if (!Files.exists(FILE)) return {}
    try {
        const data = JSON.parse(String(Files.readString(FILE)))
        return data && typeof data.values === "object" && data.values !== null ? data.values : {}
    } catch (e) {
        // Keep the unreadable file around instead of silently losing it.
        const backup = DATA_DIR.resolve(`config.broken-${Date.now()}.json`)
        Files.move(FILE, backup, StandardCopyOption.REPLACE_EXISTING)
        Chat.log(`[config] Could not read ${FILE} (${e.message}); moved it to ${backup.getFileName()} and using defaults.`)
        return {}
    }
}

function write_values(values) {
    cache = null
    create_data_dir()
    write_atomic(FILE, JSON.stringify({ version: FILE_VERSION, values }, null, 2))
}

/** Writes text to path via a temp file + atomic move, so readers never see a half-written file. */
function write_atomic(path, text) {
    const tmp = path.resolveSibling(`.${path.getFileName()}.tmp`)
    Files.writeString(tmp, text)
    Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
}

// ---- api ----

function definition(name) {
    const def = definitions.get(name)
    if (!def) throw new Error(`Unknown config variable '${name}'. Known: ${names().join(", ") || "(none)"}`)
    return def
}

/** Full names of all variables, in every category. */
function names() {
    return [...definitions.keys()]
}

function set(name, value) {
    const def = definition(name)
    if (!TYPES[def.type].valid(value))
        throw new Error(`${JSON.stringify(value)} is not a valid ${def.type} for '${name}'`)
    if (!fits(def, value))
        throw new Error(`${JSON.stringify(value)} isn't allowed for '${name}' (use ${def.choices.join(", ")})`)
    const values = { ...read_values(), [name]: value }
    if (def.old_name) delete values[def.old_name]
    write_values(values)
}

const has = (values, key) => key !== undefined && Object.prototype.hasOwnProperty.call(values, key)

module.exports = {
    names,
    definition,
    set,
    join,
    write_atomic,
    data_file,
    create_data_dir,

    /** Whether `name` is a variable's full name. */
    has_variable: name => definitions.has(name),

    /** The category with this full name ("" is the root), or undefined. */
    category: name => categories.get(name),

    /** Current value, or the default if unset (or if the stored value no longer fits the type or choices). */
    get(name) {
        const def = definition(name)
        const values = read_values()
        if (has(values, name)) return fits(def, values[name]) ? values[name] : def.default
        if (has(values, def.old_name) && fits(def, values[def.old_name])) return values[def.old_name]
        return def.default
    },

    /** Developer mode: the "version" setting is "debug". */
    debug() {
        return module.exports.get("version") === "debug"
    },

    /** Parse text (e.g. from chat) according to the variable's type, then set it. */
    set_from_text(name, text) {
        set(name, TYPES[definition(name).type].parse(String(text)))
    },

    /**
     * Reset every variable in a category (and the categories in it; default: all) to its default.
     * Stored values of removed variables are kept.
     */
    reset(category = "") {
        const values = { ...read_values() }
        for (const n of names()) {
            if (category && !n.startsWith(`${category}.`)) continue
            delete values[n]
            const old = definitions.get(n).old_name
            if (old) delete values[old]
        }
        write_values(values)
    },

    format(value) {
        return typeof value === "string" ? JSON.stringify(value) : String(value)
    },
}
