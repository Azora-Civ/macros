/*
 * How long mining takes with the tool in hand, worked out with vanilla's formula: the tool's
 * material, Efficiency, Haste, Mining Fatigue and the block's hardness.
 *
 *   mining.log_time(5)                                  ms to chop 5 logs
 *   mining.time(5, { hardness: mining.hardness.STONE }) ms to mine 5 stone
 *   mining.time(5, { hardness: 2, correct_tool: false }) the held item isn't the right tool
 *   new wait.Millis(() => mining.log_time(5))           worked out when the wait starts
 *   new mining.Clear(pos, { log, axe })                 chop every log on the ray to pos (pick-block)
 *   new mining.Chop(pos, { axe })                       chop the first block on that ray until it's gone (/cti)
 *   new mining.Chop(pos, { axe, skip })                 ... unless skip(block, pos) says that block isn't one to chop
 *   mining.touching(pos)                                the blocks a point is in or on (two on a face)
 *   new mining.ClearAll([pos, ...], { log, axe })       like Clear for many rays: sample all, then mine the hits, repeat
 *   new mining.MoveMine(pos, { tool })                  walk into the block next to it, chopping what's in the way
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
 * Milliseconds to break `count` blocks with the held tool and the player's current effects:
 * (time per block + margin_each) * count + margin.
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
    return (per_block + margin_each) * count + margin - (per_block > 0 ? last_delay : 0)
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
 * How many client ticks longer than it needs a chop (Chop, without /cti replies) holds attack.
 *
 * Counted in client ticks, not ms: mining progresses once per client tick, so a client running
 * below 20 ticks a second needs more ms for the same log, and a timer in ms falls short.
 *
 * A chop can't see when mining really starts: after breaking a block, vanilla waits BREAK_DELAY
 * ticks before the next one starts, and a chop that follows another right away (ClearAll) starts
 * inside that wait. So it holds attack for the whole wait, one log and this margin. That costs no
 * safety: the log breaks, then the same wait comes again before the next block on the ray is
 * touched, so that block gets at most this margin (and the tick before attack is applied). Keep
 * that below the fastest break of what may be behind (planks with a plain diamond axe: 8 ticks;
 * a glass pane: 9; leaves are instant whatever).
 */
const CHOP_MARGIN_TICKS = 4

/**
 * Lag allowed between two /cti replies for the same reinforced block while it's being chopped
 * (on top of one break and the delay after it). Past that it's taken as broken.
 */
const CYCLE_MARGIN_MS = 200

/** How far Chop reads the block in the crosshair off CivMC (block reach is 4.5, from the eyes). */
const REACH = 5

/**
 * The block positions whose block contains the point `pos` (its faces and edges included): one
 * inside a block, two on a face between two, up to eight on a corner.
 *
 *   mining.touching(vec(10.5, 66, 3.5))      [(10, 65, 3), (10, 66, 3)]: the face between them
 */
function touching(pos) {
    const p = vec.from(pos)
    const EPS = 1e-6
    const range = (v) => {
        const f = Math.floor(v)
        return Math.abs(v - Math.round(v)) < EPS ? [Math.round(v) - 1, Math.round(v)] : [f]
    }
    const blocks = []
    for (const x of range(p.x)) for (const y of range(p.y)) for (const z of range(p.z)) blocks.push(vec(x, y, z))
    return blocks
}

/** Blocks Chop saw break, by "x,y,z" -> runner time: late /cti replies for them are ignored. */
const broken = new Map()
/** How long a broken block is remembered. */
const BROKEN_MEMORY_MS = 3000

