/*
 * Pick-block (middle click): the bot's one way to ask "is there a log there?", and clearing rays
 * of logs with it. This is acting, not reading the world.
 *
 * A hit only says the *first* block on the ray to the target is that item, maybe a closer one
 * than the target (under lag often one that came back). So nothing here models a shape: a ray is
 * mined until pick-block finds no log on it, and the only thing ever concluded is "no log left on
 * this ray". Pick-block also only knows items that are in the inventory: with none carried, a
 * sample finds nothing, so the ray counts as empty. Sampling never throws for that: no log
 * carried means none was mined, so there's nothing there to chop (e.g. a tree that hasn't grown).
 *
 *   new look.At(pos, new pick.Sample(item("acacia_log")))      is the first block on that ray a log?
 *   new pick.CarryLog(log)                                     wait a moment for mined logs to be picked up
 *   new pick.ClearAll([pos, ...], { block, tool, ticks, hoe }) sample all, mine the hits, again until none
 *   new pick.Clear(pos, { block, tool, ticks })                the same for one ray
 *   new pick.IfFound(pos, block, child)                        child only when that block is first on the ray
 */

/** The hotbar slot (the 6th) a log is kept in for sampling: a hit then selects that slot. */
const SAMPLE_SLOT = 5
/** How many ticks a sample waits for pick-block to change the selected slot (a hit). */
const SAMPLE_TICKS = 4

/** Ticks the pick-block key is held for one sample. */
const PICK_TICKS = 2

/** The hotbar slot a hoe is held in, to clear the leaves in front of a ray. */
const HOE_SLOT = 2
/**
 * How many ticks the hoe spends on each ray, attack held all the way round: the crosshair takes
 * look.AIM_TICKS of them to follow, then it breaks a leaf a tick (and stops at a log).
 */
const HOE_TICKS = 2

/** The stack in the selected hotbar slot. */
function held() {
    const inv = inventory.open()
    return inv.getSlot(inventory.slots("hotbar")[inv.getSelectedHotbarSlotIndex()])
}

/**
 * Pick-block on what the camera looks at (put it in look.At): SUCCESS when that selected a
 * `wanted` item, so such a block is first on the ray; FAILURE when not, and right away when
 * none is carried.
 *   1. holding one already (it would always "find" it): another hotbar slot, without one
 *   2. waits look.AIM_TICKS for the crosshair to follow the camera, then pick-block, held
 *      PICK_TICKS
 *   3. waits up to SAMPLE_TICKS (4) for the selected slot to change, ending as soon as it does
 *   4. a hit when a `wanted` item is held now
 *   5. selects the slot it started on again (the client's way: inventory.select_index)
 * One is kept in hotbar slot SAMPLE_SLOT (when none is in the hotbar), so a hit selects a slot
 * instead of swapping a stack from the inventory into the hand.
 */
class Sample extends ActionNode {
    constructor(wanted) {
        super()
        this.wanted = item.of(wanted)
        this.keep = new inventory.MoveTo(this.wanted, SAMPLE_SLOT)
    }

    *run() {
        if (inventory.find(this.wanted).length === 0) return Status.FAILURE // nothing pick-block could select
        const inv = inventory.open()
        const hotbar = inventory.slots("hotbar")
        if (!hotbar.some(slot => this.wanted.matches(inv.getSlot(slot)))) {
            if ((yield* run_node(this.keep)) === Status.FAILURE) return Status.FAILURE
        }

        const original = inv.getSelectedHotbarSlotIndex()
        if (this.wanted.matches(held())) {
            const other = hotbar.findIndex(slot => !this.wanted.matches(inv.getSlot(slot)))
            if (other < 0) throw new Error(`Every hotbar slot holds ${this.wanted}: pick-block can't tell`)
            inventory.select_index(other)
        }

        // the camera turned to this ray only after the tick that asked (look.At): let the
        // crosshair follow first, or the pick goes along the ray aimed at before
        yield* wait.ticks(look.AIM_TICKS)

        const before = inv.getSelectedHotbarSlotIndex()
        // the click, held for PICK_TICKS: a press that lands while the client is in its tick
        // is still down for the next one (holding it doesn't pick again)
        for (let i = 0; i < PICK_TICKS; i++) {
            input.want(PICK)
            yield
        }
        yield* wait.until(() => inv.getSelectedHotbarSlotIndex() !== before, SAMPLE_TICKS)
        const hit = this.wanted.matches(held())
        inventory.select_index(original)
        return hit ? Status.SUCCESS : Status.FAILURE
    }
}

/** `child` only when a sample finds `block` first on the ray to `target`; SUCCESS without one. */
class IfFound extends SelectorNode {
    constructor(target, block, child) {
        super(new InvertNode(mining.aimed(target, new Sample(block))), child)
    }
}

/**
 * Waits up to `wait_ticks` for a `log` to be carried (logs just mined take a moment to be picked
 * up), so the samples after it can find logs. Succeeds either way: with none, they find nothing.
 */
