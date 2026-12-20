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
 *   new pick.ClearAll([pos, ...], { log, axe, hoe })           sample all, mine the hits, again until none
 *   new pick.Clear(pos, { log, axe })                          the same for one ray
 *   new pick.ClearAll([pos, ...], { log, axe, run: true })     each hit chopped as a run (mining.ChopRun)
 */

/** The hotbar slot (the 6th) a log is kept in for sampling: a hit then selects that slot. */
const SAMPLE_SLOT = 5
/** How many ticks a sample waits for pick-block to change the selected slot (a hit). */
const SAMPLE_TICKS = 4

/** Ticks the pick-block key is held for one sample. */
const PICK_TICKS = 2

/** The hotbar slot a hoe is held in, to clear the leaves in front of a ray. */
const HOE_SLOT = 2
/** How many ticks a hoe hit lasts (a hoe breaks a leaf instantly, and stops at a log). */
const HOE_TICKS = 1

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
 * Clears rays of logs, in rounds, until none is left:
 *   1. the hoe (with `hoe`), by `hoe_mode`: "never", "once" (the first round) or "always"
 *      (default with a hoe): the hoe selected (synced), then each ray looked at and hit for
 *      `hoe_ticks` (default HOE_TICKS), so leaves in front don't answer the pick-block (a hoe
 *      breaks a leaf a tick, and barely dents a log: a few ticks clear a few leaves deep)
 *   2. each ray sampled (Sample); the ones without a log are dropped
 *   3. none left: done
 *   4. the axe selected (synced)
 *   5. each ray left chopped: mining.Chop (its first block, for one log's time), or with `run`
 *      mining.ChopRun (along it until sure no log is left, the hoe through leaves; kept to `area`)
 * A round after the first waits `recheck_ticks` (default 4) first: a break the server refused
 * shows as the block coming back a moment later.
 *
 * `found` is how many logs it chopped, `counts[i]` how many chops on ray i. Throws when a ray still
 * has a log after `max` chops, or after `max_rounds` rounds. Standing still or sneaking: wrap it
 * (move.Steer, input.Hold(SNEAK)). With debug on it says how long it took.
 *
 *   new pick.ClearAll([pos1, pos2, ...], { log: item("dark_oak_log"), axe: item.tools.axe })
 *   new pick.ClearAll(targets, { log, axe, hoe: item.tools.hoe, hoe_mode: "once" })
 *   new pick.ClearAll(targets, { log, axe, run: true, area: vec.box(a, b) })
 *
 * @param {any} targets positions, or a function giving them (worked out when it starts)
 * @param {{ log: any, axe: any, hoe?: any, hoe_mode?: "never" | "once" | "always", hoe_ticks?: number, run?: boolean, area?: any, max?: number, max_rounds?: number, recheck_ticks?: number }} options
 */
class ClearAll extends ActionNode {
    found = 0
    /** @type {number[]} */
    counts = []
    /** How many rounds the last run took. */
    round_count = 0

    constructor(targets, {
        log, axe, hoe = null, hoe_mode = "always", hoe_ticks = HOE_TICKS, run = false, area = null,
        max = 10, max_rounds = 20, recheck_ticks = 4,
    }) {
        super()
        if (!["never", "once", "always"].includes(hoe_mode)) throw new Error(`ClearAll: hoe_mode must be never, once or always, not ${hoe_mode}`)
        this.targets = targets
        this.log = log
        this.axe = axe
        this.hoe = hoe
        this.hoe_mode = hoe ? hoe_mode : "never"
        this.max = max
        this.max_rounds = max_rounds
        this.recheck_ticks = recheck_ticks
        this.run_chop = run
        this.area = area
        this.sample = new Sample(log)
        this.hold_axe = new inventory.MoveTo(axe, 0, { select: true })
        // held with Holding for each hit: a hoe that breaks is swapped for the next one
        this.hoe_hit = hoe && new inventory.Holding(hoe, HOE_SLOT, new input.Hold(ATTACK, new wait.Ticks(hoe_ticks)))
    }

    *run() {
        const targets = resolve(this.targets).map(t => vec.from(t))
        this.found = 0
        this.counts = targets.map(() => 0)
        this.round_count = 0

        const started = runner.time()
        try {
            return yield* this.rounds(targets)
        } finally {
            logger.debug(`ClearAll ${logger.seconds_since(started)}: ${this.found} chopped in ${this.round_count} rounds`)
        }
    }

    /** The rounds (see the top). */
    *rounds(targets) {
        const aimed = mining.aimed

        let todo = targets.map((_, i) => i)
        for (let round = 0; ; round++) {
            if (round >= this.max_rounds) throw new Error(`Still logs after ${this.max_rounds} rounds`)
            this.round_count++
            if (round > 0) yield* wait.ticks(this.recheck_ticks)

            // 1. the leaves in front of each ray
            if (this.hoe_mode === "always" || (this.hoe_mode === "once" && round === 0)) {
                for (const i of todo) {
                    if ((yield* run_node(aimed(targets[i], this.hoe_hit))) === Status.FAILURE) throw new Error(`No ${this.hoe}`)
                }
            }

            // 2. sample each; keep the hits
            const hits = []
            for (const i of todo) {
                if ((yield* run_node(aimed(targets[i], this.sample))) === Status.SUCCESS) hits.push(i)
            }
            // 3. none left
            if (hits.length === 0) return Status.SUCCESS

            // 4. the axe, 5. chop each
            if ((yield* run_node(this.hold_axe)) === Status.FAILURE) throw new Error(`No ${this.axe}`)
            todo = []
            for (const i of hits) {
                if (this.counts[i] >= this.max) throw new Error(`Still a log towards ${targets[i]} after ${this.max} chops`)
                const chop = this.run_chop
                    ? new mining.ChopRun(targets[i], { axe: this.axe, hoe: this.hoe, log: this.log, area: this.area })
                    : new mining.Chop(targets[i], { axe: this.axe })
                if ((yield* run_node(chop)) === Status.FAILURE) throw new Error(`Couldn't chop towards ${targets[i]}`)
                todo.push(i)
                this.counts[i]++
                this.found += chop instanceof mining.ChopRun ? chop.chopped : 1
            }
        }
    }
}

/**
 * ClearAll for one ray: chops every log on the ray to `target` (a position or a function).
 *
 *   new pick.Clear(pos, { log, axe, hoe: item.tools.hoe })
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
    CarryLog,
    ClearAll,
    Clear,
}
