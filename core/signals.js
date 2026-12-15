/*
 * What the bot service (service.js) tells other scripts, through GlobalVars.
 * Loads nothing else, so main.js stays quick. Scripts talk to the service with /bot commands.
 *
 *   signals.status()                 "idle", "running <job>", "paused <job>"; null: no service
 *   signals.set_status("idle")       set by the service
 */
const STATUS_KEY = "azora:status"
/** Kept for run.js: it skips updating the bot's files while this is true. */
const RUNNING_KEY = "running:azora_bot"

module.exports = {
    SERVICE_NAME: "azora_bot",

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
