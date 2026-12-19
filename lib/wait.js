/*
 * Waiting. The tree is ticked once per client tick, so the bot's time goes in ticks (20 a second):
 * use ticks for game things (the camera, using items, menus, walking, landing). Milliseconds are
 * for what goes by the clock instead: the server answering in chat, cooldowns, a person reacting.
 * Both stand still while paused.
 *
 *   new wait.Ticks(2)             2 ticks (a number or a function, worked out when it starts)
 *   new wait.Millis(500)          500 ms
 *   wait.client_ticks()           client ticks so far, paused or not (the runner's tick source;
 *                                 nodes use runner.ticks())
 *
 * Inside your own generator (use with yield*):
 *   yield* wait.ticks(2)                                  2 ticks
 *   const ok = yield* wait.until(() => done(), 20)        until done() (true), at most 20 ticks (false)
 *   yield* wait.ms(500)                                   500 ms
 *   const ok = yield* wait.until_ms(() => done(), 3000)   the same, at most 3000 ms
 */

/** How long a game tick is, at 20 ticks a second. */
const TICK_MS = 50

/** Client ticks counted so far; the listener starts on first use. */
let tick_count = 0
let listening = false

/** How many client ticks have passed (since the bot first asked), also while paused. */
function client_ticks() {
    if (!listening) {
        JsMacros.on("Tick", JavaWrapper.methodToJava(() => { tick_count++ }))
        listening = true
    }
    return tick_count
}

/** Waits `n` ticks of the bot's clock (runner.ticks). Use with yield*. */
function* ticks(n) {
    const end = runner.ticks() + n
    while (runner.ticks() < end) yield
}

/**
 * Waits until `done()` is true, at most `n` ticks; gives whether it came true. Use with
 * yield*: `if (!(yield* wait.until(() => arrived(), 20))) throw ...`
 */
function* until(done, n) {
    const end = runner.ticks() + n
    while (!done()) {
        if (runner.ticks() >= end) return false
        yield
    }
    return true
}

/** Waits `ms` milliseconds of runner time. Use with yield*. */
function* ms(ms) {
    const end = runner.time() + ms
    while (runner.time() < end) yield
}

/** Like until, with at most `ms` milliseconds: for what goes by the clock (a chat reply). */
function* until_ms(done, ms) {
    const end = runner.time() + ms
    while (!done()) {
        if (runner.time() >= end) return false
        yield
    }
    return true
}

/** Waits `ms` milliseconds (a number or a function, worked out when it starts). */
class Millis extends ActionNode {
    constructor(ms) {
        super()
        this.ms = ms
    }

    *run() {
        yield* ms(resolve(this.ms))
    }
}

/** Waits `n` ticks (a number or a function, worked out when it starts). */
class Ticks extends ActionNode {
    constructor(n = 1) {
        super()
        this.n = n
    }

    *run() {
        yield* ticks(resolve(this.n))
    }
}

module.exports = {
    TICK_MS,
    client_ticks,
    ms,
    ticks,
    until,
    until_ms,
    Millis,
    Ticks,
}
