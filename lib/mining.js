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
 *   mining.settled(target, child)                       the same, once the crosshair followed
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
    const per_block = TICK_MS * break_ticks(Player.getPlayer().getMainHand(), block_hardness, correct_tool)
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

/** `child` aimed at `target`, once the crosshair followed: sooner, it acts on what it was on before. */
function settled(target, child) {
    return aimed(target, new SequenceNode(new wait.Ticks(look.AIM_TICKS), child))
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
    /** One block: what pick.ClearAll counts. */
    chopped = 1
    /** Whether the ray is surely clear of logs now: never, it can't tell (pick.ClearAll samples again). */
    clear = false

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
        return yield* run_node(settled(target, new inventory.Holding(this.axe, 0, new input.Hold(ATTACK, hold))))
    }
}

/**
 * How long ChopRun waits for a new block past the time the one it's on should take: this many
 * round trips to the server (world.ping_ms), for the /cti reply. Too short costs a sample, never a log.
 */
const RUN_WAIT_PINGS = 2
/** The same with the hoe. */
const HOE_WAIT_PINGS = 3
/** How much later a /cti reply comes than the break time predicts (measured 2026-12-20: 14 ticks for a 13 tick log). */
const REPLY_LATE_TICKS = 1
/**
 * How much longer the first block of a run takes (measured 2026-12-20: 22-23 ticks for a log's 14):
 * BREAK_DELAY only counts down while attack is held on a block, so the last run's is still due.
 */
const FIRST_BLOCK_EXTRA_TICKS = 9
/** How much nearer a leaf's time than a log's a block's time must be to be taken as a leaf. */
const LEAF_MARGIN_TICKS = 1
/** How long one ChopRun may hold attack at most (lag, or leaves without end). */
const RUN_MAX_TICKS = 400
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
 * The blocks /cti named along a ray, and what each turned out to be by how long the axe took on it:
 * "log", "leaf", "unsure" (taken as a log) or "untimed" (the first one, or not the axe all along).
 * A late reply makes one block short and the one before long: timing it from the reply before,
 * less a log, takes that out; the longer of the two counts.
 */
class BreakClock {
    constructor(log_ticks, leaf_ticks) {
        this.log_gap = log_ticks + REPLY_LATE_TICKS
        this.leaf_gap = leaf_ticks + REPLY_LATE_TICKS
        /** @type {{ pos: any, ms: number, timed: boolean }[]} */
        this.blocks = []
    }

    get count() {
        return this.blocks.length
    }

    /** Whether `pos` is the block attack is on now. */
    is_current(pos) {
        return this.blocks.length > 0 && pos.equals(this.blocks.at(-1).pos)
    }

    /** What the block attack was on turned out to be, now that the next one was named at `ms`. */
    broke_at(ms) {
        const last = this.blocks.at(-1)
        const before = this.blocks.at(-2)
        if (!before || !last.timed) return "untimed"
        const direct = (ms - last.ms) / TICK_MS
        const from_before = before.timed ? (ms - before.ms) / TICK_MS - this.log_gap : direct
        return this.kind(Math.max(direct, from_before))
    }

    kind(took) {
        const to_leaf = Math.abs(took - this.leaf_gap)
        const to_log = Math.abs(took - this.log_gap)
        if (to_leaf + LEAF_MARGIN_TICKS <= to_log) return "leaf"
        if (to_log + LEAF_MARGIN_TICKS <= to_leaf) return "log"
        return "unsure"
    }

    /** `pos` named at `ms`; `timed` when the axe mines it from the start. */
    add(pos, ms, timed) {
        this.blocks.push({ pos, ms, timed })
    }

    /** Another tool took over on the current block: its time says nothing. */
    untime() {
        const last = this.blocks.at(-1)
        if (last) last.timed = false
    }
}

/** The ticks a run goes by, for the axe in slot 0 (and the hoe in pick.HOE_SLOT) and the effects now. */
function run_times(with_hoe) {
    const inv = inventory.open()
    const hotbar = inventory.slots("hotbar")
    const axe = inv.getSlot(hotbar[0])
    const ping_ticks = (pings) => Math.ceil(pings * world.ping_ms() / TICK_MS)
    const log_ticks = break_ticks(axe, hardness.LOG)
    const hoe_ticks = with_hoe ? Math.max(break_ticks(inv.getSlot(hotbar[pick.HOE_SLOT]), hardness.LEAVES), 1) : 0
    const axe_wait = log_ticks + REPLY_LATE_TICKS + ping_ticks(RUN_WAIT_PINGS)
    return {
        log_ticks,
        leaf_ticks: break_ticks(axe, hardness.LEAVES, false),
        axe_wait,
        first_wait: axe_wait + FIRST_BLOCK_EXTRA_TICKS,
        hoe_wait: hoe_ticks + REPLY_LATE_TICKS + ping_ticks(HOE_WAIT_PINGS),
    }
}

