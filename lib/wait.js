/*
 * Waiting.
 *
 *   new wait.Millis(500)          500 ms (runner time: stands still while paused)
 *   new wait.Ticks(2)             2 client ticks
 *   wait.client_ticks()           client ticks so far: to time things that go by the game's ticks
 *                                 (mining, the crosshair following the camera), which a client
 *                                 running below 20 ticks a second stretches in ms
 */

/** Client ticks counted so far; the listener starts on first use. */
let ticks = 0
let listening = false

/** How many client ticks have passed (since the bot first asked). */
function client_ticks() {
    if (!listening) {
        JsMacros.on("Tick", JavaWrapper.methodToJava(() => { ticks++ }))
        listening = true
    }
    return ticks
}

class Millis extends ActionNode {
    constructor(ms) {
        super();
        this.ms = ms
    }
    *run() {
        const now = runner.time()
        const deadline = now + resolve(this.ms)
        while (deadline > runner.time()) {
            yield
        }
    }
}

/** Waits `n` client ticks (a number or a function, worked out when it starts). */
class Ticks extends ActionNode {
    constructor(n = 1) {
        super();
        this.n = n;
    }

    *run() {
        const until = client_ticks() + resolve(this.n)
        while (client_ticks() < until) {
            yield
        }
    }
}

module.exports = {
    client_ticks,
    Millis,
    Ticks
}
