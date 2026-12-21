/*
 * Mining, blind: how long it takes, and nodes that hold attack for just that long.
 *
 * How long mining takes with the tool in hand, worked out with vanilla's formula: the tool's
 * material, Efficiency, Haste, Mining Fatigue and the block's hardness.
 * result = (time per block + margin_each) * count + margin, in ms, rounded up to whole ticks.
 * The margins (ms) cover lag, and what the bot can't see: off the ground or underwater, mining
 * is 5x slower.
 *
 *   mining.log_time(5)                                  ticks to chop 5 logs
 *   mining.time(5, { hardness: mining.hardness.STONE }) ticks to mine 5 stone
 *   mining.time(5, { hardness: 2, correct_tool: false }) the held item isn't the right tool
 *   new wait.Ticks(() => mining.log_time(5))            worked out when the wait starts
 *
 * Nodes:
 *   new mining.Mine(pos, { tool, ticks })               mine the first block on the ray to pos for that long
 *   new mining.MineTimed(pos, { tool, min, max, go_on }) mine along the ray while each block breaks in min-max ticks (/cti)
 *   new mining.MoveMine(pos, { tool })                  walk into the block next to it, chopping what's in the way
 *   new mining.Down(y, { axe, at })                     mine the pillar it stands on down to y
 *   new mining.Sweep(hoe, { pitches })                  the hoe held, attack held, turning round: the leaves go
 *   mining.aimed(target, child)                         child, looking at target
 *   mining.settled(target, child)                       the same, once the crosshair followed
 *
 *   mining.block_ticks(hardness)                        ticks to break one block with the held tool
 *   mining.chop_ticks()                                 ticks for Mine to chop one log and nothing behind it
 *
 * Clearing rays of a block with pick-block (Clear, ClearAll) is in lib/pick.js.
 */

const TICK_MS = wait.TICK_MS

/** Ticks vanilla waits between breaking one block and starting the next while attack is held. */
const BREAK_DELAY = 5

/** Mining speed per tool material, for the right tool. Anything else mines at 1. */
const MATERIAL_SPEED = Object.freeze({
    wooden: 2,
    stone: 4,
    iron: 6,
    diamond: 8,
    netherite: 9,
    golden: 12,
})

/** Block hardness. */
const hardness = Object.freeze({
    LOG: 2,
    PLANKS: 2,
    STONE: 1.5,
    COBBLESTONE: 2,
    DEEPSLATE: 3,
    DIRT: 0.5,
    LEAVES: 0.2,
})

/** The tool material of a stack ("diamond" for a diamond axe), or null when it isn't a tool. */
function material_of(stack) {
    if (!stack || stack.isEmpty() || /_sword$/.test(String(stack.getItemId()))) return null
    return item.material(stack)
}

/** Amplifier (0 = level I) of a status effect on the player, or -1 when they don't have it. */
function effect_amplifier(player, id) {
    for (const effect of player.getStatusEffects()) {
        if (effect.getId() === id) return effect.getStrength()
    }
    return -1
}

/**
 * Ticks to break one block with `stack`, including the delay before the next one.
 * @param {number} block_hardness
 * @param {{ correct_tool?: boolean, haste?: number, fatigue?: number, next?: boolean }} [options]
 *   correct_tool: whether `stack` is the right tool for the block (default true);
 *   haste / fatigue: effect amplifiers (0 = level I, -1 = none);
 *   next: include the delay before the next block (default true)
 */
function ticks(stack, block_hardness, { correct_tool = true, haste = -1, fatigue = -1, next = true } = {}) {
    if (block_hardness <= 0) return 0

    const material = correct_tool ? material_of(stack) : null
    let speed = material ? MATERIAL_SPEED[material] : 1

    if (speed > 1) {
        const enchantment = stack.getEnchantment("minecraft:efficiency")
        const level = enchantment ? enchantment.getLevel() : 0
        if (level > 0) speed += level * level + 1
    }
    if (haste >= 0) speed *= 1 + 0.2 * (haste + 1)
    if (fatigue >= 0) speed *= [0.3, 0.09, 0.0027, 0.00081][Math.min(fatigue, 3)]

    const damage = speed / block_hardness / 30
    if (damage >= 1) return 0 // instant, and no delay after
    return Math.ceil(1 / damage) + (next ? BREAK_DELAY : 0)
}

