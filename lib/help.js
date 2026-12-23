/*
 * What to say when asking for help (see tasks.job and world.AskForHelp), and the guards that
 * notice trouble the bot can't fix by itself.
 *
 *   help.describe("Oak farm")       "Oak farm: need 7x Oak Sapling (Couldn't take 7x Oak Sapling)"
 *   help.describe(null)             "103 64 -20: need ...": where the player is instead of the name
 *
 * Sources of the description:
 *   - the last failure logged by any node (log_failure in nodes/core.js reports it here)
 *   - what's missing from the lists of the Needs decorators ticked just before the failure:
 *       new help.Needs(() => farm.needs(), farm)
 *
 * Guards, decorators that fail their child (with a reason) when something's wrong:
 *   new help.Watchdog(5 * 60_000, child)   no progress (progress.set) for 5 minutes: stuck
 *   new help.Healthy(14, child)            health below 14 (of 20), or dead
 *   new help.NoFall(0.5, child)             the player dropped below where it started (building)
 */

/** A gap this long between a Watchdog's ticks means its work was suspended. */
const SUSPENDED_MS = 1000
/** How long after its last tick a Needs still counts: the failure is described a tick later. */
const NEEDS_MS = 2000

/** The last failure: { name (the node, or null), message }, or null. */
let last_failure = null
/** Whether an urgent guard (e.g. Healthy) tripped since the last reset: leaving can't wait. */
let emergency = false
/** Needs node -> { list: () => list, at: runner.time() of its last tick } */
const needs = new Map()

/** Called by log_failure (nodes/core.js) for every failing node. `name` null: the message says it all. */
function failed(name, e) {
    last_failure = { name, message: String(e?.message ?? e) }
}

/** Forget the last failure and the needs: after help came, or when a run ends. */
function reset() {
    last_failure = null
    emergency = false
    needs.clear()
}

/** Whether an urgent guard tripped since the last reset (see Guard). */
function in_emergency() {
    return emergency
}

/** What's missing from the lists of the Needs ticked recently, as entries. */
function missing() {
    const now = runner.time()
    const short = []
    for (const { list, at } of needs.values()) {
        if (now - at > NEEDS_MS) continue
        try {
            short.push(...inventory.missing(list()))
        } catch (e) {
            // a needs list that can't be worked out isn't worth failing the description over
        }
    }
    return item.list(...short).combined().entries
}

/**
 * One line for asking for help with job `name`: what's missing and the last failure. With `name`
 * null: where the player is, and the same without the name of the node that failed.
 */
function describe(name) {
    const parts = []
    const short = missing()
    if (short.length > 0) parts.push(`need ${short.join(", ")}`)
    if (last_failure) {
        const node = name === null ? null : last_failure.name
        const failure = node === null ? last_failure.message : `${node}: ${last_failure.message}`
        parts.push(short.length > 0 ? `(${failure})` : failure)
    }
    const at = name ?? (Player.getPlayer() ? coordinates(vec.player().floor().with({ y: vec.feet_y() })) : "not in a world")
    return `${at}: ${parts.length > 0 ? parts.join(" ") : "stopped, no reason known"}`
}

/** A block position for messages: "103 64 -20". */
const coordinates = (pos) => `${pos.x} ${pos.y} ${pos.z}`

/** Registers what its child needs (a list, worked out when describing) while the child runs. */
class Needs extends DecoratorNode {
    constructor(list, child) {
        const entry = { list: () => resolve(list), at: 0 }
        super(() => {
            entry.at = runner.time()
            needs.set(this, entry)
        }, child)
    }
}

/** Fails its child (FAILURE, with a reason) as soon as `check` returns a reason string. */
class Guard extends BaseNode {
    /** urgent: tripping it is an emergency (help.in_emergency), e.g. low health. */
    constructor(name, check, child, { urgent = false } = {}) {
        super()
        this.name = name
        this.check = check
        this.child = child
        this.urgent = urgent
    }

    tick() {
        const reason = this.check()
        if (reason) {
            this.child?.halt()
            this.forget()
            if (this.urgent) emergency = true
            log_failure(this.name, reason)
            return Status.FAILURE
        }
        const status = tick_child(this)
        if (status !== Status.RUNNING) this.forget()
        return status
    }

    /** The child ended or was stopped: forget what this run was tracking. */
    forget() {}

    halt() {
        this.forget()
        this.child?.halt()
    }
}

/**
 * Fails its child when the progress (progress.set) hasn't changed for `ms`: it's stuck.
 * Only once some progress was set: work that never sets any isn't watched.
 */
class Watchdog extends Guard {
    started = null
    /** runner.time() of its last tick: a gap means it wasn't ticked (the work was suspended). */
    last_tick = null

    constructor(ms = 5 * 60_000, child) {
        super("Watchdog", () => {
            const now = runner.time()
            // not ticked for a while (suspended: eating, rejoining): that time isn't being stuck
            if (this.started === null || (this.last_tick !== null && now - this.last_tick > SUSPENDED_MS)) this.started = now
            this.last_tick = now
            const changed = progress.last_change()
            if (changed === null) return null
            const last = Math.max(this.started, changed)
            if (now - last <= resolve(ms)) return null
            const at = progress.summary()
            return `no progress for ${Math.round((now - last) / 1000)}s${at ? `, stuck at ${at}` : ""}`
        }, child)
    }

    forget() {
        this.started = null
        this.last_tick = null
    }
}

/** Fails its child when health drops below `min` (of 20), or the player is dead. */
class Healthy extends Guard {
    constructor(min = 14, child) {
        super("Health", () => {
            const player = Player.getPlayer()
            if (!player) return null // not joined: StayJoined deals with that
            const health = player.getHealth()
            if (!player.isAlive() || health <= 0) return "died"
            if (health < resolve(min)) return `low health (${Math.ceil(health)}/${Math.round(player.getMaxHealth())})`
            return null
        }, child, { urgent: true })
    }
}

/**
 * Fails its child when the player drops more than `below` blocks under the height it had when the
 * child started: it fell off what it was building.
 */
class NoFall extends Guard {
    start_y = null

    constructor(below = 0.5, child) {
        super("NoFall", () => {
            const player = Player.getPlayer()
            if (!player) return null
            const y = player.getPos().y
            if (this.start_y === null) this.start_y = y
            return y < this.start_y - resolve(below) ? `fell from y ${Math.floor(this.start_y)} to ${Math.floor(y)}` : null
        }, child)
    }

    forget() {
        this.start_y = null
    }
}

runner.cleanups.push(reset)

module.exports = {
    failed,
    reset,
    in_emergency,
    missing,
    describe,
    coordinates,
    Needs,
    Guard,
    Watchdog,
    Healthy,
    NoFall,
}
