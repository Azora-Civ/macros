/*
 * The script key (run.js starts this). Measures the press itself, so the timing is the same
 * whatever the bot is doing, and tells the bot service (botv2/service.js) what happened:
 *
 *   press            idle: look for a farm here and run it; running: pause / resume
 *   hold 1 second    running: force quit it; idle: restart the service (reloads the bot's code)
 *
 * A hold fires at 1 s, there's no need to let go. The service is registered and started here if
 * it isn't yet. If it doesn't respond to a hold, it's restarted, which also force quits a hung bot.
 */
const signals = require("./botv2/signals.js")

const HOLD_MS = 1000
const ACK_MS = 2000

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
 * the game) and running. Returns whether it was already running.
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
    if (is_up()) return true
    services.enableService(SERVICE)
    if (!is_up()) services.startService(SERVICE)
    services.save()
    return false
}

function restart() {
    services.restartService(SERVICE)
    Chat.log("[azora] Restarted the bot.")
}

require("./update_run.js")()
const was_running = ensure_service()
const type = is_hold() ? "hold" : "press"

if (type === "hold" && signals.status() === "idle") {
    restart()
} else {
    const id = signals.send(type)
    // a service that was just started needs a moment to load before it sees the request
    if (!signals.wait_for_ack(id, was_running ? ACK_MS : ACK_MS * 3)) {
        if (type === "hold") {
            Chat.log("§c[azora] The bot isn't responding.")
            restart()
        } else {
            Chat.log("§c[azora] The bot isn't responding. Hold the key for a second to restart it.")
        }
    }
}
