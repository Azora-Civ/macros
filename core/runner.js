/*
 * Runs a behaviour tree. Each pass:
 *
 *   hooks -> [once per client tick: root.tick() -> runner.actions] -> runner.fast_actions
 *         -> Time.sleep(1) -> repeat
 *
 * The tree is ticked once per client tick (wait.client_ticks()), as the game can't act on
 * anything faster. Fast actions run every pass (about every 1-2 ms), to apply what the last tick
 * decided as soon as the game lets them (lib/input.js keeps the keys held that way).
 * It runs until the root returns SUCCESS or FAILURE, runner.stop() is called, or something throws.
 * Actions are functions that apply what the tree decided to the game (held keys, camera, ...).
 * When the run ends, the root is halted and the actions run once more with
 * runner.running = false, so they can let go of everything; then every cleanup runs once.
 * Each node knows its depth in the tree while ticked (node.depth, node_depth(): see nodes/core.js).
 * Hooks run at the start of every pass, also while paused (the service uses one to react to
 * the script key during a run).
 *
 * Pausing: runner.pause() / runner.pause(false), or the GlobalVars boolean "bot_is_paused" from
 * any script. While paused the tree isn't ticked (it stays where it is). The actions run once
 * when the pause starts, to release the bot's keys and camera, and then not at all, so the
 * player has full control. A node can pause too (see world.AskForHelp). runner.time() is a
 * clock that stands still while paused: use it instead of Time.time() for timing in nodes.
 *
 * The bot service (service.js) owns the one runner; see there for how runs are started.
 *
 * The files in nodes/ are load()ed as plain scripts rather than required, so everything they
 * declare at the top level is a global (and the editor sees that). require caches this file, so
 * it all loads once per script.
 */
// in order: each file uses the ones before it
for (const file of ["core", "action", "decorators", "composites", "behaviour"]) {
    load(`${__dirname}/../nodes/${file}.js`)
}

const runner = {
    /** Functions run after every tick, and once more after the run ends. */
    actions: [],
    /** Functions run every pass (every 1-2 ms), after the actions when the tree was ticked. */
    fast_actions: [],
    /** Functions run at the start of every pass, also while paused. */
    hooks: [],
    /**
     * Functions run once when a run ends (after the last actions), and when the service stops:
     * to reset state and remove what was drawn, so the next run starts clean.
     */
    cleanups: [],
    running: false,
    stopping: false,
    /** How many pauses have started (see FreshAfterPauseNode in nodes/decorators.js). */
    pauses: 0,

    /** Run `root` until it finishes; returns its final Status (FAILURE if stopped or crashed). */
    run(root) {
        if (runner.running) throw new Error("runner: already running")
        runner.running = true
        runner.stopping = false
        paused_total = 0
        paused_since = null
        ticks = 0
        let status = Status.FAILURE
        let last_tick = -1 // the client tick of the last tree tick; -1: none since the start or a pause

        try {
            while (!runner.stopping) {
                for (const hook of runner.hooks) hook()
                if (runner.stopping) break

                if (runner.is_paused()) {
                    // no tick: the tree stays where it is. The actions run once, without anything
                    // wanted, to let go of the bot's keys and camera; then not at all, so they
                    // can't get in the way of the player.
                    if (paused_since === null) {
                        paused_since = Time.time()
                        runner.pauses++
                        runner.run_actions()
                    }
                    Time.sleep(PAUSED_SLEEP_MS)
                    continue
                }
                if (paused_since !== null) {
                    paused_total += Time.time() - paused_since
                    paused_since = null
                    last_tick = -1 // the ticks paused don't count
                }

                const tick = wait.client_ticks()
                if (tick !== last_tick) {
                    // client ticks the bot missed (it was busy) count too: ticks go by the game
                    ticks += last_tick < 0 ? 1 : tick - last_tick
                    last_tick = tick
                    status = tick_node(root)
                    for (const action of runner.actions) action()
                    if (status !== Status.RUNNING) break
                }
                for (const action of runner.fast_actions) action()
                Time.sleep(1)
            }
            if (status === Status.RUNNING) status = Status.FAILURE // stopped from outside
        } catch (e) {
            log_crash("The run", e)
            status = Status.FAILURE
        } finally {
            try {
                root.halt()
            } finally {
                runner.running = false
                runner.run_actions() // let go of everything
                runner.run_cleanups()
            }
        }

        return status
    },

    /** Call every action, then every fast action, once. */
    run_actions() {
        for (const action of runner.actions) action()
        for (const action of runner.fast_actions) action()
    },

    /** Call every cleanup once; one that throws doesn't stop the others. */
    run_cleanups() {
        for (const cleanup of runner.cleanups) {
            try {
                cleanup()
            } catch (e) {
                Chat.log(`§c[bot] cleanup failed: ${e.message}`)
                report_error("A cleanup", e)
            }
        }
    },

    /** End the run after the current pass. */
    stop() {
        runner.stopping = true
    },

    /** Whether the bot is paused. Shared with other scripts (and the old bot) through GlobalVars. */
    is_paused() {
        return GlobalVars.getBoolean(PAUSED_KEY) ?? false
    },

    /** Pause (true), resume (false), or switch between them (no argument). */
    pause(value = !runner.is_paused()) {
        GlobalVars.putBoolean(PAUSED_KEY, value)
    },

    /**
     * The bot's clock in client ticks: how many went by while it ran this run, not counting pauses.
     * Use it for timing game things (waits, timeouts) in nodes; it stands still within a tick.
     */
    ticks() {
        return ticks
    },

    /**
     * The bot's clock in ms: like Time.time(), but it stands still while paused. Use it for
     * timing inside nodes (waits, timeouts, stuck checks), so a pause doesn't count.
     */
    time() {
        const paused_now = paused_since === null ? 0 : Time.time() - paused_since
        return Time.time() - paused_total - paused_now
    },
}

const PAUSED_KEY = "bot_is_paused"
/** How often to check for resuming while paused. */
const PAUSED_SLEEP_MS = 20
/** Total time spent paused this run, and when the current pause began (null when not paused). */
let paused_total = 0
let paused_since = null
/** Client ticks while running, this run (see runner.ticks). */
let ticks = 0

/** @type {typeof runner} */
globalThis.runner = runner
require("../lib/_index") // the libraries; after `runner` exists, so they can add their actions
require("../tasks/_index") // the tasks; after the libraries they use

module.exports = runner