/**
 * Chops the first block on the ray to `target` (aimed at it, attack held, `axe` in hotbar `slot`)
 * until it's gone, without touching the block behind it. Citadel's /cti tells (turned on first):
 * each time attack starts on a reinforced block, a reply names its position.
 *
 *   - reinforced: a break only takes a point of reinforcement off and the block comes back, so
 *     it keeps chopping as long as replies name that block, and stops as soon as one names
 *     another (it broke: the next block on the ray is being hit), or none comes for a break's
 *     time plus CYCLE_MARGIN_MS (it broke, and what's behind isn't reinforced)
 *   - no reply (not reinforced, or off CivMC): vanilla's wait after a break, one log's time and
 *     CHOP_MARGIN_TICKS, counted in client ticks, so the block behind gets at most that margin
 *     (see CHOP_MARGIN_TICKS)
 *
 * Replies for blocks off the ray, or for one it saw break a moment ago (late ones), are ignored.
 * With `origin` it keeps standing there; with `sneak`, sneaking. Throws after `timeout_ms`.
 *
 * With `skip(pos, target)`: once it knows which block it's hitting (`pos`, a block position), it
 * asks; true stops the chop right away (SUCCESS, `skipped` set). On CivMC it knows from the first
 * /cti reply on the ray (none: it never asks and chops as usual). Elsewhere it reads the block it
 * looks at from the world, before attacking: a world read, allowed only off CivMC, for testing.
 *
 *   new mining.Chop(pos, { axe: item.tools.axe })
 *   new mining.Chop(pos, { axe, skip: (pos, target) => !mining.touching(target).some(b => b.equals(pos)) })
 */
class Chop extends ActionNode {
    skipped = false

    constructor(target, { axe, slot = 0, origin = null, sneak = false, timeout_ms = 60_000, skip = null }) {
        super()
        this.target = target
        this.axe = axe
        this.slot = slot
        this.origin = origin
        this.sneak = sneak
        this.timeout_ms = timeout_ms
        this.skip = skip
    }

