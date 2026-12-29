/*
 * On-screen info while the bot runs. Both parts are drawn by an action after every tick and only
 * exist while there's something to show, so nothing stays behind when the run ends.
 *
 * HUD panel (bottom right: the server has its own HUD in the middle of the right side): nodes add
 * lines every tick, like input.Hold adds keys. Lines appear in tree order, outer nodes first.
 *
 *   new ui.Line("Oak farm", child)                    a fixed line while the child runs
 *   new ui.Line(() => `logs: ${count()}`, child)      worked out every tick
 *   ui.line("text")                                   from your own node, for this tick
 *
 * Long lines (an error message) are wrapped at LINE_CHARS, so they don't stretch the panel.
 *
 * Debug drawing in the world, visible through walls (only with the "version" setting on debug):
 *   - the target move is walking to, with a line from the player to it
 *   - the point a look.At looks at (a small magenta box)
 *   - the box of every move.Within check: green when inside, red when not; shown for a second
 *     after its last check, so a once-checked box is still visible
 *   - positions and boxes marked with ui.mark_pos / a DebugNode (yellow)
 *
 * A plan to confirm (ui.Confirm): boxes and arrows drawn while the bot pauses for your OK, debug
 * setting or not.
 */

const PANEL_MARGIN = 6 // from the screen edge
const PANEL_PADDING = 4
const LINE_HEIGHT = 11
const MARK_MS = 1000 // how long a Within box stays visible after its last check
/** The most characters on one panel line (formatting codes not counted); longer ones wrap. */
const LINE_CHARS = 48

// ---- HUD panel ----

/** Lines wanted during this tick; emptied by the action. */
let lines = []
/** The lines currently drawn, joined; to only rebuild when they change. */
let drawn_lines = null
/** The last lines and colors meant for the panel, to draw them again while paused (see the hook). */
let shown = { lines, colors: [] }
let panel = null
let panel_elements = []

/** The colour of each line in `lines` (0xRRGGBB), for text without a § colour code. */
let colors = []

/**
 * Show `text` on the HUD panel after this tick (wrapped when long, see wrap), in `color`
 * (0xRRGGBB; a § code in the text still wins). For colours the § codes don't have.
 */
function line(text, color = 0xFFFFFF) {
    for (const piece of wrap(String(text))) {
        lines.push(piece)
        colors.push(color)
    }
}

/**
 * `text` split into lines of at most `max` characters, between words where it can (a longer word
 * is cut). Formatting codes (§c, ...) don't count, and each line after the first starts with the
 * ones in effect where it broke, so a red message stays red.
 */
function wrap(text, max = LINE_CHARS) {
    const result = []
    let current = ""  // the line being built, with its codes
    let length = 0    // its visible characters
    let codes = ""    // the codes in effect at the end of `current`
    const words = text.split(/( +)/) // the spaces kept, as their own parts
    for (let i = 0; i < words.length; i++) {
        const word = words[i]
        const visible = word.replace(/§./g, "").length
        if (word.trim() === "") { // spaces: dropped at a break
            if (length > 0 && length + visible < max) {
                current += word
                length += visible
            }
            continue
        }
        if (length > 0 && length + visible > max) { // doesn't fit: on the next line
            result.push(current.trimEnd())
            current = codes
            length = 0
        }
        for (let j = 0; j < word.length; j++) {
            if (word[j] === "§" && j + 1 < word.length) {
                const code = word.slice(j, j + 2)
                // a colour resets the other formatting, §r resets everything
                codes = /§[0-9a-fr]/i.test(code) ? (code.toLowerCase() === "§r" ? "" : code) : codes + code
                current += code
                j++
                continue
            }
            if (length >= max) { // a word longer than a line: cut
                result.push(current)
                current = codes
                length = 0
            }
            current += word[j]
            length++
        }
    }
    result.push(current.trimEnd())
    return result
}

/** Shows a line on the HUD panel while its child runs: text, or a function returning it. */
class Line extends DecoratorNode {
    constructor(text, child) {
        super(() => line(typeof text === "function" ? text() : text), child)
    }
}

/** Lines shown under PAUSED while paused (why it paused); dropped when it runs again. */
let pause_lines = []