/**
 * Ticks to break a block of `block_hardness` with `stack` and the player's effects now, and the
 * wait after it (0: instant, and no wait: a block a tick).
 */
function break_ticks(stack, block_hardness, correct_tool = true) {
    const player = Player.getPlayer()
    return ticks(stack, block_hardness, {
        correct_tool,
        haste: effect_amplifier(player, "minecraft:haste"),
        fatigue: effect_amplifier(player, "minecraft:mining_fatigue"),
    })
}

/**
 * Ticks to break `count` blocks with the held tool and the player's current effects:
 * ceil(((time per block + margin_each) * count + margin) / TICK_MS), the margins in ms.
 * @param {number} count
 * With next = false the last block's delay before the next one is left out (see Clear).
 * @param {{ hardness?: number, correct_tool?: boolean, margin_each?: number, margin?: number, next?: boolean }} [options]
 */
function time(count, { hardness: block_hardness = hardness.LOG, correct_tool = true, margin_each = 75, margin = 250, next = true } = {}) {
    const per_block = TICK_MS * block_ticks(block_hardness, correct_tool)
    const last_delay = next ? 0 : TICK_MS * BREAK_DELAY // ticks() counted it; mid-way it's still due
    const ms = (per_block + margin_each) * count + margin - (per_block > 0 ? last_delay : 0)
    return Math.ceil(ms / TICK_MS)
}

/**
 * Ticks to chop `logs` logs with the held tool (see time).
 * @param {number} logs
 * @param {{ correct_tool?: boolean, margin_each?: number, margin?: number }} [options]
 */
function log_time(logs, options = {}) {
    return time(logs, { ...options, hardness: hardness.LOG })
}

/**
 * How many client ticks longer than one log a chop (chop_ticks) holds attack.
 *
 * A chop can't see when mining really starts: after a break, vanilla waits BREAK_DELAY ticks
 * before the next block starts, and a chop right after another starts inside that wait. So it
 * holds for the wait, the log and this margin; the block behind gets at most the margin. Keep it
 * below the fastest break of what may be behind (planks with a plain diamond axe: 8 ticks).
 */
const CHOP_MARGIN_TICKS = 1

/** Ticks to break one block of `block_hardness` with the held tool and the effects now, with the wait after it. */
function block_ticks(block_hardness = hardness.LOG, correct_tool = true) {
    return break_ticks(Player.getPlayer().getMainHand(), block_hardness, correct_tool)
}

/** Ticks to chop the first log on a ray with the held tool and nothing behind it (see CHOP_MARGIN_TICKS). */
function chop_ticks() {
    return block_ticks(hardness.LOG) + CHOP_MARGIN_TICKS
}

/**
 * `child`, looking at `target`: the frame every aimed mining step runs in. Standing somewhere
 * (move.Steer) or sneaking (input.Hold(SNEAK)) is up to the caller, wrapped around it.
 */
function aimed(target, child) {
    return new look.At(target, child)
}

/** `child` aimed at `target`, once the crosshair followed: sooner, it acts on what it was on before. */
function settled(target, child) {
    return aimed(target, new SequenceNode(new wait.Ticks(look.AIM_TICKS), child))
}

/** `child` with `tool` held in hotbar `slot` and attack held, aimed at `target`. */
function attacking(target, tool, slot, child) {
    return settled(target, new inventory.Holding(tool, slot, new input.Hold(ATTACK, child)))
}

/** Waits `ticks` client ticks (mining goes by client ticks, not ms: a slow client mines slower). */
function* client_ticks(ticks) {
    const start = wait.client_ticks()
    while (wait.client_ticks() - start < ticks) yield
}

/**
 * Mines what's first on the ray to `target` for `ticks` client ticks (a number or a function,
 * worked out once `tool` is held in hotbar `slot`), and the tick before attack is applied. It
 * doesn't know whether the block broke: sample to find out (pick.ClearAll).
 *
 *   new mining.Mine(pos, { tool: item.tools.axe, ticks: mining.chop_ticks })
 */
