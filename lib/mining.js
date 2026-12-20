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
 *   new mining.ChopRun(pos, { axe, area })              chop along the ray to pos while new blocks get hit (/cti)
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
 * How long ChopRun waits for a new block on its ray, past the time the block it's on should take
 * (with the axe, a log's: the log and vanilla's wait after it): this many round trips to the
 * server (world.ping_ms), for the /cti reply to come back. Past that a sample decides (see
 * ChopRun), so too short costs a sample, never a log.
 */
const RUN_WAIT_PINGS = 2
/** The same with the hoe on what it takes for a leaf (it breaks one a tick). */
const HOE_WAIT_PINGS = 3
/**
 * How much later a /cti reply comes than the break time predicts, in ticks: measured (timings of
 * 2026-12-20), logs came about 14 ticks apart for 13 predicted, leaves 11-12 for 11.
 */
const REPLY_LATE_TICKS = 1
/**
 * How much longer the first block of a run (and one the axe takes over from the hoe) takes, in
 * ticks: measured (2026-12-20), the second reply came about 22-23 ticks after attack started, for
 * a log's 14. Most likely vanilla's wait after a break (BREAK_DELAY): it only counts down while
 * attack is held on a block, so the one after the last log of the run before is still due.
 */
const FIRST_BLOCK_EXTRA_TICKS = 9
/**
 * How much nearer a leaf's time than a log's a block's time must be to be taken as a leaf (ticks):
 * in between, it's unsure, and that counts as a log (it goes on with the axe).
 */
