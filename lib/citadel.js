/*
 * Citadel, CivMC's reinforcement plugin: /ctb, /ctf, /cti, /cto. Off CivMC every node succeeds
 * without doing anything, so farms can be tested elsewhere.
 *
 *   new citadel.Bypass(false)                     /ctb off: the bot can't break reinforced blocks,
 *                                                 so it can't easily break the farm itself
 *   new citadel.Fortify()                         /ctf with stone, for the "reinforce_group" group:
 *                                                 placed blocks get reinforced (costs the material)
 *   new citadel.Fortify(item("iron_ingot"), "MyGroup")
 *   new citadel.Info(true)                        /cti on
 *   new citadel.Off()                             /cto: fortify and info off
 *
 * The state of /ctf and /cti is read from the scoreboard ("CTF <group> <material>", "CTI").
 * /ctb doesn't show there, so Bypass reads the server's reply instead.
 *
 * Also usable for any command that gets a reply:
 *   const reply = yield* citadel.say("/ctb", /^Bypass mode/)
 */

/** How long to wait for a reply, or for the scoreboard to show the change. */
const REPLY_MS = 3000

/** Scoreboard material names, and the item each stands for. */
const MATERIALS = { Stone: "stone", Iron: "iron_ingot", Diamond: "diamond" }

/** The sidebar's lines, without formatting. */
function scoreboard() {
    const board = World.getScoreboards()?.getCurrentScoreboard()
    if (!board) return []
    return Array.from(board.getTexts()).map(line => String(line.getStringStripFormatting()))
}

/** The current /ctf mode, { group, material } (material an item id like "stone"), or null when off. */
function fortify_mode() {
    for (const line of scoreboard()) {
        const match = line.match(/^CTF (\S+) (\S+)$/)
        if (match) return { group: match[1], material: MATERIALS[match[2]] ?? match[2].toLowerCase() }
    }
    return null
}

function info_on() {
    return scoreboard().some(line => line.trim() === "CTI")
}

/** An item id without "minecraft:". */
function bare(id) {
    return String(id).replace(/^minecraft:/, "")
}

/** Wait until `done()` is true; fails with `what` after REPLY_MS. Use with yield*. */
function* until(done, what) {
    if (!(yield* wait.until_ms(done, REPLY_MS))) throw new Error(`${what} didn't happen`)
}

/** How many of the other messages that came meanwhile a failed say names. */
const SAY_SHOWN_OTHERS = 3

/**
 * Send `command` and wait for the reply matching `match` (a regex, or a function of the text).
 * Returns the reply's text; fails when none comes, naming the other messages that came meanwhile.
 * Use with yield*.
 */
function* say(command, match) {
    const test = match instanceof RegExp ? text => match.test(text) : match
    let reply = null
    const others = []
    const listener = JsMacros.on("RecvMessage", JavaWrapper.methodToJava(event => {
        const text = String(event.text?.getStringStripFormatting() ?? "")
        if (reply === null && test(text)) reply = text
        else others.push(text)
    }))
    const sent = runner.time()
    const sent_clock = Time.time()
    try {
        Chat.say(command)
        if (!(yield* wait.until_ms(() => reply !== null, REPLY_MS))) {
            const seen = others.length === 0 ? "no messages at all"
                : `${others.length} other messages, last: ${others.slice(-SAY_SHOWN_OTHERS).map(t => JSON.stringify(t)).join(", ")}`
            throw new Error(`A reply to ${command} didn't happen in ${runner.time() - sent} ms (${Time.time() - sent_clock} ms by the clock; ${seen})`)
        }
        return reply
    } finally {
        JsMacros.off(listener)
    }
}

/** /ctb: on lets the bot break reinforced blocks of its groups; off (the usual) doesn't. */
class Bypass extends ActionNode {
    constructor(on) {
        super()
        this.on = on
    }

    *run() {
        if (!world.on_civmc()) return
        // /ctb toggles, and only its reply tells the state: toggle, and again if that was wrong
        for (let i = 0; i < 2; i++) {
            const reply = yield* say("/ctb", /^Bypass mode has been (enabled|disabled)/)
            if (reply.includes("enabled") === this.on) return
        }
        throw new Error(`Couldn't turn bypass ${this.on ? "on" : "off"}`)
    }
}

/**
 * /ctf: reinforce placed blocks with `material` for `group` (default: the "reinforce_group"
 * setting). Puts the material in hotbar `slot` and holds it, as /ctf takes the held item.
 */
class Fortify extends ActionNode {
    constructor(material = item("stone").exact().plain(), group = null, { slot = 0 } = {}) {
        super()
        this.material = item.of(material)
        this.group = group
        this.slot = slot
    }

    *run() {
        if (!world.on_civmc()) return
        const group = this.group ?? config.get("reinforce_group")
        const is_set = () => {
            const mode = fortify_mode()
            return mode !== null && mode.group === group && mode.material === bare(this.material.id)
        }
        if (is_set()) return

        if ((yield* run_node(new inventory.MoveTo(this.material, this.slot, { select: true }))) === Status.FAILURE) return Status.FAILURE
        yield* inventory.pause()
        Chat.say(`/ctf ${group}`)
        yield* until(is_set, `Fortify with ${this.material} for ${group}`)
    }
}

/** /cti: on shows a block's reinforcement when you hit it. */
class Info extends ActionNode {
    constructor(on = true) {
        super()
        this.on = on
    }

    *run() {
        if (!world.on_civmc() || info_on() === this.on) return
        Chat.say("/cti")
        yield* until(() => info_on() === this.on, `Info mode ${this.on ? "on" : "off"}`)
    }
}

/** /cto: turns the fortify and info modes off. */
class Off extends ActionNode {
    *run() {
        if (!world.on_civmc() || (fortify_mode() === null && !info_on())) return
        Chat.say("/cto")
        yield* until(() => fortify_mode() === null && !info_on(), "Citadel modes off")
    }
}

/** In a /cti reply: the hit block's position (in the hover text). */
const LOCATION = /Location:\s*(-?\d+)\s+(-?\d+)\s+(-?\d+)/

/**
 * Calls `on_hit(pos)` with the block position of every /cti reply that comes in, until the
 * returned function is called (it stops listening).
 */
function listen_hits(on_hit) {
    const listener = JsMacros.on("RecvMessage", JavaWrapper.methodToJava(event => {
        const json = String(event.text?.getJson() ?? "")
        const match = LOCATION.exec(json)
        if (match) on_hit(vec(Number(match[1]), Number(match[2]), Number(match[3])))
    }))
    return () => JsMacros.off(listener)
}

module.exports = {
    scoreboard,
    fortify_mode,
    info_on,
    say,
    Bypass,
    Fortify,
    Info,
    Off,
    listen_hits,
}