class Mine extends ActionNode {
    constructor(target, { tool, slot = 0, ticks }) {
        super()
        this.target = target
        this.tool = tool
        this.slot = slot
        this.ticks = ticks
    }

    *run() {
        const ticks = this.ticks
        return yield* run_node(attacking(vec.from(resolve(this.target)), this.tool, this.slot, new ActionNode(function* mine() {
            yield* client_ticks(resolve(ticks) + 1)
        })))
    }
}

/** How long one MineTimed may hold attack at most (lag, or blocks without end). */
const MINE_TIMED_MAX_TICKS = 400
/** How far the crosshair is read off CivMC (block reach is 4.5, from the eyes). */
const REACH = 5
/** How far a block's middle may be from a ray and still be on it (half a block's diagonal, and some). */
const RAY_HALF_WIDTH = 0.9

/**
 * The blocks attack starts on, as { pos, ms }: from /cti on CivMC; elsewhere the block in the
 * crosshair, a world read allowed only off CivMC, for testing (see CLAUDE.md).
 */
function block_hits() {
    if (!world.on_civmc()) {
        return {
            take: () => {
                const hit = Player.rayTraceBlock(REACH, false)
                return hit ? [{ pos: vec.from(hit).floor(), ms: Time.time() }] : []
            },
            stop: () => {},
        }
    }
    const queued = []
    const stop = citadel.listen_hits(pos => queued.push({ pos, ms: Time.time() }))
    return { take: () => queued.splice(0), stop }
}

/** Whether a block lies on the ray from `eye` through `target`, ahead of the eye. */
function ray_through(eye, target) {
    const along = target.sub(eye).normalize()
    return (pos) => {
        const middle = pos.add(vec(0.5, 0.5, 0.5))
        const t = middle.sub(eye).dot(along)
        return t > 0 && middle.distance(eye.add(along.scale(t))) <= RAY_HALF_WIDTH
    }
}

/**
 * Mines along the ray to `target` while each block breaks in `min` to `max` ticks: `tool` in
 * hotbar `slot`, attack held. /cti names each block attack starts on, so a new name means the one
 * before broke. Hits off the ray are ignored: late replies to what was hit before (e.g. the
 * ground, walking in). It stops when a block breaks faster than `min` (not what it's for), none
 * breaks within `max` (the first one `first_grace` more: the wait left from the last break is
 * still due), or at a block for which `go_on(pos)` returns false (e.g. above the trunk).
 * `min` and `max` are ticks, or functions worked out once the tool is held. `mined` is how
 * many blocks it hit.
 *
 *   new mining.MineTimed(pos, { tool: item.tools.axe, min: 6, max: 20, go_on: pos => pos.y < top })
 */
class MineTimed extends ActionNode {
    mined = 0

    constructor(target, { tool, slot = 0, min = 0, max = 20, first_grace = 10, go_on = null }) {
        super()
        this.target = target
        this.tool = tool
        this.slot = slot
        this.min = min
        this.max = max
        this.first_grace = first_grace
        this.go_on = go_on
    }

    *run() {
        yield* run_node(new citadel.Info(true))
        const target = vec.from(resolve(this.target))
        this.started = false
        const status = yield* run_node(attacking(target, this.tool, this.slot, new ActionNode(() => this.mine(target))))
        if (!this.started) debug_report([`MineTimed towards ${target}: never got to mining (tool ${this.tool}: ${status})`])
        return status
    }

