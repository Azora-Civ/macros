/*
 * Pick-block (middle click): the bot's one way to ask "is there a log there?", and clearing rays
 * of logs with it. This is acting, not reading the world.
 *
 * A hit only says the *first* block on the ray to the target is that item, maybe a closer one
 * than the target (under lag often one that came back). So nothing here models a shape: a ray is
 * mined until pick-block finds no log on it, and the only thing ever concluded is "no log left on
 * this ray". Pick-block also only knows items that are in the inventory: with none carried, it
 * can't tell, and these fail rather than conclude a ray is empty.
 *
 *   new look.At(pos, new pick.Picks(item("acacia_log")))       is the first block on that ray a log?
 *   new pick.HoldOther([axe, log], { delay: 100 })             hold a hotbar slot with neither (an empty one if any)
 *   new pick.CarryLog(log)                                     wait a moment for a log to sample with, or fail
 *   new pick.Clear(pos, { log, axe })                          chop every log on the ray to pos
 *   new pick.ClearAll([pos, ...], { log, axe })                like Clear for many rays: sample all, then mine the hits, repeat
 */

/** The hotbar slot (the 6th) an item goes in before sampling it with pick-block. */
const SAMPLE_SLOT = 5
/** After a pick-block that selected the item, how long to wait before anything else (Picks). */
const PICK_SETTLE_MS = 250
/** Client ticks pick-block is held. */
const PICK_PRESS_TICKS = 2

/** The hotbar slot a hoe is held in, to clear the leaves in front of a ray. */
const HOE_SLOT = 2
/**
 * How long a hoe hit lasts. A hoe breaks a leaf instantly, and while attack stays held, the next
 * leaf on the ray each game tick: so this is enough ticks for every leaf in reach (a ray can pass
 * several before the log it's after). A hit of a tick or two cleared only the first leaf or two,
 * and pick-block then saw a leaf where a log was behind it. It stops at a log (a hoe barely dents one).
 */
const HOE_MS = 6 * wait.TICK_MS

/** Throws when no `log` is carried: pick-block can't tell then, so a ray can't be called empty. */
function require_log(log) {
    if (inventory.count(log) === 0) throw new Error(`No ${log} to sample with (pick-block needs one)`)
}

/** The stack in the selected hotbar slot. */
function held() {
    const inv = inventory.open()
    return inv.getSlot(inventory.slots("hotbar")[inv.getSelectedHotbarSlotIndex()])
}

/**
 * Selects a hotbar slot holding none of `avoid` (items), an empty one if there is, then waits
 * `delay` ms (default 0). Stays on the selected slot when that one already qualifies. Fails when
 * every hotbar slot holds one of them.
 *
 *   new pick.HoldOther([item.tools.axe, item("dark_oak_log")], { delay: 100 })
 */
class HoldOther extends ActionNode {
    constructor(avoid, { delay = 0 } = {}) {
        super()
        this.avoid = avoid.map(wanted => item.of(wanted))
        this.delay = delay
    }

    *run() {
        const inv = inventory.open()
        const hotbar = inventory.slots("hotbar")
        const ok = (index) => !this.avoid.some(wanted => wanted.matches(inv.getSlot(hotbar[index])))
        const empty = (index) => inv.getSlot(hotbar[index]).isEmpty()
        if (ok(inv.getSelectedHotbarSlotIndex())) return
        const choices = hotbar.map((_, index) => index).filter(ok)
        if (choices.length === 0) return Status.FAILURE
        inv.setSelectedHotbarSlotIndex(choices.find(empty) ?? choices[0])
        yield* wait.ms(this.delay)
    }
}

/**
 * Pick-block on what the camera looks at: SUCCESS when that selected an item matching `wanted`,
 * so such a block is first on the ray; FAILURE when not (and right away when none is carried).
 * Look at the block first (look.At around it). When a `wanted` item is in hand already
 * (pick-block would always "find" it), it selects another hotbar slot first (HoldOther).
 *
 * First it puts a `wanted` item in hotbar slot `slot` (default SAMPLE_SLOT, the 6th): pick-block
 * then only selects that slot, instead of swapping a stack from the inventory into the hand.
 *
 * It waits look.AIM_TICKS client ticks first (the crosshair follows the aim), presses
 * pick-block for PICK_PRESS_TICKS, then waits up to `wait_ms` for the answer (it may go through
 * the server: with lag that takes a while, and too short a wait reads as "not there").
 *
 * When it found one (the item is now in hand), it waits `settle_ms` (default PICK_SETTLE_MS, 250)
 * before succeeding, so the server is done with the pick-block before the next item is selected
 * and used: switching back to the axe and mining too soon makes the server refuse the break.
 *
 *   new look.At(pos, new pick.Picks(item("acacia_log")))
 */
class Picks extends ActionNode {
    constructor(wanted, { wait_ms = 500, slot = SAMPLE_SLOT, settle_ms = PICK_SETTLE_MS } = {}) {
        super()
        this.wanted = item.of(wanted)
        this.wait_ms = wait_ms
        this.settle_ms = settle_ms
        this.mover = new inventory.MoveTo(this.wanted, slot)
        this.other = new HoldOther([this.wanted])
    }

