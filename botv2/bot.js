/*
 * bot.run(task) runs a task and its subtasks. A task's run() and on_error() are generators:
 *
 * Each pass of the loop: step the top frame once, run bot.actions, Time.sleep(1).
 *
 *   yield            wait for the next pass
 *   yield task       run `task` as a subtask; continues here with what it returns
 *   yield error      this task's on_error(error) runs, the same way. When on_error:
 *                      returns true/undefined -> continue the task after the `yield error`
 *                      returns false          -> restart the task's run() from the start
 *                      throws                 -> close the task; its parent's on_error gets the error
 *   return value     this task is done
 *
 * A throw (from your code or a bug) also goes to on_error, but the generator has ended then,
 * so "continue" just ends the task. Yield errors you mean to recover from.
 *
 * Checks: functions in the `checks` StateStack, run before every step of the top frame.
 * A check returns nothing when all is fine, or returns/throws an error, which is handled as if
 * the top frame yielded it. Every frame (on_error included) gets its own layer, so a task adds
 * checks with `this.checks.name = fn`, a subtask overrides one by using the same name, and
 * `this.checks.name = null` turns one off until that frame ends. The check that failed is
 * turned off while the on_error frames handling it run; all other checks keep running.
 *
 * While running, bot.context = { state, checks, frames }: two StateStacks with one layer per
 * frame, and the stack of running frames, root first.
 *
 * Actions: bot.actions holds functions that run after every step, e.g. lib/input.js turning
 * `state` into held keys. When the run ends they run once more on an empty state, so they
 * release whatever they were holding.
 */
const StateStack = require("./statestack")

globalThis.Task = require("./task")
Object.assign(globalThis, require("./errors")) // BotError, Fatal, ... as globals

globalThis.bot = {
    context: null,

    /** Functions run after every step, e.g. to apply the state to the game. Libs add their own. */
    actions: [],

    run(task) {
        const context = { state: new StateStack(), checks: new StateStack(), frames: [] }
        bot.context = context
        push(task, task.run())

        try {
            while (context.frames.length > 0) {
                step()
                run_actions()
                Time.sleep(1)
            }
        } catch (e) {
            Chat.log(`§4[bot] ${e.name ?? "Error"}: ${e.message}`)
        } finally {
            try {
                context.state = new StateStack() // nothing set: actions release everything
                run_actions()
            } finally {
                bot.context = null
            }
        }
    },
}

require("./lib/init") // the libraries; after `bot` exists, so they can register their actions

function run_actions() {
    for (const action of bot.actions) action()
}

/** Run the checks, then advance the top frame by one yield. */
function step() {
    const failed = run_checks()
    if (failed) return fail(failed)

    const frame = bot.context.frames.at(-1)
    let result
    try {
        result = frame.gen.next(frame.input)
    } catch (e) {
        return fail(e)
    }
    frame.input = undefined

    if (result.done) complete(result.value)
    else if (result.value instanceof Error) fail(result.value)
    else if (result.value !== undefined) push(result.value, result.value.run())
}

/** The first error a check reports, tagged with the check's name; or null. */
function run_checks() {
    for (const [name, check] of Object.entries(bot.context.checks.to_object())) {
        if (!check) continue
        let e
        try {
            e = check()
        } catch (thrown) {
            e = thrown
        }
        if (!e) continue
        if (!(e instanceof Error)) e = new Error(String(e))
        e.check = name
        return e
    }
    return null
}

/** Start a frame. `handles`: for an on_error frame, the frame it handles the error of. */
function push(task, gen, handles = null) {
    const { state, checks, frames } = bot.context
    // remember the depths, so ending the frame also drops layers the task pushed itself
    const depth = { state: state.layers.length, checks: checks.layers.length }
    state.push()
    checks.push()
    frames.push({ task, gen, handles, depth, input: undefined })
}

function pop() {
    const { state, checks, frames } = bot.context
    const frame = frames.pop()
    state.pop_to(frame.depth.state)
    checks.pop_to(frame.depth.checks)
    return frame
}

/** The top frame returned `value`. */
function complete(value) {
    const frame = pop()
    const parent = bot.context.frames.at(-1)

    if (!frame.handles) {
        if (parent) parent.input = value // a subtask finished
    } else if (value === false) {
        // on_error asks for a restart, with clean layers
        const task = pop()
        push(task.task, task.task.run())
    }
    // on_error returned true/undefined: the task simply continues
}

/** The top frame threw or yielded `e`, or a check reported it. */
function fail(e) {
    const { frames } = bot.context
    while (frames.at(-1).handles) {
        // an on_error failed: close it and its task, and treat it as the parent failing
        pop()
        pop()
        if (frames.length === 0) throw e
    }
    const frame = frames.at(-1)
    push(frame.task, frame.task.on_error(e), frame)
    if (e.check) bot.context.checks.set(e.check, null) // don't re-trigger while handling it
}
