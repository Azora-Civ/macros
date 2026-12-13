/*
 * The bot service: owns the one runner. main.js (the script key) registers and starts it, and it
 * then starts with the game. It loads the bot once, so code changes need a restart: hold the key
 * while nothing runs.
 *
 *   key press    idle: run the farm you stand in (or near); running: pause / resume
 *   key hold     running: force quit it
 *   /bot ...     commands (commands/_index.js); a command can start a job too
 *
 * Only one job runs at a time, so "is the bot running?" is runner.running here, and
 * signals.status() ("idle", "running <job>", "paused <job>") everywhere else.
 *
 * Callbacks from other threads (commands, events) only ask for things: start() queues a job,
 * and this script's own loop runs it.
 */
JsMacros.assertEvent(event, "Service")

// This file runs as a script, not a module, so its top-level consts are globals for every
// module too. Never declare one named like a global the bot sets itself (runner, service, the
// libraries): it hides the real one, and while it's unset, modules see "not defined".
const signals = require("./signals.js")
require("./runner.js") // sets the global runner, and loads the nodes and libraries
const farms = require("./farms/_index.js")
const commands = require("./commands/_index.js")
const debug = require("./debug.js") // run instead of "no farm here" when the debug setting is on

const IDLE_SLEEP_MS = 50

/** The job waiting to start: { name, tree }, or null. */
let queued = null
/** The name of the running job, or null. */
let job = null
let quitting = false

const service = {
    /** Queue `tree` to run as job `name`; false (and a message) if a job is already running. */
    start(name, tree) {
        if (job !== null || queued !== null) {
            logger.info(`§c[bot] Already running ${job ?? queued.name}. Hold the key to stop it.`)
            return false
        }
        queued = { name, tree }
        return true
    },

    /** Stop the running job (or the queued one). */
    stop() {
        queued = null
        if (job === null) return false
        runner.stop()
        return true
    },

    /** The name of the running job, or null. */
    job: () => job,
}

/** React to the script key: see the top of this file. */
function on_key(type) {
    if (type === "hold") {
        if (service.stop()) logger.info("§c[bot] Force quit.")
        else logger.info("[bot] Nothing is running.")
        return
    }

    if (job !== null) {
        runner.pause()
        logger.info(runner.is_paused() ? "§6[bot] Paused." : "§a[bot] Resumed.")
        return
    }

    if (!Player.getPlayer()) return logger.info("§c[bot] Join a world first.")
    const farm = farms.find(vec.player()) ?? (config.get("debug") ? debug : null)
    if (!farm) return logger.info("§c[bot] No farm here. See /bot farms.")
    service.start(farm.name, farm.tree())
}

let last_status = null
function set_status(text) {
    if (text === last_status) return
    last_status = text
    signals.set_status(text)
}

/** Every pass of the runner, also while paused: the key, the status, and the job on the HUD. */
runner.hooks.push(() => {
    const type = signals.receive()
    if (type) on_key(type)

    const paused = runner.is_paused()
    set_status(`${paused ? "paused" : "running"} ${job}`)
    if (!paused) ui.line("§b" + job) // not while paused: the lines are only cleared by a tick
})

/** Run the queued job until it ends. */
function run_queued() {
    const { name, tree } = queued
    queued = null
    job = name
    signals.set_running(true)
    runner.pause(false)
    logger.info(`§a[bot] Started ${name}.`)
    try {
        const status = runner.run(tree)
        logger.info(status === Status.SUCCESS ? `§a[bot] ${name} done.` : `§c[bot] ${name} stopped.`)
    } finally {
        job = null
        runner.pause(false)
        signals.set_running(false)
    }
}

/** @type {typeof service} */
globalThis.service = service
commands.register()

event.stopListener = JavaWrapper.methodToJava(() => {
    quitting = true
    runner.stop()
    runner.run_actions() // let go of the keys now: the loop may not get to it
    commands.unregister()
    signals.set_running(false)
    signals.set_status(null)
})

while (!quitting) {
    try {
        set_status("idle")
        const type = signals.receive()
        if (type) on_key(type)
        if (queued) run_queued()
    } catch (e) {
        Chat.log(`§4[bot] ${e.name ?? "Error"}: ${e.message}`)
    }
    Time.sleep(IDLE_SLEEP_MS)
}
