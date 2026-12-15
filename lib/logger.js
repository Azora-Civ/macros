/*
 * Messages. info only shows in your own chat; alert also pings a group (AzoraFarms by default, and
 * so Discord), when "do_discord_pings" is on in the config; announce posts to the group without a
 * ping, when "announce_jobs" is on.
 *
 * Nodes:
 *   new logger.Announce("started: Oak farm")        announce, as a step
 *   new logger.Chime(8)                             play a chime 8 times, to get your attention
 */

const GROUP = "AzoraFarms"

/** The same alert pings at most once per this long (a retry loop shouldn't spam Discord). */
const ALERT_REPEAT_MS = 10 * 60_000

/** "group text" -> Time.time() it last pinged */
const last_pinged = new Map()

function info(text) {
    Chat.log(text)
}

/** Ping the user through a group chat (default AzoraFarms); also shown in your own chat. */
function alert(text, group = GROUP) {
    Chat.log("§c[bot] " + text)
    if (!config.get("do_discord_pings")) return

    const key = `${group} ${text}`
    const now = Time.time()
    if (now - (last_pinged.get(key) ?? -Infinity) < ALERT_REPEAT_MS) return
    last_pinged.set(key, now)
    Chat.say(`/g ${group} <@!> ${text}`)
}

/** Tell the group, without a ping (e.g. "started: Oak farm"); also shown in your own chat. */
function announce(text) {
    // no local echo: the service already says "Started <job>.", and the group message shows anyway
    if (!config.get("announce_jobs")) return
    Chat.say(`/g ${GROUP} ${text}`)
}

/** Announces `text` (a value or a function) when ticked, and succeeds. */
class Announce extends ActionNode {
    constructor(text) {
        super()
        this.text = text
    }

    run() {
        announce(resolve(this.text))
    }
}

/** Plays a chime `times` times, 200 ms apart (only you hear it). */
class Chime extends ActionNode {
    constructor(times = 8) {
        super()
        this.times = times
    }

    *run() {
        for (let i = 0; i < this.times; i++) {
            World.playSound("minecraft:block.note_block.chime", 1, 0.05)
            const until = runner.time() + 200
            while (runner.time() < until) yield
        }
    }
}

module.exports = {
    GROUP,
    info,
    alert,
    announce,
    Announce,
    Chime,
}
