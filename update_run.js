/*
 * Replaces the user's copy of run.js (the macro they pasted it into) with the run.js of the installed
 * version, keeping their Settings block.
 *
 * Called from main.js rather than living in run.js itself, so that copies of run.js older than the
 * self-update feature get updated too: they still download the latest version and start its main.js.
 */
const Paths = Java.type("java.nio.file.Paths")
const Files = Java.type("java.nio.file.Files")
const { write_atomic } = require("./lib/util.js")

const MARKER = "// ===== Settings ====="

/**
 * @returns {[number, number] | null} start and end of the Settings block (markers included),
 *   or null if text is not recognisably a run.js
 */
function settings_range(text) {
    if (!text.includes("function update_from_source(")) return null
    const start = text.indexOf(MARKER)
    const end = start === -1 ? -1 : text.indexOf(MARKER, start + MARKER.length)
    return end === -1 ? null : [start, end + MARKER.length]
}

module.exports = function update_run() {
    if (debug) return // running from a dev checkout: run.js is the repo's own file

    try {
        const source = Paths.get(__dirname, "run.js").toAbsolutePath().normalize()
        const target = Paths.get(String(context.getCtx().getFile())).toAbsolutePath().normalize()
        if (target.equals(source) || !Files.exists(source) || !Files.exists(target)) return

        const current = String(Files.readString(target))
        const latest = String(Files.readString(source))

        // Only ever overwrite something that is recognisably a run.js, and only from a valid one.
        const cur = settings_range(current)
        const lat = settings_range(latest)
        if (!cur || !lat) return

        const merged = latest.slice(0, lat[0]) + current.slice(cur[0], cur[1]) + latest.slice(lat[1])
        if (merged === current) return

        write_atomic(target, merged)
        bot.logger.info(`[azora] Updated ${target.getFileName()} to the latest version (your settings were kept).`)
    } catch (e) {
        bot.logger.info(`[azora] Could not update run.js: ${e.message}`)
    }
}
