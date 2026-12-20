/*
 * Progress of the running job, shown on the HUD panel with a bar, an ETA, and the tasks:
 *
 *   ||||||||||||........ 61%  ETA 4m 12s
 *   Layer 3/4 > Tree 8/16
 *
 * The HUD shows the unit being worked on, counted from 1 (Tree 8/16: 7 done, on the 8th).
 * Progress is set, not counted: write how many are done whenever you know it.
 *
 *   progress.set(7, 16, "Tree")                     7 of 16 trees done
 *   new progress.Set(() => state.done, 16, "Tree")  the same as a node; values may be functions
 *
 * Nesting comes from the tree: a task set by a deeper node (node_depth()) is inside the tasks
 * set by shallower ones. So a Set next to a subtree is the outer task, and Sets inside that
 * subtree are its parts. When a task's value changes, the tasks inside it are dropped: they were
 * about the unit that just finished (they show up again when set).
 *
 * Overall fraction: inner tasks fold into the unit of the task around them, e.g. 2 of 4 layers
 * done with 8 of 16 trees done is (2 + 0.5) / 4 = 62%.
 *
 * ETA: each task learns how long one of its units takes (the last WINDOW changes, outliers
 * trimmed), bot time so pauses don't count. What a task learned survives it being dropped and
 * set again, so the second layer's trees use what the first layer's trees took. Until a task
 * has finished a unit itself, a unit of it is estimated from the task inside it (its unit time
 * times its total). Only a step of +1 is counted as a duration: a jump ahead (units already
 * done, skipped) or going back (a tree turned out not to be done) isn't.
 * Everything is cleared when the run ends.
 */
const WINDOW = 20 // durations remembered per task
const TRIMMED = 16 // with a full window, the middle ones used (the fastest and slowest are outliers)
const BAR_WIDTH = 20

/** depth -> { done, total, task, changed_at } */
const tasks = new Map()
/** "depth task" -> durations (ms per unit), kept when the task is dropped */
const history = new Map()

const key = (depth, task) => `${depth} ${task}`

/** The tasks from outer to inner. */
function ordered() {
    return [...tasks.entries()].sort(([a], [b]) => a - b)
}

/** Drop the tasks inside `depth`. */
function drop_inside(depth) {
    for (const d of [...tasks.keys()]) if (d > depth) tasks.delete(d)
}

/**
 * `done` of `total` of `task` are done. Its nesting is the depth of the node calling this
 * (outside a tick: the outermost).
 */
function set(done, total, task = null) {
    const depth = Math.max(node_depth(), 0)
    const now = runner.time()
    const current = tasks.get(depth)

    if (!current || current.task !== task || current.total !== total) {
        drop_inside(depth) // a different task here: what was inside belonged to the old one
        tasks.set(depth, { done, total, task, changed_at: now })
        return
    }
    if (current.done === done) return

    // learn how long a unit takes, from one step (+1) only: a jump (units skipped, already
    // done) took no time to speak of, and going back isn't a duration
    if (done === current.done + 1) {
        const durations = history.get(key(depth, task)) ?? []
        durations.push(now - current.changed_at)
        while (durations.length > WINDOW) durations.shift()
        history.set(key(depth, task), durations)
    }

    current.done = done
    current.changed_at = now
    drop_inside(depth)
}

/** Remove every task and what they learned. */
function clear() {
    tasks.clear()
    history.clear()
}

/** How far along overall, 0..1. */
function fraction() {
    let result = 0
    for (const [, { done, total }] of ordered().reverse()) {
        result = total > 0 ? (Math.min(done, total) + result) / total : 0
    }
    return Math.min(Math.max(result, 0), 1)
}

/** The average of `durations`, without the outliers when the window is full; null when empty. */
function average(durations) {
    if (!durations || durations.length === 0) return null
    let used = durations
    if (durations.length >= WINDOW) {
        used = [...durations].sort((a, b) => a - b)
        const cut = Math.floor((used.length - TRIMMED) / 2)
        used = used.slice(cut, used.length - cut)
    }
    return used.reduce((sum, d) => sum + d, 0) / used.length
}

/**
 * Milliseconds left, or null when there's nothing to go on yet. Inner tasks that haven't
 * learned anything (e.g. steps that change name, like "Approaching" then "Chopping", so never
 * finish a unit) don't hold it up: it goes by the deepest task with an estimate, and the tasks
 * outside it.
 */
function eta_ms() {
    let list = ordered()
    if (list.length === 0) return null

    // ms per unit of each task: learned, or else from the task inside it
    let unit_ms = new Array(list.length).fill(null)
    for (let i = list.length - 1; i >= 0; i--) {
        const [depth, { task }] = list[i]
        unit_ms[i] = average(history.get(key(depth, task)))
        if (unit_ms[i] === null && i + 1 < list.length && unit_ms[i + 1] !== null)
            unit_ms[i] = unit_ms[i + 1] * list[i + 1][1].total
    }
    // up to the first task without an estimate; the ones inside it are left out
    const known = unit_ms.findIndex(ms => ms === null)
    if (known === 0) return null
    if (known > 0) {
        list = list.slice(0, known)
        unit_ms = unit_ms.slice(0, known)
    }

    const now = runner.time()
    let remaining = 0
    list.forEach(([, { done, total, changed_at }], i) => {
        const innermost = i === list.length - 1
        if (innermost) {
            // the units left, minus the time already spent on the current one
            const left = Math.max(total - done, 0) * unit_ms[i]
            remaining += Math.max(left - Math.min(now - changed_at, unit_ms[i]), 0)
        } else {
            // the current unit is covered by the tasks inside it
            remaining += Math.max(total - done - 1, 0) * unit_ms[i]
        }
    })
    return remaining
}

function format_ms(ms) {
    const s = Math.ceil(ms / 1000)
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    if (h > 0) return `${h}h ${m}m ${s % 60}s`
    if (m > 0) return `${m}m ${s % 60}s`
    return `${s}s`
}

/** Sets a task when ticked, and succeeds: like progress.set, with values that may be functions. */
class Set extends ActionNode {
    constructor(done, total, task = null) {
        super()
        this.args = { done, total, task }
    }

    run() {
        set(resolve(this.args.done), resolve(this.args.total), resolve(this.args.task))
    }
}

/** The action: the HUD lines, after every tick (also while paused). */
function apply() {
    if (!runner.running || tasks.size === 0) return

    const ratio = fraction()
    const filled = Math.round(ratio * BAR_WIDTH)
    const bar = "§a" + "|".repeat(filled) + "§7" + "|".repeat(BAR_WIDTH - filled)
    const eta = eta_ms()
    ui.line(`${bar} §7${Math.floor(ratio * 100)}%  §7ETA ${eta === null ? "--" : format_ms(eta)}`)

    ui.line("§7" + summary())
}

/** runner.time() of the last change to any task, or null when there are none. */
function last_change() {
    let last = null
    for (const { changed_at } of tasks.values()) if (last === null || changed_at > last) last = changed_at
    return last
}

/** The unit being worked on, counted from 1; the last one once all are done. */
function current(done, total) {
    return Math.max(Math.min(done + 1, total), 0)
}

/** The tasks as one line, e.g. "Layer 3/4 > Tree 8/16" (on the 8th tree); "" when there are none. */
function summary() {
    return ordered().map(([, { done, total, task }]) => `${task ? task + " " : ""}${current(done, total)}/${total}`).join(" > ")
}

runner.actions.push(apply)
runner.cleanups.push(() => clear()) // a run ended: the next starts from nothing

module.exports = {
    set,
    clear,
    fraction,
    eta_ms,
    last_change,
    summary,
    Set,
}