/**
 * Mines along the ray to `target` until sure no log is left on it in reach.
 *
 * /cti names each block attack starts on, so a new position means the one before broke; how long
 * that took tells a log from a leaf (BreakClock). After a sure leaf it goes on with the hoe, which
 * breaks leaves at once. When no new block comes in time, a pick-block sample decides: a log
 * (on with the axe) or none (done). A wrong guess costs a sample, never a log; without `log` to
 * sample with it keeps the axe and stops at the first wait that runs out.
 *
 * A block off the ray or outside `area` (a vec.box or a function giving one) ends it: not this
 * tree. `chopped` is how many blocks it hit, leaves too; `clear` whether it ended sure.
 *
 *   new mining.ChopRun(pos, { axe: item.tools.axe, hoe: item.tools.hoe, log: item("dark_oak_log"), area })
 */
class ChopRun extends ActionNode {
    chopped = 0
    /** Whether it ended sure no log is left on the ray (pick.ClearAll needn't sample it again). */
    clear = false

    constructor(target, { axe, hoe = null, log = null, area = null }) {
        super()
        this.target = target
        this.axe = axe
        this.hoe = hoe
        this.log = log
        this.area = area
    }

    *run() {
        yield* run_node(new citadel.Info(true))
        if ((yield* run_node(new inventory.MoveTo(this.axe, 0, { select: true }))) === Status.FAILURE) throw new Error(`No ${this.axe}`)
        const can_use_hoe = yield* this.ready_hoe()
        const target = vec.from(resolve(this.target))
        try {
            return yield* run_node(settled(target, new ActionNode(() => this.mine(target, can_use_hoe))))
        } finally {
            inventory.select_index(0)
        }
    }

    /** The hoe in pick.HOE_SLOT, when there's one and a log to sample with (it ends on a sample). */
    *ready_hoe() {
        if (!this.hoe || !this.log || inventory.count(this.hoe) === 0) return false
        return (yield* run_node(new inventory.MoveTo(this.hoe, pick.HOE_SLOT))) === Status.SUCCESS
    }

    /** Whether a log is first on the ray (attack let go for the sample). */
    *log_ahead() {
        if (!this.log) return false
        this.sample ??= new pick.Sample(this.log)
        return (yield* run_node(this.sample)) === Status.SUCCESS
    }

    /** Ends the run, `clear`: sure no log is left before the end of the ray or the tree. */
    end(clear) {
        this.clear = clear
    }

    *mine(target, can_use_hoe) {
        this.clear = false
        const area = resolve(this.area)
        const on_ray = ray_through(vec.from(Player.getPlayer().getEyePos()), target)
        const in_tree = (pos) => on_ray(pos) && (!area || area.contains(pos))
        const times = run_times(can_use_hoe)
        const AXE = { slot: 0, wait: times.axe_wait }
        const HOE = { slot: pick.HOE_SLOT, wait: times.hoe_wait }
        const clock = new BreakClock(times.log_ticks, times.leaf_ticks)
        const hits = block_hits()

        const start = wait.client_ticks()
        let tool = AXE
        let deadline = start + times.first_wait
        const use = (next, wait_ticks = next.wait) => {
            tool = next
            inventory.select_index(next.slot)
            deadline = wait.client_ticks() + wait_ticks
        }

        try {
            while (true) {
                if (wait.client_ticks() - start > RUN_MAX_TICKS) throw new Error(`Still chopping towards ${target} after ${RUN_MAX_TICKS} ticks`)
                input.want(ATTACK)

                for (const { pos, ms } of hits.take()) {
                    if (clock.is_current(pos)) continue
                    if (!in_tree(pos)) return this.end(true)
                    if (tool === AXE && clock.broke_at(ms) === "leaf" && can_use_hoe) use(HOE)
                    else deadline = wait.client_ticks() + tool.wait
                    clock.add(pos, ms, tool === AXE)
                    if (clock.count === 1) deadline = Math.max(deadline, start + times.first_wait)
                }

                if (wait.client_ticks() >= deadline) {
                    if (!(yield* this.log_ahead())) return this.end(!!this.log)
                    clock.untime()
                    use(AXE, times.first_wait)
                    continue
                }
                yield
            }
        } finally {
            hits.stop()
            this.chopped = Math.max(clock.count, 1)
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
    settled,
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
