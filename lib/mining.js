/*
 * How long mining takes with the tool in hand, worked out with vanilla's formula: the tool's
 * material, Efficiency, Haste, Mining Fatigue and the block's hardness.
 *
 *   mining.log_time(5)                                  ms to chop 5 logs
 *   mining.time(5, { hardness: mining.hardness.STONE }) ms to mine 5 stone
 *   mining.time(5, { hardness: 2, correct_tool: false }) the held item isn't the right tool
 *   new wait.Millis(() => mining.log_time(5))           worked out when the wait starts
 *   new mining.Clear(pos, { log, axe })                 chop every log on the ray to pos (pick-block)
 *   new mining.CarryLog(log)                            wait a moment for a log to sample with, or fail
 *   new mining.Down(y, { axe, at })                     mine the pillar it stands on down to y
 *
 * result = (time per block + margin_each) * count + margin. The margins cover lag, and what the
 * bot can't see: off the ground or underwater, mining is 5x slower.
 */

const TICK_MS = 50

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
 * @param {{ correct_tool?: boolean, haste?: number, fatigue?: number }} [options]
 *   correct_tool: whether `stack` is the right tool for the block (default true);
 *   haste / fatigue: effect amplifiers (0 = level I, -1 = none)
 */
function ticks(stack, block_hardness, { correct_tool = true, haste = -1, fatigue = -1 } = {}) {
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
    return Math.ceil(1 / damage) + BREAK_DELAY
}

/**
 * Milliseconds to break `count` blocks with the held tool and the player's current effects:
 * (time per block + margin_each) * count + margin.
 * @param {number} count
 * @param {{ hardness?: number, correct_tool?: boolean, margin_each?: number, margin?: number }} [options]
 */
function time(count, { hardness: block_hardness = hardness.LOG, correct_tool = true, margin_each = 75, margin = 250 } = {}) {
    const player = Player.getPlayer()
    const per_block = TICK_MS * ticks(player.getMainHand(), block_hardness, {
        correct_tool,
        haste: effect_amplifier(player, "minecraft:haste"),
        fatigue: effect_amplifier(player, "minecraft:mining_fatigue"),
    })
    return (per_block + margin_each) * count + margin
}

/**
 * Milliseconds to chop `logs` logs with the held tool (see time).
 * @param {number} logs
 * @param {{ correct_tool?: boolean, margin_each?: number, margin?: number }} [options]
 */
function log_time(logs, options = {}) {
    return time(logs, { ...options, hardness: hardness.LOG })
}

/**
 * How long a hoe hit lasts. A hoe breaks a leaf instantly, and while attack stays held, the next
 * leaf on the ray each game tick: so this is enough ticks for every leaf in reach (a ray can pass
 * several before the log it's after). A hit of a tick or two cleared only the first leaf or two,
 * and pick-block then saw a leaf where a log was behind it. It stops at a log (a hoe barely dents one).
 */
const HOE_MS = 6 * TICK_MS

/**
 * Clears a ray of logs, blind: looks at `target` and asks pick-block whether the first block on
 * that ray is a `log`; if so, chops it with the axe and asks again, until it isn't.
 *
 * A yes only means "a log somewhere on this ray", maybe a closer one than `target` (under lag
 * often one that came back): whichever it is, it gets chopped. The only thing this concludes is
 * "no log left on this ray, up to `target`". `found` is how many logs it chopped.
 *
 *   new mining.Clear(pos, { log: item("dark_oak_log"), axe: item.tools.axe })
 *   new mining.Clear(pos, { log, axe, hoe: item.tools.hoe })   hoe hit first: clears the leaves in front
 *
 * The axe is held in hotbar slot 0, the hoe in slot 2. Pick-block only knows logs that are in
 * the inventory: with none carried it fails rather than conclude the ray is empty (see CarryLog).
 * With `origin`, it keeps standing there (move.Steer); with `sneak`, sneaking.
 * Fails when there's still a log after `max` chops (something it can't break).
 *
 * @param {any} target a position, or a function giving one (worked out when it starts)
 * @param {{ log: any, axe: any, hoe?: any, origin?: any, sneak?: boolean, max?: number, pick_ms?: number }} options
 */