const LEAF_MARGIN_TICKS = 1
/** How long one ChopRun may hold attack at most (lag, or leaves without end). */
const RUN_MAX_TICKS = 400
/** How far ChopRun reads the block in the crosshair off CivMC (block reach is 4.5, from the eyes). */
const REACH = 5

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
 * Mines along the ray to `target` until it's sure no logs are left on it in reach: attack held,
 * with the axe (hotbar slot 0), or the hoe (hotbar slot pick.HOE_SLOT) through leaves.
 *
 * Citadel's /cti (turned on first) names every block hit, each time attack starts on it: a new
 * position means the one before broke and attack went on to the next one. How long that took
 * says what it was: with the axe a log and a leaf take different times (worked out for the axe
 * and the effects now; replies REPLY_LATE_TICKS late). A block whose time is surely a leaf's
 * (LEAF_MARGIN_TICKS nearer it than a log's, the jitter of the reply before taken out) switches to
 * the hoe: it breaks leaves at once and barely dents a log. Unsure counts as a log.
 *
 * Being sure of the end: no new block in time (with the axe a log's time and RUN_WAIT_PINGS, the
 * first block FIRST_BLOCK_EXTRA_TICKS more; with the hoe a leaf's time and HOE_WAIT_PINGS). Attack
 * let go, a pick-block sample decides: a log first on the ray (on with the axe, along the ray) or
 * not (done: no log is left in front). A wrong guess, of a leaf or of the end, costs a sample,
 * never a log.
 *
 * Without `log` (to sample with) it can't be sure: it keeps the axe and stops at the first wait
 * that runs out. Off CivMC there's no /cti: it reads the block in the crosshair from the world each
 * tick instead, a world read allowed only there, for testing (see CLAUDE.md).
 *
 * A block off the ray, or outside `area` (a vec.box or a function giving one), ends it right away:
 * that's not the tree. `chopped` is how many blocks it hit (leaves too; at least 1). Throws after
 * RUN_MAX_TICKS, or without an axe.
 *
 *   new mining.ChopRun(pos, { axe: item.tools.axe, hoe: item.tools.hoe, log: item("dark_oak_log"), area })
 */
class ChopRun extends ActionNode {
    chopped = 0

    constructor(target, { axe, hoe = null, log = null, area = null }) {
        super()
        this.target = target
        this.axe = axe
        this.hoe = hoe
        this.log = log
        this.area = area
    }

    *run() {
        yield* run_node(new citadel.Info(true)) // throws when it can't; off CivMC nothing
        // the axe in slot 0, held (synced); the hoe ready in its slot, when there's one
        if ((yield* run_node(new inventory.MoveTo(this.axe, 0, { select: true }))) === Status.FAILURE) throw new Error(`No ${this.axe}`)
        const has_hoe = !!(this.hoe && this.log && inventory.count(this.hoe) > 0
            && (yield* run_node(new inventory.MoveTo(this.hoe, pick.HOE_SLOT))) === Status.SUCCESS)

        const target = vec.from(resolve(this.target))
        const node = this
        try {
            // the crosshair onto the aim before attacking: sooner, it hits what it was on before
            return yield* run_node(aimed(target, new ActionNode(function* chop_run() {
                yield* wait.ticks(look.AIM_TICKS)
                yield* node.mine(target, has_hoe)
            })))
        } finally {
            inventory.select_index(0)
        }
    }

    /** The run itself (see the top), aimed already, the axe held. */
    *mine(target, has_hoe) {
        const area = resolve(this.area)
        const eye = vec.from(Player.getPlayer().getEyePos())
        const along = target.sub(eye).normalize()
        /** Whether the ray passes through block `pos` (its middle within half a diagonal, and some). */
        const on_ray = (pos) => {
            const middle = pos.add(vec(0.5, 0.5, 0.5))
            const t = middle.sub(eye).dot(along)
            return t > 0 && middle.distance(eye.add(along.scale(t))) <= 0.9
        }

        // the times, for the tools and effects now
        const inv = inventory.open()
        const hotbar = inventory.slots("hotbar")
        const ping = world.ping_ms()
        const log_ticks = break_ticks(inv.getSlot(hotbar[0]), hardness.LOG)
        const leaf_ticks = break_ticks(inv.getSlot(hotbar[0]), hardness.LEAVES, false)
        const hoe_ticks = has_hoe ? Math.max(break_ticks(inv.getSlot(hotbar[pick.HOE_SLOT]), hardness.LEAVES), 1) : 0
        // what a log and a leaf take, as the replies show it
        const log_gap = log_ticks + REPLY_LATE_TICKS
        const leaf_gap = leaf_ticks + REPLY_LATE_TICKS
        const axe_wait = log_gap + Math.ceil(RUN_WAIT_PINGS * ping / TICK_MS)
        const first_wait = axe_wait + FIRST_BLOCK_EXTRA_TICKS
        const hoe_wait = hoe_ticks + REPLY_LATE_TICKS + Math.ceil(HOE_WAIT_PINGS * ping / TICK_MS)
        /** What a block that took `est` ticks was: surely a leaf, surely a log, or unsure. */
        const judge = (est) => {
            if (Math.abs(est - leaf_gap) + LEAF_MARGIN_TICKS <= Math.abs(est - log_gap)) return "leaf"
            if (Math.abs(est - log_gap) + LEAF_MARGIN_TICKS <= Math.abs(est - leaf_gap)) return "log"
            return "unsure"
        }

        // on CivMC the blocks hit come from /cti replies, on the chat thread: queued with when they
        // came in, handled in the tick. Off CivMC (testing) from the world: the block in the crosshair
        const civmc = world.on_civmc()
        const hits = []
        const stop_listening = civmc ? citadel.listen_hits(pos => hits.push({ pos, ms: Time.time() })) : () => {}
        const crosshair = () => {
            const hit = Player.rayTraceBlock(REACH, false)
            if (hit) hits.push({ pos: vec.from(hit).floor(), ms: Time.time() })
        }

        const named = new Set()
        let mode = "axe"
        let pending = null       // the block being hit (named last), and when it was named
        let pending_ms = 0
        let fresh = false        // whether pending is mined with the axe from when it was named
                                 // (not when the axe took over from the hoe on it)
        let first = true         // pending is the first block (sampled, or trunk): not judged
        let before_ms = null     // when the block before pending was named, if fresh (taken as a
                                 // log: it wasn't judged a leaf), or null
        const start = wait.client_ticks()
        // the first block: from the start of the attack, with the extra the first one takes
        let deadline = start + first_wait

        /** From now on with `next` ("axe" or "hoe"), selected; waiting `wait_ticks` for the next block. */
        const use = (next, wait_ticks) => {
            mode = next
            inventory.select_index(next === "hoe" ? pick.HOE_SLOT : 0)
            wait_for(wait_ticks)
        }
        /**
         * The next block is due within `wait_ticks` from now; for the first block not before
         * first_wait from the start of the attack (it takes longer, see FIRST_BLOCK_EXTRA_TICKS).
         */
        const wait_for = (wait_ticks) => {
            const now = wait.client_ticks()
            deadline = now + wait_ticks
            if (pending === null && mode === "axe") deadline = Math.max(deadline, start + first_wait)
        }

        try {
            while (true) {
                if (wait.client_ticks() - start > RUN_MAX_TICKS) throw new Error(`Still chopping towards ${target} after ${RUN_MAX_TICKS} ticks`)
                input.want(ATTACK)
                if (!civmc) crosshair()

                for (const { pos, ms } of hits.splice(0)) {
                    if (pending && pos.equals(pending)) continue // the same one: no news
                    if (!on_ray(pos) || (area && !area.contains(pos))) {
                        return // off the ray or outside the tree: not this tree's
                    }

                    // pending broke: what was it?
                    let cls = "-"
                    if (pending && mode === "hoe") {
                        cls = "leaf" // the hoe broke it in a leaf's time
                    } else if (pending && fresh && !first) {
                        // how long it took; a late reply for pending makes this short and the one
                        // before long: from the reply before, less a log's time, takes that out.
                        // The longer of the two: unsure goes towards a log
                        const direct = (ms - pending_ms) / TICK_MS
                        const from_before = before_ms === null ? direct : (ms - before_ms) / TICK_MS - log_gap
                        const took = Math.max(direct, from_before)
                        cls = judge(took)
                    }
                    const was_axe = mode === "axe"
                    // the new one is being hit now: with the hoe after a sure leaf (when there's one)
                    if (was_axe && cls === "leaf" && has_hoe) use("hoe", hoe_wait)
                    else wait_for(mode === "hoe" ? hoe_wait : axe_wait)

                    before_ms = pending && fresh && mode === "axe" ? pending_ms : null
                    first = pending === null
                    fresh = mode === "axe"
                    pending = pos
                    pending_ms = ms
                    named.add(`${pos.x},${pos.y},${pos.z}`)
                }

                if (wait.client_ticks() >= deadline) {
                    // no new block in time: attack let go (this tick wants none), and a sample says
                    // whether a log is first on the ray now
                    if (!this.log) return // nothing to sample with: taken as done
                    const log_there = (yield* run_node(new pick.Sample(this.log))) === Status.SUCCESS
                    if (!log_there) return
                    // a log first on the ray: the axe (again) on it. Its time can't be judged (it
                    // started earlier), and a block the axe starts on takes the first one's extra
                    use("axe", first_wait)
                    fresh = false
                    before_ms = null
                    continue // attack again this tick
                }
                yield
            }
        } finally {
            stop_listening()
            this.chopped = Math.max(named.size, 1)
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
    ChopRun,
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