    *run() {
        if (inventory.find(this.wanted).length === 0) return Status.FAILURE // nothing pick-block could select
        if ((yield* run_node(this.mover)) === Status.FAILURE) return Status.FAILURE

        // holding one already would always "find" it: hold something else first (the aim wait
        // below gives the slot change a client tick to reach the server before the press)
        if (this.wanted.matches(held()) && (yield* run_node(this.other)) === Status.FAILURE)
            throw new Error(`Every hotbar slot holds ${this.wanted}: pick-block can't tell`)

        // the crosshair onto the aim first, then the press, in client ticks
        yield* wait.ticks(look.AIM_TICKS)
        const release_at = wait.client_ticks() + PICK_PRESS_TICKS
        while (wait.client_ticks() < release_at) {
            input.want(PICK)
            yield
        }
        // then the answer
        if (!(yield* wait.until(() => this.wanted.matches(held()), this.wait_ms))) return Status.FAILURE

        // let the server settle the pick-block before the next item is selected and used
        yield* wait.ms(this.settle_ms)
        return Status.SUCCESS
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
        yield* wait.until(() => inventory.count(this.log) > 0, this.wait_ms)
        require_log(this.log)
    }
}

/**
 * Clears a ray of logs: looks at `target` and asks pick-block whether the first block on that
 * ray is a `log`; if so, chops it with the axe (mining.Chop) and asks again, until it isn't.
 * `found` is how many logs it chopped.
 *
 *   new pick.Clear(pos, { log: item("dark_oak_log"), axe: item.tools.axe })
 *   new pick.Clear(pos, { log, axe, hoe: item.tools.hoe })   hoe hit first: clears the leaves in front
 *
 * The axe is held in hotbar slot 0, the hoe in HOE_SLOT. With no log carried it throws rather
 * than conclude the ray is empty (see CarryLog). With `origin`, it keeps standing there
 * (move.Steer); with `sneak`, sneaking. Throws when there's still a log after `max` chops
 * (something it can't break).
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
        const origin = vec.resolved(this.origin)
        const aimed = (child) => mining.aimed(origin, target, this.sneak, child)

        const clear_leaf = this.hoe && aimed(new inventory.Holding(this.hoe, HOE_SLOT, new input.Hold(ATTACK, new wait.Millis(HOE_MS))))
        // until the log is gone (reinforced: /cti tells), never into the block behind it
        const chop = new mining.Chop(target, { axe: this.axe, origin, sneak: this.sneak })
        // pick-block can't tell while a log is held: hold the axe first (not with inventory.Holding
        // around Picks, which would select the axe again before Picks sees what was picked)
        const hold_axe = new inventory.MoveTo(this.axe, 0, { select: true })
        const picks = aimed(new Picks(this.log, { wait_ms: this.pick_ms }))

        for (;;) {
            if (clear_leaf && (yield* run_node(clear_leaf)) === Status.FAILURE) return Status.FAILURE
            if ((yield* run_node(hold_axe)) === Status.FAILURE) return Status.FAILURE
            require_log(this.log)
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
 * log (mining.Chop), every one of them, then samples just those again, until a round finds
 * none. Like Clear, a hit only says "a log somewhere on this ray", and a chop takes the first
 * block on it; it never concludes more than "no log left on these rays".
 *
 * Before sampling again it waits `recheck_ms` (default 400): a break the server refused shows as
 * the block disappearing and then coming back a moment later. Sampled too soon, the ray looks
 * empty and the log is left standing.
 *
 * With repeat = false the rays it mined aren't sampled again: one chop each, whatever is further
 * on them.
 *
 * With `skip(pos, target)` (see mining.Chop) a chop that finds a block it shouldn't touch lets
 * go: that ray counts as done and isn't sampled again.
 *
 *   new pick.ClearAll([pos1, pos2, ...], { log: item("dark_oak_log"), axe: item.tools.axe })
 *   new pick.ClearAll(targets, { log, axe, hoe: item.tools.hoe })   a hoe hit on each first (leaves)
 *   new pick.ClearAll(targets, { log, axe, hoe, hoe_ms: 100, hoe_once: true })   only before the first round
 *
 * With `hoe`, every round starts with a hit of `hoe_ms` (default HOE_MS) along each ray (hotbar
 * slot HOE_SLOT), so leaves in front don't answer the pick-block; with `hoe_once`, only the first round.
 *
 * Samples are taken holding a hotbar slot with neither the axe nor the log (an empty one if
 * any), each waiting up to `pick_ms` (default 200) for pick-block's answer. After sampling (when a
 * sample found a log) it holds such a slot for `settle_ms` (default 100), then the axe, then the
 * first chop, so the server has settled the pick-blocks. `found` is how many logs it chopped,
 * `counts[i]` how many on ray i. Throws when the axe (or hoe) is missing, when a ray still has a
 * log after `max` chops, after `max_rounds` rounds, or when no log is carried to sample with
 * (see CarryLog). With debug on it says how long it took.
 *
 * @param {any} targets positions, or a function giving them (worked out when it starts)
 * @param {{ log: any, axe: any, hoe?: any, hoe_ms?: number, hoe_once?: boolean, origin?: any, sneak?: boolean, max?: number, max_rounds?: number, pick_ms?: number, settle_ms?: number, repeat?: boolean, recheck_ms?: number, skip?: ((pos: any, target: any) => boolean) | null }} options
 */
