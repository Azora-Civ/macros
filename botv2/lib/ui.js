/*
 * On-screen info while the bot runs. Both parts are drawn by an action after every tick and only
 * exist while there's something to show, so nothing stays behind when the run ends.
 *
 * HUD panel (right side, vertically centered): nodes add lines every tick, like input.Hold adds
 * keys. Lines appear in tree order, outer nodes first.
 *
 *   new ui.Line("Oak farm", child)                    a fixed line while the child runs
 *   new ui.Line(() => `logs: ${count()}`, child)      worked out every tick
 *   ui.line("text")                                   from your own node, for this tick
 *
 * Debug drawing in the world, visible through walls (turn off with ui.debug = false):
 *   - the target move is walking to, with a line from the player to it
 *   - the box of every move.Within check: green when inside, red when not; shown for a second
 *     after its last check, so a once-checked box is still visible
 */

const PANEL_MARGIN = 6 // from the screen edge
const PANEL_PADDING = 4
const LINE_HEIGHT = 11
const MARK_MS = 1000 // how long a Within box stays visible after its last check

const ui = {
    /** Whether to draw the debug boxes and lines in the world. */
    debug: true,
}

// ---- HUD panel ----

/** Lines wanted during this tick; emptied by the action. */
let lines = []
/** The lines currently drawn, joined; to only rebuild when they change. */
let drawn_lines = null
let panel = null
let panel_elements = []

/** Show `text` on the HUD panel after this tick. */
function line(text) {
    lines.push(String(text))
}

/** Shows a line on the HUD panel while its child runs: text, or a function returning it. */
class Line extends DecoratorNode {
    constructor(text, child) {
        super(() => line(typeof text === "function" ? text() : text), child)
    }
}

/** Whether the panel's onInit ran, so its size is known. */
let panel_ready = false

function create_panel() {
    panel = Hud.createDraw2D()
    panel_ready = false
    // runs on register and on every resize: drop the old elements (if still there), rebuild next pass
    panel.setOnInit(JavaWrapper.methodToJava(draw => {
        for (const element of panel_elements) draw.removeElement(element)
        panel_elements = []
        drawn_lines = null
        panel_ready = true
    }))
    panel.register()
}

function rebuild_panel() {
    for (const element of panel_elements) panel.removeElement(element)
    panel_elements = []

    const texts = lines.map(text => panel.addText(text, 0, 0, 0xFFFFFF, 1, true))
    const width = Math.max(...texts.map(t => t.getWidth())) + 2 * PANEL_PADDING
    const height = lines.length * LINE_HEIGHT + 2 * PANEL_PADDING - 2

    const x = panel.getWidth() - PANEL_MARGIN - width
    const y = Math.floor((panel.getHeight() - height) / 2)
    texts.forEach((t, i) => t.setPos(x + PANEL_PADDING, y + PANEL_PADDING + i * LINE_HEIGHT))

    // x1, y1, x2, y2, color, alpha, rotation, zIndex: behind the text
    const background = panel.addRect(x, y, x + width, y + height, 0x000000, 140, 0, 0)
    panel_elements = [background, ...texts]
}

function draw_panel() {
    if (lines.length === 0) {
        if (panel) {
            panel.unregister()
            panel = null
            panel_elements = []
            drawn_lines = null
        }
        return
    }

    if (!panel) create_panel()
    if (!panel_ready) return
    const joined = lines.join("\n")
    if (joined !== drawn_lines) {
        rebuild_panel()
        drawn_lines = joined
    }
}

// ---- Debug drawing ----

let world_draw = null
let target_line = null
let target_box = null
/** box.toString() -> { box, inside, until, element } */
const marks = new Map()

/** Show a Within box for a while: green when the player is inside, red when not. */
function mark_box(box, inside) {
    const key = box.toString()
    const mark = marks.get(key)
    const until = Time.time() + MARK_MS
    if (mark && mark.inside === inside) {
        mark.until = until
    } else {
        if (mark?.element) world_draw?.removeBox(mark.element)
        marks.set(key, { box, inside, until, element: null })
    }
}

function add_box(min, max, color, fill_alpha) {
    // x1, y1, z1, x2, y2, z2, color, alpha, fill color, fill alpha, fill, cull (false: through walls)
    return world_draw.addBox(min.x, min.y, min.z, max.x, max.y, max.z, color, 255, color, fill_alpha, true, false)
}

function clear_world() {
    if (!world_draw) return
    world_draw.unregister()
    world_draw = null
    target_line = null
    target_box = null
    for (const mark of marks.values()) mark.element = null
}

function draw_world() {
    const now = Time.time()
    for (const [key, mark] of marks) {
        if (mark.until < now) {
            if (mark.element) world_draw?.removeBox(mark.element)
            marks.delete(key)
        }
    }

    const player = Player.getPlayer()
    const target = player ? move.target() : null
    if (!ui.debug || !player || (!target && marks.size === 0)) return clear_world()

    if (!world_draw) {
        world_draw = Hud.createDraw3D()
        world_draw.register()
    }

    // Within boxes
    for (const mark of marks.values()) {
        if (mark.element) continue
        const color = mark.inside ? 0x00FF00 : 0xFF0000
        mark.element = add_box(mark.box.min, mark.box.max.add(vec(1, 1, 1)), color, 30)
    }

    // the move target: a small box at its floor, and a line from the player to it
    if (target) {
        const pos = vec.player()
        const min = target.sub(vec(0.2, 0, 0.2))
        const max = target.add(vec(0.2, 0.1, 0.2))
        if (!target_box) {
            target_box = add_box(min, max, 0x00FFFF, 80)
            target_line = world_draw.addLine(0, 0, 0, 0, 0, 0, 0x00FFFF, 255, false)
        }
        target_box.setPos(min.x, min.y, min.z, max.x, max.y, max.z)
        target_line.setPos(pos.x, pos.y + 0.1, pos.z, target.x, target.y + 0.1, target.z)
    } else if (target_box) {
        world_draw.removeBox(target_box)
        world_draw.removeLine(target_line)
        target_box = null
        target_line = null
    }
}

// ---- The action ----

function apply() {
    // while paused nothing is ticked, so this is the only line; the move target stays drawn
    if (runner.running && runner.is_paused()) line("§6PAUSED")
    draw_panel()
    lines = []
    draw_world()
}

runner.actions.push(apply)

module.exports = Object.assign(ui, {
    Line,
    line,
    mark_box,
})
