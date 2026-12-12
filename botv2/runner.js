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
 *   require("./runner")   // also loads the nodes and lib/_init.js; `runner` is a global
 *   const status = runner.run(new SequenceNode(...))
 */
require("./nodes") // the node classes and Status, as globals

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
                run_actions()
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
            run_actions() // let go of everything
        }

        return status
    },

    /** End the run after the current pass. */
    stop() {
        runner.stopping = true
    },
}

function run_actions() {
    for (const action of runner.actions) action()
}

globalThis.runner = runner
require("./lib/_init") // the libraries; after `runner` exists, so they can add their actions

module.exports = runner
