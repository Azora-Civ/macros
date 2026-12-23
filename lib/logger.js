/*
 * Messages. info only shows in your own chat (debug too, but only with the "version" setting on debug); alert also pings a group (AzoraFarms by default, and
 * so Discord), when "do_discord_pings" is on in the config; announce posts to the group without a
 * ping. ping is alert without the line in your own chat.
 *
 * Nodes:
 *   new logger.Announce("started: Oak farm")        announce, as a step
 *   new logger.Chime(8)                             play a chime 8 times, to get your attention
 *   new logger.ErrorSound()                         low notes: something went wrong
 */

const GROUP = "AzoraFarms"

/** The same alert pings at most once per this long (a retry loop shouldn't spam Discord). */
const ALERT_REPEAT_MS = 10 * 60_000

/** "group text" -> Time.time() it last pinged */
const last_pinged = new Map()

function info(text) {
    Chat.log(text)
}

/** With the debug setting on: `text` in your own chat, greyed out. */
function debug(text) {
    if (config.debug()) Chat.log(`§7[bot] ${text}`)
}

/** How long ago runner time `start` was, for messages: "12.3s". */
function seconds_since(start) {
    return `${((runner.time() - start) / 1000).toFixed(1)}s`
}

/** The longest chat message the server takes (longer, or with § or a line break, it kicks you). */
const CHAT_MAX = 256

/** `text` as one chat line the server accepts: no colour codes or line breaks, cut to fit. */
function chat_safe(text) {
    const line = String(text).replace(/§./g, "").replace(/[\r\n]+/g, " ").replace(/[\x00-\x1f\x7f]/g, "")
    return line.length > CHAT_MAX ? line.slice(0, CHAT_MAX - 3) + "..." : line
}

/** Ping the user through a group chat (default AzoraFarms); also shown in your own chat. */
function alert(text, group = GROUP) {
    Chat.log("§c[bot] " + text)
    ping(text, group)
}

/** Ping the user through a group chat, when do_discord_pings is on; the same text once per ALERT_REPEAT_MS. */
function ping(text, group = GROUP) {
    if (!config.get("do_discord_pings")) return

    const key = `${group} ${text}`
    const now = Time.time()
    if (now - (last_pinged.get(key) ?? -Infinity) < ALERT_REPEAT_MS) return
    last_pinged.set(key, now)
    Chat.say(chat_safe(`/g ${group} <@!> ${text}`))
}

/** Tell the group, without a ping (e.g. "started: Oak farm"); also shown in your own chat. */
function announce(text) {
    // no local echo: the group message shows in your chat anyway
    Chat.say(chat_safe(`/g ${GROUP} ${text}`))
}

/**
 * Like announce, but each text at most once per `said` (a Set of what was said): for steps that a
 * retry runs again, so "started: ..." still goes out once.
 */
function announce_once(said, text) {
    if (!said.has(text)) announce(text)
    said.add(text)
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

/**
 * Runs `child`, then says how long it took: "${name} in 12.3s" (`name` a value or a function,
 * worked out at the end), with `say` (default debug). Also when it fails or is halted.
 *
 *   new logger.Timed("dark oak mined", chop, { say: logger.info })
 */
class Timed extends ActionNode {
    constructor(name, child, { say = debug } = {}) {
        super()
        this.label = name
        this.child = child
        this.say = say
    }

    *run() {
        const started = runner.time()
        try {
            return yield* run_node(this.child)
        } finally {
            this.say(`${resolve(this.label)} in ${seconds_since(started)}`)
        }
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
            yield* wait.ms(200)
        }
    }
}

/** The low notes of ErrorSound (pitch), and the time between them. */
const ERROR_NOTES = [0.8, 0.65, 0.5]
const ERROR_NOTE_MS = 150

/** Plays a few low notes, going down (only you hear them). Without a world: nothing. */
class ErrorSound extends ActionNode {
    *run() {
        for (const [i, pitch] of ERROR_NOTES.entries()) {
            if (i > 0) yield* wait.ms(ERROR_NOTE_MS)
            if (World.isWorldLoaded()) World.playSound("minecraft:block.note_block.bass", 1, pitch)
        }
    }
}

module.exports = {
    GROUP,
    info,
    debug,
    seconds_since,
    chat_safe,
    Timed,
    alert,
    ping,
    announce,
    announce_once,
    Announce,
    Chime,
    ErrorSound,
}