    *run() {
        yield* run_node(new citadel.Info(true)) // throws when it can't
        this.skipped = false

        const target = vec.from(resolve(this.target))
        const origin = this.origin === null ? null : vec.from(resolve(this.origin))
        const key = (pos) => `${pos.x},${pos.y},${pos.z}`

        // replies come in on the chat thread: queue them, handle them in the tick
        const replies = []
        const stop_listening = citadel.listen_hits(pos => replies.push(pos))

        /** Whether the ray from the eyes to the target passes through block `pos`. */
        const on_ray = (pos) => {
            const eye = vec.from(Player.getPlayer().getEyePos())
            const dir = target.sub(eye).normalize()
            const center = pos.add(vec(0.5, 0.5, 0.5))
            const t = center.sub(eye).dot(dir)
            return t > 0 && center.distance(eye.add(dir.scale(t))) <= 0.9 // half a block's diagonal, and some
        }
        const recently_broken = (pos) => runner.time() - (broken.get(key(pos)) ?? -Infinity) < BROKEN_MEMORY_MS

        const node = this
        const watch = new ActionNode(function* watch_cti() {
            // worked out now: the axe is held. The wait left from a block broken just before
            // (log_time counts it), the log, the margin, and the tick before attack is applied
            const chop_ticks = log_time(1, { margin_each: 0, margin: 0 }) / TICK_MS + CHOP_MARGIN_TICKS + 1
            const cycle_ms = log_time(1, { margin_each: 0, margin: 0 }) + CYCLE_MARGIN_MS
            const start = runner.time()
            const start_tick = wait.client_ticks() // mining goes by client ticks (see CHOP_MARGIN_TICKS)
            let until = 0 // with /cti replies: until when to go on (ms)
            let block = null
            try {
                while (wait.client_ticks() - start_tick < chop_ticks || runner.time() < until) {
                    if (runner.time() - start > node.timeout_ms) throw new Error(`${block ?? target} didn't break within ${node.timeout_ms} ms`)
                    for (const pos of replies.splice(0)) {
                        if (recently_broken(pos) || !on_ray(pos)) continue
                        if (block === null && node.skip?.(pos, target)) {
                            node.skipped = true
                            return // not one it should chop: let go before it breaks
                        }
                        block ??= pos
                        if (!pos.equals(block)) return // it broke: the next one on the ray is being hit
                        until = runner.time() + cycle_ms // still there: on
                    }
                    yield
                }
            } finally {
                if (block) broken.set(key(block), runner.time())
            }
        })

        // off CivMC (testing): the block in the crosshair, read from the world, asked about
        // before attacking. On CivMC, watch asks once a /cti reply names it
        const check_world = new ActionNode(() => {
            if (!node.skip || world.current_world() === world.CIVMC) return
            const hit = Player.rayTraceBlock(REACH, false)
            if (hit && node.skip(vec(hit.getX(), hit.getY(), hit.getZ()), target)) node.skipped = true
        })

        try {
            return yield* run_node(new NestNode(
                origin && new move.Steer(origin),
                new look.At(target),
                this.sneak ? new input.Hold(SNEAK) : null,
                // the crosshair onto the aim before attacking: sooner, it hits what it was on before
                new inventory.Holding(this.axe, this.slot, new SequenceNode(
                    new wait.Ticks(look.AIM_TICKS),
                    check_world,
                    new SelectorNode(new ConditionNode(() => node.skipped), new input.Hold(ATTACK, watch)),
                )),
            ))
        } finally {
            stop_listening()
        }
    }
}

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
        // until the log is gone (reinforced: /cti tells), never into the block behind it
        const chop = new Chop(target, { axe: this.axe, origin, sneak: this.sneak })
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
 * Clears many rays of logs at once, in rounds: first it samples every ray with pick-block, one
 * after the other with the axe in hand (no mining in between), then mines the ones that had a
 * log (mining.Chop), then samples just those again (and any it put off), until a round finds
 * none. Like Clear, a hit only says "a log somewhere on this ray", and a chop takes the first
 * block on it; it never concludes more than "no log left on these rays".
 *
 * Two rays can meet the same log: once one chop took it, a chop along the other would hit
 * whatever is behind. So in a round it mines only rays more than `shared_angle` degrees apart
 * from the ones it already mined; the others are put off to the next round and sampled again.
 *
 * Before sampling again it waits `recheck_ms` (default 400): a break the server refused shows as
 * the block disappearing and then coming back a moment later. Sampled too soon, the ray looks
 * empty and the log is left standing.
 *
 * With repeat = false the rays it mined aren't sampled again: one chop each, whatever is further
 * on them. Only rays it put off get another round (they haven't been mined yet).
 *
 * With `skip(pos, target)` (see Chop) a chop that finds a block it shouldn't touch lets go: that
 * ray counts as done and isn't sampled again.
 *
 *   new mining.ClearAll([pos1, pos2, ...], { log: item("dark_oak_log"), axe: item.tools.axe })
 *   new mining.ClearAll(targets, { log, axe, hoe: item.tools.hoe })   a hoe hit on each first (leaves)
 *   new mining.ClearAll(targets, { log, axe, hoe, hoe_ms: 100, hoe_once: true })   only before the first round
 *
 * With `hoe`, every round starts with a hit of `hoe_ms` (default HOE_MS) along each ray (hotbar
 * slot 2), so leaves in front don't answer the pick-block; with `hoe_once`, only the first round.
 *
 * Samples are taken holding a hotbar slot with neither the axe nor the log (an empty one if
 * any), each waiting up to `pick_ms` (default 200) for pick-block's answer. After sampling (when a
 * sample found a log) it holds such a slot for `settle_ms` (default 100), then the axe, then the
 * first chop, so the
 * server has settled the pick-blocks. `found` is how many logs it chopped, `counts[i]` how many on
 * ray i. Fails when the axe (or hoe) is missing; throws when a ray still has a log after `max`
 * chops, after `max_rounds` rounds, or when no log is carried to sample with (see CarryLog).
 *
 * @param {any} targets positions, or a function giving them (worked out when it starts)
 * @param {{ log: any, axe: any, hoe?: any, hoe_ms?: number, hoe_once?: boolean, origin?: any, sneak?: boolean, max?: number, max_rounds?: number, pick_ms?: number, settle_ms?: number, shared_angle?: number, repeat?: boolean, recheck_ms?: number, skip?: ((pos: any, target: any) => boolean) | null }} options
 */
class ClearAll extends ActionNode {
    found = 0
    /** @type {number[]} */
    counts = []

    constructor(targets, {
        log, axe, hoe = null, hoe_ms = HOE_MS, hoe_once = false, origin = null, sneak = false,
        max = 10, max_rounds = 20, pick_ms = 200, settle_ms = 100, shared_angle = 20,
        repeat = true, recheck_ms = 400, skip = null,
    }) {
        super()
        this.targets = targets
        this.log = log
        this.axe = axe
        this.hoe = hoe
        this.hoe_ms = hoe_ms
        this.hoe_once = hoe_once
        this.origin = origin
        this.sneak = sneak
        this.max = max
        this.max_rounds = max_rounds
        this.pick_ms = pick_ms
        this.settle_ms = settle_ms
        this.shared_angle = shared_angle
        this.repeat = repeat
        this.recheck_ms = recheck_ms
        this.skip = skip
    }

