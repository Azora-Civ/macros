/*
 * Messages. info only shows in your own chat; alert also pings the AzoraFarms group (and so
 * Discord), when "do_discord_pings" is on in the config; announce posts to the group without a
 * ping, when "announce_jobs" is on.
 */

/** The same alert pings at most once per this long (a retry loop shouldn't spam Discord). */
const ALERT_REPEAT_MS = 10 * 60_000

/** alert text -> Time.time() it last pinged */
const last_pinged = new Map()

module.exports = {
    info(text) {
        Chat.log(text)
    },

    /** Ping the user through the group chat; also shown in your own chat. */
    alert(text) {
        Chat.log("§c[bot] " + text)
        if (!config.get("do_discord_pings")) return

        const now = Time.time()
        if (now - (last_pinged.get(text) ?? -Infinity) < ALERT_REPEAT_MS) return
        last_pinged.set(text, now)
        Chat.say("/g AzoraFarms <@!> " + text)
    },

    /** Tell the group, without a ping (e.g. "started: Oak farm"); also shown in your own chat. */
    announce(text) {
        Chat.log("§a[bot] " + text)
        if (!config.get("announce_jobs")) return
        Chat.say("/g AzoraFarms " + text)
    },
}
