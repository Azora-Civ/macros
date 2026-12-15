/*
 * The bot service: owns the one runner. main.js (the script key) registers and starts it, and it
 * then starts with the game. It loads the bot once, so code changes need a restart: hold the key
 * (or turn the debug setting on: then every start reloads).
 *
 *   /bot start       idle: run the farm you stand in (or near); running: pause / resume
 *                    (what a press of the script key sends; holding the key restarts this service)
 *   /bot ...         the other commands (commands/_index.js); a command can start a job too
 *
 * There's no loop here: the script sets up and ends, and the registered commands keep it alive.
 * A job runs on the thread of the command that started it, until it ends. Other commands (a
 * pause, a stop) run on their own threads meanwhile.
 *
 * Only one job runs at a time, so "is the bot running?" is runner.running here, and
 * signals.status() ("idle", "running <job>", "paused <job>") everywhere else.
 */
JsMacros.assertEvent(event, "Service")

// This file runs as a script, not a module, so its top-level consts are globals for every
// module too. Never declare one named like a global the bot sets itself (runner, service, the
// libraries): it hides the real one, and while it's unset, modules see "not defined".
const signals = require("./signals.js")
require("./runner.js") // sets the global runner, and loads the nodes and libraries
const farms = require("../farms/_index.js")
const commands = require("../commands/_index.js")
const debug = require("./debug.js") // run instead of "no farm here" when the debug setting is on

/** The name of the running job, or null. */
let job = null

let last_status = null
function set_status(text) {
    if (text === last_status) return
    last_status = text
    signals.set_status(text)
}

const service = {
    /**
     * Run `tree` as job `name`, on this thread, until it ends. Returns false (and says so) when
     * a job is running already.
     */
    start(name, tree) {
        if (job !== null) {
            logger.info(`§c[bot] Already running ${job}. Hold the key to force quit it.`)
            return false
        }

        job = name
        signals.set_running(true)
        runner.pause(false)
        logger.info(`§a[bot] Started ${name}.`)
        try {
            const status = runner.run(tree)
            logger.info(status === Status.SUCCESS ? `§a[bot] ${name} done.` : `§c[bot] ${name} stopped.`)
        } catch (e) {
            Chat.log(`§4[bot] ${e.name ?? "Error"}: ${e.message}`)
            report_error(job, e)
        } finally {
            job = null
            runner.pause(false)
            signals.set_running(false)
            set_status("idle")
        }
        return true
    },

    /** The script key was pressed (/bot start): see the top of this file. */
    press() {
        if (job !== null) {
            runner.pause()
            logger.info(runner.is_paused() ? "§6[bot] Paused." : "§a[bot] Resumed.")
            return
        }

        if (!Player.getPlayer()) return logger.info("§c[bot] Join a world first.")
        const farm = farms.find(vec.player()) ?? (config.get("debug") ? debug : null)
        if (!farm) return logger.info("§c[bot] No farm here. See /bot farms.")
        service.start(farm.name, farms.build(farm))
    },

    /** The name of the running job, or null. */
    job: () => job,
}

/** Every pass of the runner, also while paused: the status, and the job on the HUD. */
runner.hooks.push(() => {
    const paused = runner.is_paused()
    set_status(`${paused ? "paused" : "running"} ${job}`)
    if (!paused) ui.line("§b" + job) // not while paused: the lines are only cleared by a tick
})

/** @type {typeof service} */
globalThis.service = service
commands.register()

event.stopListener = JavaWrapper.methodToJava(() => {
    runner.stop()
    runner.run_actions() // let go of the keys now: the job's thread may not get to it
    runner.run_cleanups() // the job's thread may not get to it either: remove what's drawn, reset progress
    commands.unregister()
    signals.set_running(false)
    signals.set_status(null)
})

set_status("idle") // last: main.js waits for this before sending commands