    *run() {
        const targets = resolve(this.targets).map(t => vec.from(t))
        const origin = this.origin === null ? null : vec.from(resolve(this.origin))
        this.found = 0
        this.counts = targets.map(() => 0)

        // debugging: where the time goes (ms and counts), printed when it ends
        const t = { hoe: 0, hoes: 0, hit: 0, hits: 0, miss: 0, misses: 0, chop: 0, chops: 0, skip: 0, skips: 0, wait: 0, rounds: 0 }
        const started = runner.time()
        let since = started
        /** Adds the time since the last lap to t[key] (and 1 to t[count]). */
        const lap = (key, count = null) => {
            const now = runner.time()
            t[key] += now - since
            if (count) t[count]++
            since = now
        }
        try {
            return yield* this.rounds(targets, origin, lap, t)
        } finally {
            if (config.get("debug")) {
                const s = (ms) => (ms / 1000).toFixed(1) + "s"
                const each = (ms, n) => n > 0 ? ` (${n}, ${Math.round(ms / n)}ms each)` : ""
                logger.info(`§7[bot] ClearAll ${s(runner.time() - started)} in ${t.rounds} rounds:`
                    + ` hits ${s(t.hit)}${each(t.hit, t.hits)}, misses ${s(t.miss)}${each(t.miss, t.misses)},`
                    + ` chops ${s(t.chop)}${each(t.chop, t.chops)}, skips ${s(t.skip)}${each(t.skip, t.skips)},`
                    + ` hoe ${s(t.hoe)}${each(t.hoe, t.hoes)}, waits ${s(t.wait)}`)
            }
        }
    }

    /** The rounds (see run); `lap(key, count)` books the time since the last lap, `t` the totals. */
    *rounds(targets, origin, lap, t) {
        /** `child`, while standing at the origin, looking at `target` (and sneaking). */
        const aimed = (target, child) => new NestNode(
            origin && new move.Steer(origin),
            new look.At(target),
            this.sneak ? new input.Hold(SNEAK) : null,
            child,
        )
        // sampling holds neither the axe nor the log (a hit selects the log: switched away again
        // after each); before mining, the same with a wait, then the axe (selected, no wait)
        const hold_other = new inventory.HoldOther([this.axe, this.log])
        const hold_other_settle = new inventory.HoldOther([this.axe, this.log], { delay: this.settle_ms })
        const hold_axe = new inventory.MoveTo(this.axe, 0, { select: true, delay: 0 })
        const direction_to = (target) => target.sub(vec.from(Player.getPlayer().getEyePos())).normalize()
        const degrees_between = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * 180 / Math.PI

        let todo = targets.map((_, i) => i)
        for (let round = 0; todo.length > 0; round++) {
            if (round >= this.max_rounds) throw new Error(`Still logs after ${this.max_rounds} rounds`)
            t.rounds++

            // a recheck: give refused breaks time to come back first
            if (round > 0) {
                const recheck_at = runner.time() + this.recheck_ms
                while (runner.time() < recheck_at) yield
            }
            lap("wait")

            // the leaves in front of each ray: a hoe hit on each, the hoe held throughout
            if (this.hoe && (round === 0 || !this.hoe_once)) {
                for (const i of todo) {
                    // the crosshair onto the aim first: sooner, the hit lands where it looked before
                    const hit = new inventory.Holding(this.hoe, 2, new SequenceNode(
                        new wait.Ticks(look.AIM_TICKS),
                        new input.Hold(ATTACK, new wait.Millis(this.hoe_ms)),
                    ), { delay: 0 })
                    if ((yield* run_node(aimed(targets[i], hit))) === Status.FAILURE) throw new Error(`No ${this.hoe}`)
                    lap("hoe", "hoes")
                }
            }

            // sample every ray, neither the axe nor the log in hand
            if ((yield* run_node(hold_other)) === Status.FAILURE) throw new Error("No hotbar slot without the axe or the log to sample with")
            lap("wait")
            const hits = []
            for (const i of todo) {
                // none carried: pick-block can't tell, so this can't say a ray is empty
                if (inventory.count(this.log) === 0) throw new Error(`No ${this.log} to sample with (pick-block needs one)`)
                const pick = new inventory.Picks(this.log, { wait_ms: this.pick_ms, settle_ms: 0 })
                if ((yield* run_node(aimed(targets[i], pick))) !== Status.SUCCESS) {
                    lap("miss", "misses")
                    continue
                }
                hits.push(i)
                if ((yield* run_node(hold_other)) === Status.FAILURE) throw new Error("No hotbar slot without the axe or the log")
                lap("hit", "hits")
            }
            if (hits.length === 0) {
                if (config.get("debug")) logger.info(`§7[bot] ClearAll round ${round + 1}: 0/${todo.length}`)
                return // no log left on any ray
            }

            // let the server settle the pick-blocks before mining: a slot with neither, a wait,
            // then the axe
            if ((yield* run_node(hold_other_settle)) === Status.FAILURE) throw new Error("No hotbar slot without the axe or the log")
            if ((yield* run_node(hold_axe)) === Status.FAILURE) throw new Error(`No ${this.axe}`)
            lap("wait")

            // mine the rays that had a log, nearest first (their order); a ray close to one
            // already mined this round may have shared its log: put off, sampled again
            const mined = []
            const next = []
            let skipped = 0
            for (const i of hits) {
                const dir = direction_to(targets[i])
                if (mined.some(d => degrees_between(d, dir) < this.shared_angle)) {
                    next.push(i) // put off: sampled again next round
                    continue
                }
                if (this.counts[i] >= this.max) throw new Error(`Still a log towards ${targets[i]} after ${this.max} chops`)
                const chop = new Chop(targets[i], { axe: this.axe, origin, sneak: this.sneak, skip: this.skip })
                if ((yield* run_node(chop)) === Status.FAILURE) throw new Error(`Couldn't chop towards ${targets[i]}`)
                if (chop.skipped) {
                    lap("skip", "skips")
                    skipped++ // not its block: this ray is done
                    continue
                }
                lap("chop", "chops")
                if (this.repeat) next.push(i) // sampled again next round: there may be more on this ray
                this.counts[i]++
                this.found++
                mined.push(dir)
            }
            // debugging: of the rays sampled, how many had a log; how many of those it chopped
            if (config.get("debug")) {
                const put_off = hits.length - mined.length - skipped
                logger.info(`§7[bot] ClearAll round ${round + 1}: ${hits.length}/${todo.length}, chopped ${mined.length}`
                    + (skipped > 0 ? `, skipped ${skipped}` : "")
                    + (put_off > 0 ? `, put off ${put_off} (within ${this.shared_angle}°)` : ""))
            }
            todo = next
        }
    }
}

