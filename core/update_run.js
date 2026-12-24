/*
 * Replaces the user's copy of run.js (the macro they pasted it into) with the run.js of the installed version.
 *
 * Called from main.js rather than living in run.js itself, so that copies of run.js older than the
 * self-update feature get updated too: they still download the latest version and start its main.js.
 */
const Paths = Java.type("java.nio.file.Paths")
const Files = Java.type("java.nio.file.Files")
const config = require("../lib/config.js")
const { write_atomic } = config

// (run.js has no room for a comment about it: it has to fit in one Discord message, 2000 characters with the code fence)
const is_run_script = text => text.includes("function update_from_source(")

/**
 * Old run.js copies had a Settings block instead of config variables. Carry over a disabled
 * do_discord_pings so updating doesn't turn pings back on. (Their debug setting only selected the
 * dev folder, which run.js now detects itself.)
 */
function migrate_settings(text) {
    if (!/^\s*do_discord_pings\s*=\s*false\b/m.test(text)) return
    config.set("do_discord_pings", false)
}

module.exports = function update_run() {
    try {
        const source = Paths.get(__dirname, "..", "run.js").toAbsolutePath().normalize()
        const target = Paths.get(String(context.getCtx().getFile())).toAbsolutePath().normalize()
        // Equal in a dev checkout: run.js is the repo's own file.
        if (target.equals(source) || !Files.exists(source) || !Files.exists(target)) return
        // A dev checkout running an installed version (version not debug): never overwrite the repo's run.js.
        if (Files.exists(target.resolveSibling("main.js"))) return

        const current = String(Files.readString(target))
        const latest = String(Files.readString(source))

        // Only ever overwrite something that is recognisably a run.js, and only from a valid one.
        if (current === latest || !is_run_script(current) || !is_run_script(latest)) return

        migrate_settings(current)
        write_atomic(target, latest)
        Chat.log(`[azora] Updated ${target.getFileName()} to the latest version.`)
    } catch (e) {
        Chat.log(`[azora] Could not update run.js: ${e.message}`)
    }
}
