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
 *   new mining.Chop(pos, { axe })                       chop the first block on the ray to pos (one log's time)
 *   new mining.MoveMine(pos, { tool })                  walk into the block next to it, chopping what's in the way
 *   new mining.Down(y, { axe, at })                     mine the pillar it stands on down to y
 *   new mining.Sweep(hoe, { pitches })                  the hoe held, attack held, turning round: the leaves go
 *   mining.aimed(target, child)                         child, looking at target
 *
 * Clearing rays of logs with pick-block (Clear, ClearAll) is in lib/pick.js.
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
 * Ticks to break `count` blocks with the held tool and the player's current effects:
 * ceil(((time per block + margin_each) * count + margin) / TICK_MS), the margins in ms.
 * @param {number} count
 * With next = false the last block's delay before the next one is left out (see Clear).
 * @param {{ hardness?: number, correct_tool?: boolean, margin_each?: number, margin?: number, next?: boolean }} [options]
 */
function time(count, { hardness: block_hardness = hardness.LOG, correct_tool = true, margin_each = 75, margin = 250, next = true } = {}) {
    const player = Player.getPlayer()
    const per_block = TICK_MS * ticks(player.getMainHand(), block_hardness, {
        correct_tool,
        haste: effect_amplifier(player, "minecraft:haste"),
        fatigue: effect_amplifier(player, "minecraft:mining_fatigue"),
    })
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
 * How many client ticks longer than it needs a chop (Chop) holds attack.
 *
 * Counted in client ticks, not ms: mining progresses once per client tick, so a client running
 * below 20 ticks a second needs more ms for the same log, and a timer in ms falls short.
 *
 * A chop can't see when mining really starts: after breaking a block, vanilla waits BREAK_DELAY
 * ticks before the next one starts, and a chop that follows another right away (pick.ClearAll) starts
 * inside that wait. So it holds attack for the whole wait, one log and this margin. That costs no
 * safety: the log breaks, then the same wait comes again before the next block on the ray is
 * touched, so that block gets at most this margin (and the tick before attack is applied). Keep
 * that below the fastest break of what may be behind (planks with a plain diamond axe: 8 ticks;
 * a glass pane: 9; leaves are instant whatever). Lower is faster, but under lag a log may be
 * left standing (it's sampled again, so it costs a round, not the log).
 */
const CHOP_MARGIN_TICKS = 1

/**
 * `child`, looking at `target`: the frame every aimed mining step runs in. Standing somewhere
 * (move.Steer) or sneaking (input.Hold(SNEAK)) is up to the caller, wrapped around it.
 */
function aimed(target, child) {
    return new look.At(target, child)
}

/**
 * Chops the first block on the ray to `target` (aimed at it, attack held, `axe` in hotbar slot 0)
 * without touching the block behind it: vanilla's wait after a break, one log's time and
 * CHOP_MARGIN_TICKS, counted in client ticks, so the block behind gets at most that margin (see
 * CHOP_MARGIN_TICKS). It doesn't know whether the block broke (a reinforced one comes back):
 * sample again to find out (pick.ClearAll). Standing still or sneaking: wrap it (move.Steer,
 * input.Hold(SNEAK)).
 *
 *   new mining.Chop(pos, { axe: item.tools.axe })
 */
class Chop extends ActionNode {
    constructor(target, { axe }) {
        super()
        this.target = target
        this.axe = axe
    }

    *run() {
        const target = vec.from(resolve(this.target))
        const hold = new ActionNode(function* chop() {
            // worked out now: the axe is held. The wait left from a block broken just before
            // (log_time counts it), the log, the margin, and the tick before attack is applied
            const chop_ticks = log_time(1, { margin_each: 0, margin: 0 }) + CHOP_MARGIN_TICKS + 1
            const start_tick = wait.client_ticks() // mining goes by client ticks (see CHOP_MARGIN_TICKS)
            while (wait.client_ticks() - start_tick < chop_ticks) yield
        })
        // the crosshair onto the aim before attacking: sooner, it hits what it was on before
        return yield* run_node(aimed(target, new inventory.Holding(this.axe, 0, new SequenceNode(
            new wait.Ticks(look.AIM_TICKS),
            new input.Hold(ATTACK, hold),
        ))))
    }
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
        const per_block_ticks = has_axe ? 80 : 200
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
    Chop,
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