class Clear extends ActionNode {
    found = 0

    constructor(target, { log, axe, hoe = null, origin = null, sneak = false, max = 10, pick_ms = 300 }) {
        super()
        this.target = target
        this.log = log
        this.axe = axe
        this.hoe = hoe
        this.origin = origin
        this.sneak = sneak
        this.max = max
        this.pick_ms = pick_ms
    }

    *run() {
        this.found = 0
        const target = vec.from(resolve(this.target))
        const origin = this.origin === null ? null : vec.from(resolve(this.origin))

        /** `child`, while standing at the origin, looking at the target (and sneaking). */
        const aimed = (child) => new NestNode(
            origin && new move.Steer(origin),
            new look.At(target),
            this.sneak ? new input.Hold(SNEAK) : null,
            child,
        )
        const hit = (tool, slot, ms) => aimed(new inventory.Holding(tool, slot, new input.Hold(ATTACK, new wait.Millis(ms))))

        const clear_leaf = this.hoe && hit(this.hoe, 2, HOE_MS)
        const chop = hit(this.axe, 0, () => log_time(1, { margin: 50 }))
        // pick-block can't tell while a log is held: hold the axe first (not with inventory.Holding
        // around Picks, which would select the axe again before Picks sees what was picked)
        const hold_axe = new inventory.MoveTo(this.axe, 0, { select: true })
        const picks = aimed(new inventory.Picks(this.log, { wait_ms: this.pick_ms }))

        for (;;) {
            if (clear_leaf && (yield* run_node(clear_leaf)) === Status.FAILURE) return Status.FAILURE
            if ((yield* run_node(hold_axe)) === Status.FAILURE) return Status.FAILURE
            // none carried: pick-block can't tell, so this can't say the ray is empty
            if (inventory.count(this.log) === 0) throw new Error(`No ${this.log} to sample with (pick-block needs one)`)
            if ((yield* run_node(picks)) !== Status.SUCCESS) return Status.SUCCESS // no log on this ray
            if (this.found >= this.max) throw new Error(`Still a log towards ${target} after ${this.max} chops`)
            if ((yield* run_node(chop)) === Status.FAILURE) return Status.FAILURE
            this.found++
        }
    }
}

/**
 * Makes sure a `log` is carried, for pick-block to sample with: SUCCESS when there is one,
 * waiting up to `wait_ms` for logs just mined to be picked up; throws when none came.
 */
class CarryLog extends ActionNode {
    constructor(log, { wait_ms = 500 } = {}) {
        super()
        this.log = log
        this.wait_ms = wait_ms
    }

    *run() {
        const until = runner.time() + this.wait_ms
        while (inventory.count(this.log) === 0) {
            if (runner.time() >= until) throw new Error(`No ${this.log} to sample with (pick-block needs one)`)
            yield
        }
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
        const feet = () => Math.floor(vec.player().y + 0.01)
        if (feet() <= y) return
        const at = vec.from(resolve(this.at) ?? vec.player().center())

        const has_axe = (yield* run_node(new inventory.MoveTo(this.axe, 0, { select: true }))) === Status.SUCCESS
        const per_block_ms = has_axe ? 4000 : 10000
        let last_y = feet()
        let since = runner.time()
        while (feet() > y) {
            if (feet() !== last_y) {
                last_y = feet()
                since = runner.time()
            } else if (runner.time() - since > per_block_ms) {
                throw new Error(`Couldn't get down from ${vec.player().floor()}`)
            }
            move.steer(at)
            look.want({ yaw: 0, pitch: 90 })
            input.want(ATTACK)
            yield
        }
        yield* run_node(new wait.Millis(250)) // land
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
        const origin = this.origin === null ? null : vec.from(resolve(this.origin))
        if ((yield* run_node(new inventory.MoveTo(this.hoe, this.slot, { select: true }))) === Status.FAILURE) {
            throw new Error(`No ${this.hoe}`)
        }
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
    HOE_MS,
    Sweep,
    Clear,
    CarryLog,
    Down,
    TICK_MS,
    BREAK_DELAY,
    MATERIAL_SPEED,
    hardness,
    material_of,
    ticks,
    time,
    log_time,
}
