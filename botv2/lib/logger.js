/*
 * Messages. info only shows in your own chat; alert also pings the AzoraFarms group (and so
 * Discord), when "do_discord_pings" is on in the config.
 */

// the old bot's config (config/jsMacros/azora_data/config.json), until botv2 has its own
const settings = require("../../lib/config.js")

module.exports = {
    info(text) {
        Chat.log(text)
    },

    /** Ping the user through the group chat; also shown in your own chat. */
    alert(text) {
        Chat.log("§c[bot] " + text)
        if (!settings.get("do_discord_pings")) return
        Chat.say("/g AzoraFarms <@!> " + text)
    },
}
