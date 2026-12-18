/*
 * Waiting.
 *
 *   new wait.Millis(500)          500 ms (runner time: stands still while paused)
 *   new wait.Ticks(2)             2 client ticks
 *   wait.client_ticks()           client ticks so far: to time things that go by the game's ticks
 *                                 (mining, the crosshair following the camera), which a client
 *                                 running below 20 ticks a second stretches in ms
 *
 * Inside your own generator (use with yield*):
 *   yield* wait.ms(500)                               500 ms
 *   yield* wait.ticks(2)                              2 client ticks
 *   const ok = yield* wait.until(() => done(), 1000)  until done() (true), at most 1000 ms (false)
 */

/** How long a game tick is, at 20 ticks a second. */
const TICK_MS = 50

/** Client ticks counted so far; the listener starts on first use. */
let tick_count = 0
let listening = false

/** How many client ticks have passed (since the bot first asked). */
function client_ticks() {
    if (!listening) {
        JsMacros.on("Tick", JavaWrapper.methodToJava(() => { tick_count++ }))
        listening = true
    }
    return tick_count
}

/** Waits `ms` milliseconds of runner time. Use with yield*. */
function* ms(ms) {
    const end = runner.time() + ms
    while (runner.time() < end) yield
}

/** Waits `n` client ticks. Use with yield*. */
function* ticks(n) {
    const end = client_ticks() + n
    while (client_ticks() < end) yield
}

/**
 * Waits until `done()` is true, at most `ms` milliseconds; gives whether it came true. Use with
 * yield*: `if (!(yield* wait.until(() => arrived(), 1000))) throw ...`
 */
function* until(done, ms) {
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

/** Waits `n` client ticks (a number or a function, worked out when it starts). */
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
    Millis,
    Ticks,
}
