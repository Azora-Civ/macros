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
        runner.running = true
        runner.stopping = false
        let status = Status.FAILURE

        try {
            while (!runner.stopping) {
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
}

/** @type {typeof runner} */
globalThis.runner = runner
require("./lib/_init") // the libraries; after `runner` exists, so they can add their actions

module.exports = runner