    *mine(target) {
        this.started = true
        const min = resolve(this.min)
        const max = resolve(this.max)
        const eye = vec.from(Player.getPlayer().getEyePos())
        const on_ray = ray_through(eye, target)
        const hits = block_hits()

        const start = wait.client_ticks()
        const start_ms = Time.time()
        let last = null // the block attack is on: { pos, ms }
        let deadline = start + max + this.first_grace
        this.mined = 0
        const report = [`MineTimed towards ${target} from eye ${fixed(eye)}, player ${fixed(vec.player())}:`
            + ` min ${min.toFixed(2)}t, max ${max.toFixed(2)}t, first_grace ${this.first_grace}t`]
        let reason = null
        try {
            while (wait.client_ticks() - start < MINE_TIMED_MAX_TICKS) {
                for (const { pos, ms } of hits.take()) {
                    const at = `+${wait.client_ticks() - start}t (${ms - start_ms} ms) ${pos}`
                    if (last && pos.equals(last.pos)) {
                        report.push(`${at}: the same block again, ignored`)
                        continue
                    }
                    if (!on_ray(pos)) {
                        report.push(`${at}: off the ray, ignored`)
                        continue
                    }
                    if (this.go_on && !this.go_on(pos)) return void (reason = `${at}: go_on said stop`)
                    const gap = last && (ms - last.ms) / TICK_MS
                    if (last && gap < min) return void (reason = `${at}: broke in ${gap.toFixed(2)}t, under min`)
                    last = { pos, ms }
                    this.mined++
                    deadline = wait.client_ticks() + max + (this.mined === 1 ? this.first_grace : 0)
                    report.push(`${at}: block ${this.mined}${gap === null ? "" : `, after ${gap.toFixed(2)}t`}, deadline +${deadline - start}t`)
                }
                if (wait.client_ticks() >= deadline) {
                    return void (reason = `+${wait.client_ticks() - start}t: nothing new by the deadline +${deadline - start}t`)
                }
                yield
            }
            reason = `+${wait.client_ticks() - start}t: still mining after ${MINE_TIMED_MAX_TICKS}t`
            throw new Error(`Still mining towards ${target} after ${MINE_TIMED_MAX_TICKS} ticks`)
        } finally {
            hits.stop()
            report.push(`stopped: ${reason ?? `+${wait.client_ticks() - start}t: interrupted or failed`}; ${this.mined} mined`)
            debug_report(report)
        }
    }
}

/** How many MineTimed reports the clipboard keeps, newest first. */
const REPORTS_KEPT = 10
const reports = []

/** With debug on: the stop reason in chat, and the whole report on the clipboard (with the last few before it). */
function debug_report(lines) {
    if (!config.get("debug")) return
    logger.debug(lines[lines.length - 1])
    reports.unshift(`[${new Date().toISOString()}] ${lines.join("\n  ")}`)
    reports.length = Math.min(reports.length, REPORTS_KEPT)
    Client.setClipboard(reports.join("\n\n"))
}

/** A position with 2 decimals, for reports. */
function fixed(pos) {
    return `(${pos.x.toFixed(2)}, ${pos.y.toFixed(2)}, ${pos.z.toFixed(2)})`
}

/**
 * Walks into the block next to it at `target` (a position or a function, worked out when it
 * starts), chopping whatever is in the way: `tool` held in hotbar `slot`, attack held, aimed at
 * the seam between the target's feet and head levels (so one aim takes both blocks: the nearer
 * first, then the ray goes on into the other), until it stands in the middle of it.
 *
 * Blind: it doesn't ask what's there, it just walks in. Fails when it gets no further for
 * `stuck_ticks` (default: two logs' time with the tool, plus a second), e.g. a block the tool
 * can't break.
 *
 *   new mining.MoveMine(vec.player().add(vec(1, 0, 0)), { tool: item.tools.axe })
 *
 * @param {any} target
 * @param {{ tool?: any, slot?: number, stuck_ticks?: number | null }} [options]
 */
class MoveMine extends ActionNode {
    constructor(target, { tool = item.tools.axe, slot = 0, stuck_ticks = null } = {}) {
        super()
        this.target = target
        this.tool = tool
        this.slot = slot
        this.stuck_ticks = stuck_ticks
    }

    *run() {
        const target = vec.from(resolve(this.target)).center()
        // the tool in hand first: the stuck time is worked out with it
        if ((yield* run_node(new inventory.MoveTo(this.tool, this.slot, { select: true }))) === Status.FAILURE) {
            return Status.FAILURE
        }
        const stuck_ticks = this.stuck_ticks ?? log_time(2, { margin: 1000 })
        return yield* run_node(new NestNode(
            new inventory.Holding(this.tool, this.slot),
            new look.At(target.add(vec(0, 1, 0))), // the seam between its feet and head level
            new input.Hold(ATTACK),
            new move.To(target, { stuck_ticks }),
        ))
    }
}

