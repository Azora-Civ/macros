/*
 * How the script key (main.js) and the bot service (service.js) talk, through GlobalVars.
 * Loads nothing else, so main.js stays quick.
 *
 *   key script:  signals.send("press")            the service reacts within ~50 ms
 *                signals.wait_for_ack(id, 2000)   whether the service saw it
 *   service:     signals.receive()                the new request, or null
 *                signals.set_status("idle")       what other scripts can read
 */
const REQUEST_KEY = "azora:request" // JSON { id, type }
const ACK_KEY = "azora:request_ack" // id of the last request the service handled
const STATUS_KEY = "azora:status" // "idle", "running <job>", "paused <job>"; missing: no service
/** Kept for run.js: it skips updating the bot's files while this is true. */
const RUNNING_KEY = "running:azora_bot"
/** Requests older than this are ignored (e.g. one sent while the service was down). */
const MAX_AGE_MS = 5000

module.exports = {
    SERVICE_NAME: "azora_bot",

    /** Send a request ("press" or "hold"); returns its id. */
    send(type) {
        const id = Time.time()
        GlobalVars.putString(REQUEST_KEY, JSON.stringify({ id, type }))
        return id
    },

    /** Wait up to `ms` for the service to handle request `id`; whether it did. */
    wait_for_ack(id, ms) {
        const until = Time.time() + ms
        while (Time.time() < until) {
            if (GlobalVars.getDouble(ACK_KEY) === id) return true
            Time.sleep(20)
        }
        return false
    },

    /** The request sent since the last call ("press" / "hold"), acknowledged; or null. */
    receive() {
        const text = GlobalVars.getString(REQUEST_KEY)
        if (!text) return null
        const { id, type } = JSON.parse(text)
        if (GlobalVars.getDouble(ACK_KEY) === id) return null // handled already (maybe by a previous service)
        GlobalVars.putDouble(ACK_KEY, id)
        return Time.time() - id > MAX_AGE_MS ? null : type
    },

    status() {
        return GlobalVars.getString(STATUS_KEY) ?? null
    },

    /** Set by the service. null removes it (service stopped). */
    set_status(text) {
        if (text === null) GlobalVars.remove(STATUS_KEY)
        else GlobalVars.putString(STATUS_KEY, text)
    },

    /** Set by the service while a job runs, so run.js doesn't update the files under it. */
    set_running(value) {
        GlobalVars.putBoolean(RUNNING_KEY, value)
    },
}
