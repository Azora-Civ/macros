/*
 * Where ancient debris was found on CivMC: breaking netherrack sometimes makes some spawn close by, and
 * the server says "You sense debris nearby" (not where). A find is the block of the tunnel the bot stood
 * on then; more from the same block add up. Saved in <game dir>/config/jsMacros/azora_data/debris.json
 * on every change, so a crash loses nothing.
 *
 *   new debris.Record(() => pos, () => {})   while ticked: saves a find at pos for each message, then calls that
 *   debris.toggle()                          shows the finds in the world, or hides them; whether it shows them now
 *
 * Shown, each find is a box of one block, coloured by how many were found there. Standing in one (when no
 * job runs) makes it visited. The panel shows how much of all the debris found that is.
 */
const Files = Java.type("java.nio.file.Files")
const Paths = Java.type("java.nio.file.Paths")
const FILE = Paths.get("config", "jsMacros", "azora_data", "debris.json").toAbsolutePath()

const MESSAGE = /^You sense debris nearby/

/** The colour of a box by how many were found there; the last one also for more. */
const COLORS = [0xFFFF00, 0xFF8800, 0xFF0000]
const VISITED_COLOR = 0x808080
const FILL_ALPHA = 90
const VISITED_ALPHA = 20
const BAR_WIDTH = 40

// ---- The finds ----

/** @type {{ x: number, y: number, z: number, dimension: string, count: number, visited: boolean }[] | null} null: not read yet */
let finds = null

function all() {
    if (finds) return finds
    if (!Files.exists(FILE)) return finds = []
    try {
        finds = JSON.parse(String(Files.readString(FILE))).finds
        if (!Array.isArray(finds)) throw new Error("no list of finds in it")
    } catch (e) {
        // kept, rather than overwritten by the next find
        const backup = FILE.resolveSibling(`debris.broken-${Date.now()}.json`)
        Files.move(FILE, backup)
        logger.info(`§e[bot] Couldn't read debris.json (${e.message}); moved it to ${backup.getFileName()}`)
        finds = []
    }
    return finds
}

function save() {
    Files.createDirectories(FILE.getParent())
    config.write_atomic(FILE, JSON.stringify({ finds: all() }, null, 1))
}

const dimension = () => String(World.getDimension())
/** The finds in the dimension the player is in. */
const here = () => all().filter(find => find.dimension === dimension())
const is_at = (find, pos) => find.x === pos.x && find.y === pos.y && find.z === pos.z

/** One more found at block `pos`. A box visited before has something new then. */
function add(pos) {
    const find = here().find(f => is_at(f, pos))
    if (find) {
        find.count++
        find.visited = false
    } else all().push({ x: pos.x, y: pos.y, z: pos.z, dimension: dimension(), count: 1, visited: false })
    save()
}

// ---- Recording ----

/** Listens during a run, from the first tick of a Record on. */
let listener = null
/** Messages not handled yet. */
let heard = 0

function stop_listening() {
    if (listener) JsMacros.off(listener)
    listener = null
    heard = 0
}

/** Saves a find at `pos` for each message that came since the last tick, and calls `on_find`. Always succeeds. */
class Record extends ActionNode {
    constructor(pos, on_find = () => {}) {
        super()
        this.pos = pos
        this.on_find = on_find
    }

    run() {
        listener ??= JsMacros.on("RecvMessage", JavaWrapper.methodToJava(event => {
            // (paused, it's you mining)
            if (!runner.is_paused() && MESSAGE.test(String(event.text?.getStringStripFormatting() ?? ""))) heard++
        }))
        for (; heard > 0; heard--) {
            add(resolve(this.pos))
            this.on_find()
        }
    }
}

runner.cleanups.push(stop_listening)

// ---- Showing ----

/** The Tick listener while they're shown, or null. */
let showing = null
let draw = null
/** What's drawn, to only draw again when it changes. */
let drawn = null

function clear_boxes() {
    draw?.unregister()
    draw = null
    drawn = null
}

function draw_boxes(list) {
    const key = JSON.stringify(list)
    if (key === drawn) return
    clear_boxes()
    drawn = key
    draw = Hud.createDraw3D()
    for (const { x, y, z, count, visited } of list) {
        const color = visited ? VISITED_COLOR : COLORS[Math.min(count, COLORS.length) - 1]
        draw.addBox(x, y, z, x + 1, y + 1, z + 1, color, visited ? 80 : 255, color, visited ? VISITED_ALPHA : FILL_ALPHA, true, false)
    }
    draw.register()
}

const sum = (list) => list.reduce((total, find) => total + find.count, 0)

function show_panel(list, inside) {
    const total = sum(list)
    const left = list.filter(find => !find.visited)
    ui.line("§6Debris found")
    if (total === 0) ui.line("§7None in this dimension yet")
    else {
        const done = total - sum(left)
        const filled = Math.round(done / total * BAR_WIDTH)
        ui.line(`§a${"|".repeat(filled)}§7${"|".repeat(BAR_WIDTH - filled)} ${Math.floor(done / total * 100)}%`)
        ui.line(`§f${done}/${total} §7debris, §f${left.length} §7${left.length === 1 ? "box" : "boxes"} left`)
    }
    if (inside) ui.line(`§e${inside.count} found from here`)
    if (left.length > 0) {
        const ways = left.map(({ x, y, z }) => vec(x + 0.5, y, z + 0.5).sub(vec.player()))
        const way = ways.reduce((nearest, other) => other.length() < nearest.length() ? other : nearest)
        ui.line(`§7Nearest: §f${Math.round(way.length())} blocks ${direction.compass(direction.from_vec(way))}`)
    }
    ui.refresh()
}

function on_tick() {
    if (!Player.getPlayer() || !World.isWorldLoaded()) return
    const list = here()
    if (!runner.running) { // a job has the panel, and digging isn't visiting
        const pos = vec.player().floor().with({ y: vec.feet_y() })
        const inside = list.find(find => is_at(find, pos))
        if (inside && !inside.visited) {
            inside.visited = true
            save()
        }
        show_panel(list, inside)
    }
    draw_boxes(list)
}

function hide() {
    if (showing) JsMacros.off(showing)
    showing = null
    clear_boxes()
    if (!runner.running) ui.refresh() // no lines: removes the panel
}

function toggle() {
    if (showing) hide()
    else {
        showing = JsMacros.on("Tick", JavaWrapper.methodToJava(() => {
            try {
                on_tick()
            } catch (e) { // not again every tick
                hide()
                log_crash("dig debris show", e)
            }
        }))
    }
    return showing !== null
}

module.exports = {
    add,
    here,
    Record,
    toggle,
}