/**
 * Mines the pillar it stands on (looking down, attack held, standing at `at`: a position or a
 * function, default where it starts) until its feet are at `y`; SUCCESS right away when they
 * are. With the axe if there is one (without, by hand: slow, but it still gets down). Throws when
 * a block takes too long (not a log, or something below it can't break).
 */
class Down extends ActionNode {
    constructor(y, { axe = item.tools.axe, at = null } = {}) {
        super()
        this.y = y
        this.axe = axe
        this.at = at
    }

    *run() {
        const y = resolve(this.y)
        const feet = vec.feet_y
        if (feet() <= y) return
        const at = vec.resolved(this.at) ?? vec.player().center()

        // the axe held (Holding: a broken one is swapped for the next); none: by hand, slower
        const has_axe = inventory.count(this.axe) > 0
        const per_block_ticks = has_axe ? 240 : 600
        const dig = new ActionNode(function* dig_down() {
            yield* Down.dig(y, at, per_block_ticks)
        })
        return yield* run_node(has_axe ? new inventory.Holding(this.axe, 0, dig) : dig)
    }

    /** Mines down to `y`, standing at `at`, with what's held. */
    static *dig(y, at, per_block_ticks) {
        const feet = vec.feet_y
        let last_y = feet()
        let since = runner.ticks()
        while (feet() > y) {
            if (feet() !== last_y) {
                last_y = feet()
                since = runner.ticks()
            } else if (runner.ticks() - since > per_block_ticks) {
                throw new Error(`Couldn't get down from ${vec.player().floor()}`)
            }
            move.steer(at)
            look.want({ yaw: 0, pitch: 90 })
            input.want(ATTACK)
            yield
        }
        yield* wait.ticks(3) // land
    }
}

/**
 * Sweeps the leaves in reach: the hoe held (hotbar `slot`), attack held, the camera turning round
 * at `spin` degrees a second, once for each pitch in `pitches`, in order. A hoe breaks leaves
 * instantly and barely dents logs, so only leaves go. Timed by the clock, not by ticks, so lag
 * doesn't make it skip leaves. With `origin` (a position or a function) it keeps standing there.
 * Throws when there's no hoe.
 *
 *   new mining.Sweep(item.tools.hoe, { origin, pitches: [-20, -40, -60, -80] })   the leaves above
 */
class Sweep extends ActionNode {
    constructor(hoe, { origin = null, pitches = [20, 0, -20, -40, -60, -80], spin = 360, slot = 2 } = {}) {
        super()
        this.hoe = hoe
        this.origin = origin
        this.pitches = pitches
        this.spin = spin
        this.slot = slot
    }

    *run() {
        const origin = vec.resolved(this.origin)
        if (inventory.count(this.hoe) === 0) throw new Error(`No ${this.hoe}`)
        const node = this
        // the hoe held with Holding: one that breaks mid-sweep is swapped for the next
        return yield* run_node(new inventory.Holding(this.hoe, this.slot, new ActionNode(function* sweep() {
            yield* node.spin_round(origin)
        })))
    }

    /** Turns round once per pitch, attack held, with what's held. */
    *spin_round(origin) {
        for (const pitch of resolve(this.pitches)) {
            const start = runner.time()
            let yaw
            while ((yaw = (runner.time() - start) / 1000 * this.spin) < 360) {
                if (origin) move.steer(origin)
                look.want({ yaw, pitch })
                input.want(ATTACK)
                yield
            }
        }
    }
}

module.exports = {
    aimed,
    settled,
    Mine,
    MineTimed,
    block_ticks,
    chop_ticks,
    Sweep,
    MoveMine,
    Down,
    BREAK_DELAY,
    MATERIAL_SPEED,
    hardness,
    material_of,
    ticks,
    time,
    log_time,
}