/** Show `text` (may have several lines) under PAUSED during the pause that's starting. */
function pause_note(text) {
    pause_lines = String(text).split("\n")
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

/** Width in pixels of the default font's characters that aren't 6 (5 + 1 spacing). */
const CHAR_WIDTHS = {
    "i": 2, "!": 2, ".": 2, ",": 2, ":": 2, ";": 2, "|": 2, "'": 2,
    "l": 3, "`": 3,
    "I": 4, "t": 4, " ": 4, "\"": 4, "(": 4, ")": 4, "[": 4, "]": 4, "{": 4, "}": 4, "*": 4,
    "f": 5, "k": 5, "<": 5, ">": 5,
    "@": 7, "~": 7,
}

/**
 * The width of `text` on screen, worked out from the default font. Not Text.getWidth: that makes
 * the game draw glyphs it hasn't cached yet, which throws off the render thread ("RenderSystem
 * called from wrong thread") the first time a line has a new character.
 */
function text_width(text) {
    let width = 0
    let bold = false
    for (let i = 0; i < text.length; i++) {
        if (text[i] === "§" && i + 1 < text.length) {
            const code = text[++i].toLowerCase()
            if (code === "l") bold = true
            else if (/[0-9a-fr]/.test(code)) bold = false
            continue
        }
        width += (CHAR_WIDTHS[text[i]] ?? 6) + (bold ? 1 : 0)
    }
    return width
}

/**
 * Add `text` to the panel. Created empty, with the text set through its field after: addText and
 * setText measure what they're given, which throws like Text.getWidth does (see text_width). The
 * field isn't measured, so its glyphs are first made when the game draws it, on the render thread.
 */
function add_text(text, color) {
    const element = panel.addText("", 0, 0, color, 1, true)
    element.text = Chat.createTextHelperFromString(text).getRaw()
    return element
}

function rebuild_panel() {
    for (const element of panel_elements) panel.removeElement(element)
    panel_elements = []

    // the background first, so it's drawn before (under) the text even if the zIndex doesn't
    // sort them; sized once the text is measured. x1, y1, x2, y2, color, alpha, rotation, zIndex
    const background = panel.addRect(0, 0, 0, 0, 0x000000, 140, 0, 0)
    const texts = lines.map((text, i) => add_text(text, colors[i]))
    const width = Math.max(...lines.map(text_width)) + 2 * PANEL_PADDING
    const height = lines.length * LINE_HEIGHT + 2 * PANEL_PADDING - 2

    const x = panel.getWidth() - PANEL_MARGIN - width
    const y = panel.getHeight() - PANEL_MARGIN - height
    texts.forEach((t, i) => t.setPos(x + PANEL_PADDING, y + PANEL_PADDING + i * LINE_HEIGHT))
    background.setPos(x, y, x + width, y + height)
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

    shown = { lines, colors }
    if (!panel) create_panel()
    if (!panel_ready) return
    const joined = lines.map((text, i) => colors[i] + " " + text).join("\n")
    if (joined !== drawn_lines) {
        rebuild_panel()
        drawn_lines = joined
    }
}

// ---- Debug drawing ----

let world_draw = null
let target_line = null
let target_box = null
let look_box = null
/** "min max" -> { min, max, color, until, element } */
const marks = new Map()

/** Show a Within box for a while: green when the player is inside, red when not. */
function mark_box(box, inside) {
    mark_area(box, inside ? 0x00FF00 : 0xFF0000)
}

/** Show a vec.box (its whole blocks) for a while: for debugging boxes. */
function mark_area(box, color = 0xFFFF00) {
    mark(box.min, box.max.add(vec(1, 1, 1)), color)
}

/** Show a small box at `pos` (smaller than a block) for a while: for debugging positions. */
function mark_pos(pos, color = 0xFFFF00) {
    const p = vec.from(pos)
    mark(p.sub(vec(0.15, 0.15, 0.15)), p.add(vec(0.15, 0.15, 0.15)), color)
}

/** Show the box from `min` to `max` (exact corners) in `color` for MARK_MS after the last call (debug only). */
function mark(min, max, color) {
    if (!config.debug()) return
    const key = `${min} ${max}`
    const existing = marks.get(key)
    const until = Time.time() + MARK_MS
    if (existing && existing.color === color) {
        existing.until = until
    } else {
        if (existing?.element) world_draw?.removeBox(existing.element)
        marks.set(key, { min, max, color, until, element: null })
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
    look_box = null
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

    if (!config.debug()) return clear_world()
    const player = Player.getPlayer()
    const target = player ? move.target() : null
    const look_target = player ? look.target() : null
    if (!player || (!target && !look_target && marks.size === 0)) return clear_world()

    if (!world_draw) {
        world_draw = Hud.createDraw3D()
        world_draw.register()
    }

    // Within boxes
    for (const mark of marks.values()) {
        if (!mark.element) mark.element = add_box(mark.min, mark.max, mark.color, 30)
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

    // the look.At target: a small box around the point looked at
    if (look_target) {
        const min = look_target.sub(vec(0.1, 0.1, 0.1))
        const max = look_target.add(vec(0.1, 0.1, 0.1))
        if (!look_box) look_box = add_box(min, max, 0xFF00FF, 80)
        look_box.setPos(min.x, min.y, min.z, max.x, max.y, max.z)
    } else if (look_box) {
        world_draw.removeBox(look_box)
        look_box = null
    }
}

// ---- Confirming a plan ----

/** The drawing of the plan a Confirm shows, or null. */
let plan_draw = null
/** Checked while a Confirm pauses: draws its plan again when it changed; or null. */
let plan_update = null

function clear_plan() {
    plan_draw?.unregister()
    plan_draw = null
    plan_update = null
}

/** Draws `plan` ({ boxes, arrows }, see Confirm) instead of the one before. */
function draw_plan({ boxes = [], arrows = [] }) {
    plan_draw?.unregister()
    plan_draw = Hud.createDraw3D()
    for (const { box, color } of boxes) {
        const max = box.max.add(vec.ONES)
        plan_draw.addBox(box.min.x, box.min.y, box.min.z, max.x, max.y, max.z, color, 255, color, 40, true, false)
    }
    for (const { from, to, color } of arrows) {
        const ahead = to.sub(from).normalize()
        const side = vec(-ahead.z, 0, ahead.x).scale(0.4)
        const head = to.sub(ahead.scale(0.6))
        for (const [a, b] of [[from, to], [head.add(side), to], [head.sub(side), to]]) {
            plan_draw.addLine(a.x, a.y, a.z, b.x, b.y, b.z, color, 255, false)
        }
    }
    plan_draw.register()
}

// the tree isn't ticked while paused
runner.hooks.push(() => {
    if (runner.is_paused()) plan_update?.()
})

/**
 * Shows a plan in the world (through walls, whatever the debug setting) and pauses with `note`
 * under PAUSED: resume (press the key) to go on, hold the key to cancel. The plan goes away when
 * it ends. `plan` (or a function returning it, called when it starts):
 *
 *   new ui.Confirm(() => ({
 *       boxes: [{ box: vec.box(a, b), color: 0x00FF00 }],   whole blocks, as vec.box
 *       arrows: [{ from: p, to: q, color: 0x3F76E4 }],        exact points
 *   }), "Build here?")
 *
 * `follow`, for a plan that depends on where you walk while it's paused: a function called all that time, giving a
 * value the plan depends on. When that changes, the plan is worked out and drawn again.
 */
class Confirm extends ActionNode {
    /** @param {{ follow?: (() => any) | null }} [options] */
    constructor(plan, note, { follow = null } = {}) {
        super()
        this.plan = plan
        this.note = note
        this.follow = follow
    }

    *run() {
        clear_plan()
        try {
            let drawn = this.follow?.()
            draw_plan(resolve(this.plan))
            if (this.follow) plan_update = () => {
                const now = this.follow()
                if (now === drawn) return
                drawn = now
                draw_plan(resolve(this.plan))
            }
            pause_note(resolve(this.note))
            runner.pause(true)
            yield // the next tick comes after you resume
        } finally {
            clear_plan()
        }
    }
}

// ---- The action ----

function apply() {
    // while paused nothing is ticked, so this is the only line; the move target stays drawn
    if (runner.running && runner.is_paused()) {
        line("§6PAUSED")
        for (const text of pause_lines) line(text)
    } else {
        pause_lines = []
    }
    draw_panel()
    lines = []
    colors = []
    draw_world()
}

runner.actions.push(apply)
// resizing the window empties the panel, and the actions don't run while paused: draw it again
runner.hooks.push(() => {
    if (!runner.is_paused() || !panel || !panel_ready || drawn_lines !== null) return
    const next = { lines, colors } // already added for the next tick
    ;({ lines, colors } = shown)
    draw_panel()
    ;({ lines, colors } = next)
})
runner.cleanups.push(() => clear()) // a run ended: remove what's drawn

/** Draws the panel with the lines so far, for when no job runs (the actions don't then): see lib/debris.js. */
function refresh() {
    draw_panel()
    lines = []
    colors = []
}

/** Remove everything drawn right away: the panel, the move target, the Within boxes. */
function clear() {
    lines = []
    colors = []
    pause_lines = []
    draw_panel() // no lines: removes the panel
    marks.clear()
    clear_world()
    clear_plan()
}

module.exports = {
    Line,
    line,
    wrap,
    pause_note,
    Confirm,
    mark_box,
    mark_pos,
    mark_area,
    refresh,
    clear,
}