/**
 * Walks into the block next to it at `target` (a position or a function, worked out when it
 * starts), chopping whatever is in the way: `tool` held in hotbar `slot`, attack held, aimed at
 * the seam between the target's feet and head levels (so one aim takes both blocks: the nearer
 * first, then the ray goes on into the other), until it stands in the middle of it.
 *
 * Blind: it doesn't ask what's there, it just walks in. Fails when it gets no further for
 * `stuck_ms` (default: two logs' time with the tool, plus a second), e.g. a block the tool
 * can't break.
 *
 *   new mining.MoveMine(vec.player().add(vec(1, 0, 0)), { tool: item.tools.axe })
 *
 * @param {any} target
 * @param {{ tool?: any, slot?: number, stuck_ms?: number | null }} [options]
 */
class MoveMine extends ActionNode {
    constructor(target, { tool = item.tools.axe, slot = 0, stuck_ms = null } = {}) {
        super()
        this.target = target
        this.tool = tool
        this.slot = slot
        this.stuck_ms = stuck_ms
    }

    *run() {
        const target = vec.from(resolve(this.target)).center()
        // the tool in hand first: the stuck time is worked out with it
        if ((yield* run_node(new inventory.MoveTo(this.tool, this.slot, { select: true }))) === Status.FAILURE) {
            return Status.FAILURE
        }
        const stuck_ms = this.stuck_ms ?? log_time(2, { margin: 1000 })
        return yield* run_node(new NestNode(
            new inventory.Holding(this.tool, this.slot),
            new look.At(target.add(vec(0, 1, 0))), // the seam between its feet and head level
            new input.Hold(ATTACK),
            new move.To(target, { stuck_ms }),
        ))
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
    REACH,
    touching,
    Chop,
    Sweep,
    Clear,
    ClearAll,
    MoveMine,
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