class CarryLog extends ActionNode {
    constructor(log, { wait_ticks = 10 } = {}) {
        super()
        this.log = log
        this.wait_ticks = wait_ticks
    }

    *run() {
        yield* wait.until(() => inventory.count(this.log) > 0, this.wait_ticks)
    }
}

/**
 * Clears rays of `block`, in rounds, until a sample finds it on none:
 *   1. with `hoe`, the first `hoe_rounds` rounds (default all): aimed along each ray for
 *      HOE_TICKS, attack held throughout, so leaves in front don't answer the sample
 *   2. each ray sampled; the ones without `block` are done
 *   3. each ray left mined once: mining.Mine, `tool` in hotbar slot 0, for `ticks`
 * A round after the first waits `recheck_ticks` (default 4) first: a break the server refused
 * shows as the block coming back a moment later.
 *
 * `found` is how many times it mined, `counts[i]` how often on ray i. Throws when a ray still
 * has the block after `max` mines, or after `max_rounds` rounds. Standing still or sneaking: wrap
 * it (move.Steer, input.Hold(SNEAK)). With debug on it says how long it took.
 *
 *   new pick.ClearAll(targets, { block: log, tool: item.tools.axe, ticks: mining.chop_ticks, hoe: item.tools.hoe })
 *
 * @param {any} targets positions, or a function giving them (worked out when it starts)
 * @param {{ block: any, tool: any, ticks: number | (() => number), hoe?: any, hoe_rounds?: number, max?: number, max_rounds?: number, recheck_ticks?: number }} options
 */
class ClearAll extends ActionNode {
    found = 0
    /** @type {number[]} */
    counts = []
    /** How many rounds the last run took. */
    round_count = 0

    constructor(targets, { block, tool, ticks, hoe = null, hoe_rounds = Infinity, max = 10, max_rounds = 20, recheck_ticks = 4 }) {
        super()
        this.targets = targets
        this.tool = tool
        this.ticks = ticks
        this.hoe = hoe
        this.hoe_rounds = hoe ? hoe_rounds : 0
        this.max = max
        this.max_rounds = max_rounds
        this.recheck_ticks = recheck_ticks
        this.sample = new Sample(block)
    }

    *run() {
        const targets = resolve(this.targets).map(t => vec.from(t))
        this.found = 0
        this.counts = targets.map(() => 0)
        this.round_count = 0
        return yield* run_node(new logger.Timed(
            () => `ClearAll (${this.found} mined, ${this.round_count} rounds)`,
            new ActionNode(() => this.rounds(targets)),
        ))
    }

    *rounds(targets) {
        let todo = targets
        for (let round = 0; todo.length > 0; round++) {
            if (round >= this.max_rounds) throw new Error(`Still found after ${this.max_rounds} rounds`)
            this.round_count++
            if (round > 0) yield* wait.ticks(this.recheck_ticks)
            if (round < this.hoe_rounds) yield* this.hoe_each(todo)
            todo = yield* this.found_on(todo)
            yield* this.mine_each(todo, targets)
        }
    }

    *hoe_each(rays) {
        // Holding: a hoe that breaks on the way is swapped for the next one
        const sweep = new inventory.Holding(this.hoe, HOE_SLOT, new input.Hold(ATTACK, new ActionNode(function* hoe() {
            for (const ray of rays) {
                for (let i = 0; i < HOE_TICKS; i++) {
                    look.want(ray)
                    yield
                }
            }
        })))
        if ((yield* run_node(sweep)) === Status.FAILURE) throw new Error(`No ${this.hoe}`)
    }

    /** The rays a sample finds the block on. */
    *found_on(rays) {
        const found = []
        for (const ray of rays) {
            if ((yield* run_node(mining.aimed(ray, this.sample))) === Status.SUCCESS) found.push(ray)
        }
        return found
    }

    *mine_each(rays, targets) {
        for (const ray of rays) {
            const i = targets.indexOf(ray)
            if (this.counts[i] >= this.max) throw new Error(`Still found towards ${ray} after ${this.max} mines`)
            const mine = new mining.Mine(ray, { tool: this.tool, ticks: this.ticks })
            if ((yield* run_node(mine)) === Status.FAILURE) throw new Error(`Couldn't mine towards ${ray}`)
            this.counts[i]++
            this.found++
        }
    }
}

/**
 * ClearAll for one ray: mines until a sample finds no `block` on the ray to `target` (a
 * position or a function).
 *
 *   new pick.Clear(pos, { block: log, tool: item.tools.axe, ticks: mining.chop_ticks })
 */
class Clear extends ClearAll {
    constructor(target, options) {
        super(() => [resolve(target)], options)
    }
}

module.exports = {
    SAMPLE_SLOT,
    HOE_SLOT,
    HOE_TICKS,
    Sample,
    IfFound,
    CarryLog,
    ClearAll,
    Clear,
}
