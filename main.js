/*
 * The script key (run.js starts this). Measures the press itself, so the timing is the same
 * whatever the bot is doing:
 *
 *   press            /bot start: idle: look for a farm here and run it; running: pause / resume
 *   hold 1 second    restart the bot service (botv2/service.js): force quits whatever runs, and
 *                    reloads the bot's code
 *
 * With the "debug" setting on, a press while idle restarts the service first, so code edits apply.
 *
 * A hold fires at 1 s, there's no need to let go. The service is registered and started here if
 * it isn't yet.
 */
const signals = require("./botv2/signals.js")
const config = require("./botv2/lib/config.js")

const HOLD_MS = 1000
/** How long a (re)started service may take to load. */
const LOAD_MS = 6000

const services = JsMacros.getServiceManager()
const SERVICE = signals.SERVICE_NAME

/** Whether the key that started this script is still held after HOLD_MS. */
function is_hold() {
    const key = event?.key
    if (!key) return false // not started from a key: treat as a press
    const until = Time.time() + HOLD_MS
    while (Time.time() < until) {
        if (!KeyBind.getPressedKeys().contains(key)) return false
        Time.sleep(20)
    }
    return true
}

/**
 * Make sure the bot service is registered to this copy of the bot, enabled (so it starts with
 * the game) and running.
 */
function ensure_service() {
    const Paths = Java.type("java.nio.file.Paths")
    const file = Paths.get(__dirname, "botv2", "service.js").toAbsolutePath().toString()

    if (services.getServices().contains(SERVICE) && String(services.getTrigger(SERVICE).file) !== file) {
        services.stopService(SERVICE) // a different copy (dev checkout vs installed)
        services.unregisterService(SERVICE)
    }
    if (!services.getServices().contains(SERVICE)) {
        services.registerService(SERVICE, file, true)
        services.save()
    }

    const is_up = () => ["ENABLED", "RUNNING"].includes(String(services.status(SERVICE)))
    if (is_up()) return
    services.enableService(SERVICE)
    if (!is_up()) services.startService(SERVICE)
    services.save()
}

function restart() {
    services.restartService(SERVICE)
    Chat.log("[azora] Restarted the bot.")
}

/** Wait up to `ms` until `done()`; whether it happened. */
function wait_until(done, ms) {
    const until = Time.time() + ms
    while (Time.time() < until) {
        if (done()) return true
        Time.sleep(20)
    }
    return false
}

require("./update_run.js")()
ensure_service()

if (is_hold()) {
    restart() // force quits whatever runs, and reloads the bot's code
} else {
    // debugging: reload the bot's code on every start, so edits apply without holding first
    if (signals.status() === "idle" && config.get("debug")) restart()

    // the service sets its status once its commands are registered
    if (wait_until(() => signals.status() !== null, LOAD_MS)) Chat.say("/bot start")
    else Chat.log("§c[azora] The bot service didn't start. Hold the key for a second to restart it.")
}
