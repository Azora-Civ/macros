/*
 * Runs a behaviour tree. Each pass:
 *
 *   root.tick() -> every action in runner.actions -> Time.sleep(1) -> repeat
 *
 * until the root returns SUCCESS or FAILURE, runner.stop() is called, or something throws.
 * Actions are functions that apply what the tree decided to the game (held keys, camera, ...).
 * When the run ends, the root is halted and the actions run once more with
 * runner.running = false, so they can let go of everything.
 *
 * Pausing: runner.pause() / runner.pause(false), or the GlobalVars boolean "bot_is_paused" from
 * any script. While paused the tree isn't ticked (it stays where it is). The actions run once
 * when the pause starts, to release the bot's keys and camera, and then not at all, so the
 * player has full control. A node can pause too (see world.AskForHelp). runner.time() is a
 * clock that stands still while paused: use it instead of Time.time() for timing in nodes.
 *
 *   require("./botv2/runner")   // also loads the nodes and the libraries; all are globals
 *   const status = runner.run(new SequenceNode(...))
 *
 * nodes.js is load()ed as a plain script rather than required, so everything it declares at the
 * top level is a global (and the editor sees that). require caches this file, so it all loads
 * once per run.
 */
load(__dirname + "/nodes.js")

const runner = {
    /** Functions run after every tick, and once more after the run ends. */
    actions: [],
    running: false,
    stopping: false,

    /** Run `root` until it finishes; returns its final Status (FAILURE if stopped or crashed). */
    run(root) {
        if (runner.running) throw new Error("runner: already running")
        if (runner.is_active()) throw new Error("runner: another script is already running the bot")
        runner.running = true
        runner.stopping = false
        let status = Status.FAILURE

        try {
            while (!runner.stopping) {
                GlobalVars.putDouble(HEARTBEAT_KEY, Time.time())

                if (runner.is_paused()) {
                    // no tick: the tree stays where it is. The actions run once, without anything
                    // wanted, to let go of the bot's keys and camera; then not at all, so they
                    // can't get in the way of the player.
                    if (paused_since === null) {
                        paused_since = Time.time()
                        runner.run_actions()
                    }
                    Time.sleep(PAUSED_SLEEP_MS)
                    continue
                }
                if (paused_since !== null) {
                    paused_total += Time.time() - paused_since
                    paused_since = null
                }

                status = root.tick()
                runner.run_actions()
                if (status !== Status.RUNNING) break
                Time.sleep(1)
            }
            if (status === Status.RUNNING) status = Status.FAILURE // stopped from outside
        } catch (e) {
            Chat.log(`§4[bot] ${e.name ?? "Error"}: ${e.message}`)
            status = Status.FAILURE
        } finally {
            root.halt()
            runner.running = false
            runner.run_actions() // let go of everything
            GlobalVars.remove(HEARTBEAT_KEY)
        }

        return status
    },

    /** Call every action once. */
    run_actions() {
        for (const action of runner.actions) action()
    },

    /** End the run after the current pass. */
    stop() {
        runner.stopping = true
    },

    /**
     * Whether a runner is active in any script, this one included (paused counts as active).
     * Every pass writes a heartbeat to GlobalVars; a runner whose script was killed stops
     * counting after a few seconds. From another script without loading the bot:
     *   Time.time() - (GlobalVars.getDouble("bot_runner_heartbeat") ?? 0) < 3000
     */
    is_active() {
        const heartbeat = GlobalVars.getDouble(HEARTBEAT_KEY)
        return heartbeat != null && Time.time() - heartbeat < HEARTBEAT_TIMEOUT_MS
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
     * The bot's clock in ms: like Time.time(), but it stands still while paused. Use it for
     * timing inside nodes (waits, timeouts, stuck checks), so a pause doesn't count.
     */
    time() {
        const paused_now = paused_since === null ? 0 : Time.time() - paused_since
        return Time.time() - paused_total - paused_now
    },
}

const PAUSED_KEY = "bot_is_paused"
/** GlobalVars key with the time of the active runner's last pass. */
const HEARTBEAT_KEY = "bot_runner_heartbeat"
/** A heartbeat older than this means no runner is active (its script was killed). */
const HEARTBEAT_TIMEOUT_MS = 3000
/** How often to check for resuming while paused. */
const PAUSED_SLEEP_MS = 20
/** Total time spent paused, and when the current pause began (null when not paused). */
let paused_total = 0
let paused_since = null

/** @type {typeof runner} */
globalThis.runner = runner
require("./lib/_init") // the libraries; after `runner` exists, so they can add their actions

module.exports = runner