class ClearAll extends ActionNode {
    found = 0
    /** @type {number[]} */
    counts = []
    /** How many rounds the last run took. */
    round_count = 0

    constructor(targets, {
        log, axe, hoe = null, hoe_ms = HOE_MS, hoe_once = false, origin = null, sneak = false,
        max = 10, max_rounds = 20, pick_ms = 200, settle_ms = 100,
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
        this.repeat = repeat
        this.recheck_ms = recheck_ms
        this.skip = skip
    }

    *run() {
        const targets = resolve(this.targets).map(t => vec.from(t))
        const origin = vec.resolved(this.origin)
        this.found = 0
        this.counts = targets.map(() => 0)
        this.round_count = 0

        const started = runner.time()
        try {
            return yield* this.rounds(targets, origin)
        } finally {
            logger.debug(`ClearAll ${logger.seconds_since(started)}: ${this.found} chopped in ${this.round_count} rounds`)
        }
    }

    /** The rounds (see run). */
    *rounds(targets, origin) {
        const aimed = (target, child) => mining.aimed(origin, target, this.sneak, child)
        // sampling holds neither the axe nor the log (a hit selects the log: switched away again
        // after each); before mining, the same with a wait, then the axe (selected, no wait)
        const hold_other = new HoldOther([this.axe, this.log])
        const hold_other_settle = new HoldOther([this.axe, this.log], { delay: this.settle_ms })
        const hold_axe = new inventory.MoveTo(this.axe, 0, { select: true, delay: 0 })
        // the crosshair onto the aim first: sooner, the hit lands where it looked before
        const hoe_hit = this.hoe && new inventory.Holding(this.hoe, HOE_SLOT, new SequenceNode(
            new wait.Ticks(look.AIM_TICKS),
            new input.Hold(ATTACK, new wait.Millis(this.hoe_ms)),
        ), { delay: 0 })
        const sample = new Picks(this.log, { wait_ms: this.pick_ms, settle_ms: 0 })

        let todo = targets.map((_, i) => i)
        for (let round = 0; todo.length > 0; round++) {
            if (round >= this.max_rounds) throw new Error(`Still logs after ${this.max_rounds} rounds`)
            this.round_count++

            // a recheck: give refused breaks time to come back first
            if (round > 0) yield* wait.ms(this.recheck_ms)

            // the leaves in front of each ray: a hoe hit on each, the hoe held throughout
            if (hoe_hit && (round === 0 || !this.hoe_once)) {
                for (const i of todo) {
                    if ((yield* run_node(aimed(targets[i], hoe_hit))) === Status.FAILURE) throw new Error(`No ${this.hoe}`)
                }
            }

            // sample every ray, neither the axe nor the log in hand
            if ((yield* run_node(hold_other)) === Status.FAILURE) throw new Error("No hotbar slot without the axe or the log to sample with")
            const hits = []
            for (const i of todo) {
                require_log(this.log)
                if ((yield* run_node(aimed(targets[i], sample))) !== Status.SUCCESS) continue
                hits.push(i)
                if ((yield* run_node(hold_other)) === Status.FAILURE) throw new Error("No hotbar slot without the axe or the log")
            }
            if (hits.length === 0) return // no log left on any ray

            // let the server settle the pick-blocks before mining: a slot with neither, a wait,
            // then the axe
            if ((yield* run_node(hold_other_settle)) === Status.FAILURE) throw new Error("No hotbar slot without the axe or the log")
            if ((yield* run_node(hold_axe)) === Status.FAILURE) throw new Error(`No ${this.axe}`)

            // mine every ray that had a log, nearest first (their order)
            const next = []
            for (const i of hits) {
                if (this.counts[i] >= this.max) throw new Error(`Still a log towards ${targets[i]} after ${this.max} chops`)
                const chop = new mining.Chop(targets[i], { axe: this.axe, origin, sneak: this.sneak, skip: this.skip })
                if ((yield* run_node(chop)) === Status.FAILURE) throw new Error(`Couldn't chop towards ${targets[i]}`)
                if (chop.skipped) continue // not its block: this ray is done
                if (this.repeat) next.push(i) // sampled again next round: there may be more on this ray
                this.counts[i]++
                this.found++
            }
            todo = next
        }
    }
}

module.exports = {
    SAMPLE_SLOT,
    HOE_SLOT,
    HOE_MS,
    require_log,
    HoldOther,
    Picks,
    CarryLog,
    Clear,
    ClearAll,
}
