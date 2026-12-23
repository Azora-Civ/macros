/*
 * The player's inventory: counting and moving items described with lib/item.js.
 *
 * Functions, for conditions and your own nodes:
 *   inventory.count(item("axe"))                       how many
 *   inventory.count(item("axe").uses(0))               how much usable durability
 *   inventory.find(item.tools.axe)                     slots holding one, the preferred first
 *   inventory.missing(list)                            entries that are short, with the shortfall
 *   inventory.has(list)                                whether nothing is missing
 *   inventory.full()                                   whether every main and hotbar slot holds something
 *   inventory.room(stack)                              how many more items like that stack fit
 *
 * Nodes:
 *   new inventory.Has(list)                            condition: carries everything on the list
 *   new inventory.DropAll(item("dirt"))                drop every matching stack
 *   new inventory.DropStacksBut(item("dirt"), 1)       drop whole stacks, all but the fullest one
 *   new inventory.Combine(item("bucket").exact())      combine partial stacks
 *   new inventory.MoveTo(item("axe"), 0)               put one in hotbar slot 0
 *   new inventory.MoveTo(item("axe"), 0, { select: true })                  ...and hold it
 *   new inventory.MoveTo(item("axe"), 0, { select: true, sync: false })     ...the client's way (no server catch-up)
 *   inventory.select_index(3)                          select hotbar slot 3, the client's way (see MoveTo)
 *   new inventory.MoveTo(item("axe"), 5, { scope: "main" })                 main inventory slot 5
 *   new inventory.Holding(item("axe"), 0, child)       hold an axe in slot 0 while child runs
 *   new inventory.Holding(null, 0, child)              ...or nothing (slot 0 kept empty)
 *   new inventory.MoveTo(null, 0)                      empty hotbar slot 0
 *   new inventory.Craft(item("oak_planks"))            craft once
 *   new inventory.Craft(item("oak_planks"), { stack: true, until: 128 })    until 128 are carried
 *   new inventory.Craft(item("melon").exact(), { stack: true, all: true })  all the slices into melons
 *   new inventory.Craft(item("melon").exact(), { stack: true, all: true, drop: true })  ...dropping the melons
 *   new inventory.Eat(item("baked_potato"))            eat when hungry (below 14 of 20)
 *   new inventory.KeepLayout(child)                    put the items back in their slots after child
 *
 * Pick-block (asking whether a block is there) is in lib/pick.js.
 *
 * With a container open (see menu.Using):
 *   new inventory.Store(item("wheat"))                 put all wheat in it
 *   new inventory.Store(item("wheat"), { keep: 64 })   ...but keep (at least) 64
 *   new inventory.Take(item.list(["wheat_seeds", 64], item("hoe").uses(500)))   take what's missing
 *   new inventory.Take(list, { partial: true })        ...what's there: succeed even if short
 *
 * Anywhere a list is taken, an entry, an item or an id works too (meaning one of it).
 */

/** The player's own storage. */
const PLAYER = ["main", "hotbar", "offhand"]
/** Ticks to give the server after an inventory action. */
const ACTION_TICKS = 3
/** After selecting, at most how many ticks to wait for the client to show the swap (MoveTo select). */
const SELECT_TICKS = 1
/** With sync, ticks after that for the server to catch up before the item is used. */
const SYNC_TICKS = 1
/** At most how many ticks for a moved item to show up in its slot. */
const ARRIVE_TICKS = 20

/**
 * Whether the last selection was a synced one (MoveTo select with sync) and nothing changed the
 * selected slot since: then the server knows what's held, and a synced selection that's
 * satisfied already can quit early.
 */
let synced = false

/** Selects hotbar slot `index` (0-8) the client's way: no waiting, the server may lag behind. */
function select_index(index) {
    if (open().getSelectedHotbarSlotIndex() !== index) synced = false
    open().setSelectedHotbarSlotIndex(index)
}

/** The open inventory (the player's own when no menu is open). */
function open() {
    return Player.openInventory()
}

/** Slot indices of these sections of the open inventory, e.g. slots("hotbar"). */
function slots(...sections) {
    const map = open().getMap()
    const result = []
    for (const section of sections) {
        const section_slots = map.get(section)
        if (section_slots) result.push(...Array.from(section_slots))
    }
    return result
}

/** Slot indices holding `wanted` (a description), within `sections`; the stack it prefers first (see item.prefer). */
function find(wanted, sections = PLAYER) {
    const inv = open()
    const found = slots(...sections).filter(slot => wanted.matches(inv.getSlot(slot)))
    if (wanted.preferences.length > 0) found.sort((a, b) => wanted.compare(inv.getSlot(a), inv.getSlot(b)))
    return found
}

/** A player slot (not `target`) whose stack `wanted` prefers over the one in `target`, the best one; undefined when there is none. */
function better(wanted, target) {
    if (!wanted || wanted.preferences.length === 0) return undefined
    const inv = open()
    const current = inv.getSlot(target)
    return find(wanted).find(slot => slot !== target && wanted.compare(inv.getSlot(slot), current) < 0)
}

/** Whether `target` holds what `wanted` asks for, and nothing better is carried (see item.prefer). */
function settled(wanted, target) {
    return fits(wanted, open().getSlot(target)) && better(wanted, target) === undefined
}

/** The stacks in `sections`. */
function stacks(sections = PLAYER) {
    const inv = open()
    return slots(...sections).map(slot => inv.getSlot(slot))
}

/** How many of an item (or, for an entry, its measure: count or usable durability). */
function count(wanted, sections = PLAYER) {
    const entry = wanted instanceof item.Entry ? wanted : item.of(wanted).times(0)
    return entry.value_of(stacks(sections))
}

/** The entries of `list` that are short, each with the amount still missing. */
function missing(list, sections = PLAYER) {
    const current = stacks(sections)
    const short = []
    for (const entry of item.list(list).combined()) {
        const have = entry.value_of(current)
        if (have < entry.amount) short.push(entry.with_amount(entry.amount - have))
    }
    return short
}

/** Whether nothing on `list` is missing. */
function has(list, sections = PLAYER) {
    return missing(list, sections).length === 0
}

/** Whether every main and hotbar slot holds something. */
function full() {
    return stacks(["main", "hotbar"]).every(stack => !stack.isEmpty())
}

/** How many more items like `stack` fit in the main and hotbar slots: in empty ones, and on stacks of it. */
function room(stack) {
    const size = stack.getMaxCount()
    return stacks(["main", "hotbar"]).reduce((sum, other) => {
        if (other.isEmpty()) return sum + size
        if (!other.isItemEqual(stack) || !other.isNBTEqual(stack)) return sum
        return sum + Math.max(0, size - other.getCount())
    }, 0)
}

/** Waits `n` ticks (default: the time to give the server after an inventory action). Use with yield*. */
function* pause(n = ACTION_TICKS) {
    yield* wait.ticks(n)
}

/**
 * Swaps the stacks in slots `a` and `b` through the cursor: picks up a, puts it down on b (picking
 * up what was there), puts that back on a. Use with yield*.
 */
function* swap(a, b) {
    open().click(a)
    yield* pause()
    open().click(b)
    yield* pause()
    open().click(a)
}

/** Condition: carries everything on `list`. */
class Has extends ConditionNode {
    constructor(list, sections = PLAYER) {
        super(() => has(list, sections))
    }
}

/** Drops every stack matching `wanted`. */
class DropAll extends ActionNode {
    constructor(wanted, sections = PLAYER) {
        super()
        this.wanted = item.of(wanted)
        this.sections = sections
    }

    *run() {
        for (const slot of find(this.wanted, this.sections)) {
            open().dropSlot(slot, true)
            yield* pause()
        }
    }
}

/**
 * Drops whole stacks of `wanted` (one click each, never item by item), keeping the `keep` fullest
 * stacks (default 1), whatever their size.
 */
class DropStacksBut extends ActionNode {
    constructor(wanted, keep = 1, sections = PLAYER) {
        super()
        this.wanted = item.of(wanted)
        this.keep = keep
        this.sections = sections
    }

    *run() {
        const size = (slot) => open().getSlot(slot).getCount()
        // fullest first (ties: the preferred one, as find orders them); those stay
        const slots = find(this.wanted, this.sections)
            .map((slot, order) => ({ slot, order, count: size(slot) }))
            .sort((a, b) => b.count - a.count || a.order - b.order)
        for (const { slot } of slots.slice(this.keep)) {
            open().dropSlot(slot, true)
            yield* pause()
        }
    }
}

/**
 * Combines the partial stacks of `wanted` in the player's inventory: picks up the smallest, puts
 * it on the fullest one of the same item, and puts back what didn't fit; until no two can be
 * combined. Each move empties a stack or fills one, so it ends.
 */
class Combine extends ActionNode {
    constructor(wanted, sections = ["main", "hotbar"]) {
        super()
        this.wanted = item.of(wanted)
        this.sections = sections
    }

    /** [source, target]: the smallest partial stack and the fullest one it can go on; or null. */
    pair() {
        const inv = open()
        const partial = find(this.wanted, this.sections)
            .filter(slot => inv.getSlot(slot).getCount() < inv.getSlot(slot).getMaxCount())
            .sort((a, b) => inv.getSlot(b).getCount() - inv.getSlot(a).getCount()) // fullest first
        for (const target of partial) {
            const onto = inv.getSlot(target)
            for (const source of [...partial].reverse()) {
                const stack = inv.getSlot(source)
                if (source !== target && stack.isItemEqual(onto) && stack.isNBTEqual(onto)) return [source, target]
            }
        }
        return null
    }

    *run() {
        for (let moves = 0; moves < 64; moves++) { // (ends well before: just a bound)
            const pair = this.pair()
            if (!pair) return
            const [source, target] = pair
            open().click(source)
            yield* pause()
            open().click(target)
            yield* pause()
            if (!open().getHeld().isEmpty()) { // what didn't fit goes back
                open().click(source)
                yield* pause()
            }
        }
    }
}

/** Whether `stack` is what `wanted` asks for: a match, or for null (an empty slot) nothing. */
function fits(wanted, stack) {
    return wanted === null ? (!stack || stack.isEmpty()) : wanted.matches(stack)
}

/** A description for `wanted`, keeping null (an empty slot) as null. */
function wanted_of(wanted) {
    return wanted === null ? null : item.of(wanted)
}

/**
 * Puts an item matching `wanted` in slot `index` of `scope` (a section: "hotbar" by default,
 * or e.g. "main"): the one it prefers most (see item.prefer). Succeeds right away if one is
 * there already and no preferred one is carried. Fails when there's none, or it didn't arrive.
 *
 * With select (hotbar only) it also makes that the held slot:
 *   1. satisfied already (selected, holding the best match): done. With sync, only when the
 *      last selection was synced too; otherwise it selects another slot first (waiting as
 *      below), as selecting the selected slot again sends the server nothing
 *   2. swaps the item into the slot and selects it
 *   3. waits up to SELECT_TICKS (1) for that to show, ending as soon as it does
 *   4. with sync (default): SYNC_TICKS (1) more, so the server has caught up before it's used
 *      (mining with an item it doesn't think is held makes the blocks come back)
 * With wanted = null it empties the slot instead (moving what's there to an empty slot); it
 * fails when there's no empty slot.
 */
class MoveTo extends ActionNode {
    constructor(wanted, index = 0, { scope = "hotbar", select = false, sync = true } = {}) {
        super()
        this.wanted = wanted_of(wanted)
        this.index = index
        this.scope = scope
        this.select = select && scope === "hotbar"
        this.sync = sync
    }

    get what() {
        return this.wanted === null ? "empty slot" : String(this.wanted)
    }

    *run() {
        const target = slots(this.scope)[this.index]
        if (target === undefined) throw new Error(`No slot ${this.index} in ${this.scope}`)

        const selected = () => open().getSelectedHotbarSlotIndex() === this.index
        if (this.select && selected() && settled(this.wanted, target)) {
            if (!this.sync || synced) return
            // selecting it again would send nothing: another slot first, so the server sees a change
            select_index((this.index + 1) % 9)
            yield* wait.until(() => !selected(), SELECT_TICKS)
            yield* wait.ticks(SYNC_TICKS)
        }

        if (!settled(this.wanted, target)) {
            synced = false
            // for an empty slot: swap with an empty one, which moves the item there; otherwise the
            // best match (one is there, but a preferred one is carried: that one)
            const source = this.wanted === null
                ? slots("main", "hotbar").find(slot => slot !== target && fits(null, open().getSlot(slot)))
                : find(this.wanted).find(slot => slot !== target)
            if (source === undefined) throw new Error(`No ${this.what} in the inventory`)

            if (this.scope === "hotbar") open().swapHotbar(source, this.index)
            else yield* swap(source, target)

            if (!(yield* wait.until(() => settled(this.wanted, target), ARRIVE_TICKS)))
                throw new Error(`${this.what} didn't arrive in ${this.scope} slot ${this.index}`)
        }

        if (this.select) {
            select_index(this.index)
            yield* wait.until(() => selected() && settled(this.wanted, target), SELECT_TICKS)
            if (this.sync) {
                yield* wait.ticks(SYNC_TICKS)
                synced = true
            }
        }
    }
}

/**
 * Holds an item matching `wanted` in hotbar `slot` while its child runs. Before every tick it
 * checks the slot is still selected and holds a match; if not (used up, broken, worn below a
 * durability minimum, moved), it pauses the child and puts a new one there first: the one
 * `wanted` prefers most (see item.prefer).
 * With prefer = "once" (default) that choice is made only then, when it switches: a match
 * that's held stays held. With prefer = "tick" it's checked every tick, switching as soon as a
 * preferred one is carried (e.g. after a restock).
 * It selects with MoveTo (sync by default, see there): once when it starts, so a synced
 * selection is made before the child acts, and again whenever the check above fails.
 * Fails, halting the child, when there's none left.
 * With wanted = null it holds nothing: slot `slot` selected and kept empty (bare hands).
 *
 *   new inventory.Holding(item("axe").durability(10), 0, new SequenceNode(...))
 *   new inventory.Holding(item.tools.axe, 0, child, { prefer: "tick" })   always the best axe
 *   new inventory.Holding(null, 8, child)                 empty hand, in hotbar slot 8
 *   new inventory.Holding(item.tools.axe, 0, child, { sync: false })   the client's way
 */
class Holding extends BaseNode {
    /** Whether the mover is busy: once started, it runs until done. */
    moving = false
    /** Whether the mover ran since this node started (it always runs once at the start). */
    started = false

    /** @param {{ prefer?: "once" | "tick", sync?: boolean }} [options] */
    constructor(wanted, slot, child = null, { prefer = "once", sync = true } = {}) {
        super()
        if (prefer !== "once" && prefer !== "tick") throw new Error(`Holding: prefer must be "once" or "tick", not ${prefer}`)
        this.wanted = wanted_of(wanted)
        this.slot = slot
        this.child = child
        this.prefer = prefer
        this.mover = new MoveTo(this.wanted, slot, { select: true, sync })
    }

    is_held() {
        const inv = open()
        const target = slots("hotbar")[this.slot]
        if (inv.getSelectedHotbarSlotIndex() !== this.slot || target === undefined) return false
        return this.prefer === "tick" ? settled(this.wanted, target) : fits(this.wanted, inv.getSlot(target))
    }

    tick() {
        if (this.moving || !this.started || !this.is_held()) {
            const status = tick_node(this.mover)
            this.moving = status === Status.RUNNING
            if (status === Status.RUNNING) return status
            this.started = true
            if (status === Status.FAILURE) {
                this.started = false
                this.child?.halt()
                return status
            }
        }
        const status = tick_child(this)
        if (status !== Status.RUNNING) this.started = false // the next run selects again first
        return status
    }

    halt() {
        this.mover.halt()
        this.moving = false
        this.started = false
        this.child?.halt()
    }
}

/** How many ticks Craft waits for the result to show in the output slot (lag). */
const CRAFT_RESULT_TICKS = 20
/** With Craft's `all`: how many crafts in a row may not work out before it gives up. */
const CRAFT_MAX_MISSES = 5
/** The most crafts one click with Craft's `stack` can put in the grid: a stack of each ingredient. */
const CRAFT_STACK = 64

/**
 * Crafts `wanted` with the recipe book (the 2x2 grid, or a crafting table that's open) and
 * takes the result. Once, or with `until` as long as fewer than that are carried, or with `all`
 * until the ingredients run out. With stack, crafts as many as one click allows. Fails when it
 * can't be crafted (with `all`: never for running out).
 * With drop, the result is dropped straight from the output slot instead of taken, so a full
 * inventory doesn't stop it (e.g. standing on a pile of ingredients that keeps refilling it).
 * Drop doesn't go with `until`, which counts what's carried.
 *
 * Without drop it never crafts more than fits in the inventory (the rest would be dropped): when a
 * whole stack of crafts may not fit, it puts in as many as do (and as `until` needs) one by one.
 * Fails when not even one fits.
 *
 * With `all` a craft that doesn't work out (no result within CRAFT_RESULT_TICKS, not dropped, not
 * arrived) is shrugged off and it simply crafts again: lag and stray clicks happen. It only stops
 * when the ingredients run out, or after CRAFT_MAX_MISSES of those in a row (then it says so, and
 * succeeds).
 */
class Craft extends ActionNode {
    constructor(wanted, { stack = false, until = null, all = false, drop = false } = {}) {
        super()
        if (drop && until !== null) throw new Error("Craft: drop doesn't go with until")
        this.wanted = item.of(wanted)
        this.stack = stack
        this.until = until
        this.all = all
        this.drop = drop
    }

    *run() {
        let first = true
        let misses = 0 // crafts in a row that didn't work out (only counted with `all`)
        /** A craft didn't work out: with `all`, try again (up to CRAFT_MAX_MISSES in a row); else fail. */
        const missed = (message) => {
            if (!this.all) throw new Error(message)
            misses++
            if (misses < CRAFT_MAX_MISSES) return false
            logger.info(`§e[bot] Stopped crafting ${this.wanted}: ${message} (${misses} times in a row)`)
            return true
        }

        while (this.all || (this.until === null ? first : count(this.wanted) < this.until)) {
            first = false
            const before = count(this.wanted)

            const inv = open()
            // one that can be crafted first: item("_planks") also matches oak planks with only spruce logs carried
            const matching = Array.from(inv.getCraftableRecipes()).filter(r => this.wanted.matches(r.getOutput()))
            const recipe = matching.find(r => r.canCraft()) ?? matching[0]
            if (this.all && (!recipe || !recipe.canCraft())) return // used up what there was
            if (!recipe || !recipe.canCraft()) throw new Error(`Can't craft ${this.wanted}: missing ingredients`)

            const output = recipe.getOutput()
            const per_craft = output.getCount()
            const fit = this.drop ? Infinity : Math.floor(room(output) / per_craft)
            if (fit < 1) {
                if (missed(`no room for ${this.wanted}, inventory full`)) return
                continue
            }
            if (this.stack && fit < CRAFT_STACK) {
                // each adds one craft's ingredients to the grid; without any left it does nothing
                const wanted = this.until === null ? CRAFT_STACK : Math.ceil((this.until - before) / per_craft)
                for (let i = 0; i < Math.min(fit, wanted); i++) {
                    recipe.craft(false)
                    yield* pause(1)
                }
                yield* pause()
            } else recipe.craft(this.stack)
            // the result shows in the output slot once the server has it: give lag some time
            if (!(yield* wait.until(() => this.wanted.matches(inv.getSlot(0)), CRAFT_RESULT_TICKS))) {
                if (missed(`crafting ${this.wanted} gave no result`)) return
                continue
            }

            if (this.drop) {
                inv.dropSlot(0, true) // drop the result: as many as the grid makes
                yield* pause(5)
                if (this.wanted.matches(inv.getSlot(0))) {
                    if (missed(`crafted ${this.wanted} couldn't be dropped`)) return
                    continue
                }
                misses = 0
                continue
            }
            inv.quick(0) // take the result
            yield* pause(5)

            if (count(this.wanted) <= before) {
                if (missed(`crafted ${this.wanted} didn't arrive; inventory full?`)) return
                continue
            }
            misses = 0
        }
    }
}

/** The player's slots items can be moved to and from a container with. */
const STORAGE = ["main", "hotbar"]

function require_container() {
    if (!menu.is_open(menu.CHESTS)) throw new Error("No container open")
}

/**
 * With a container open: moves stacks matching `wanted` into it, as long as more than `keep`
 * stay carried. Whole stacks only, so a stack that would go below `keep` stays.
 * Fails when the container is full.
 */
class Store extends ActionNode {
    constructor(wanted, { keep = 0 } = {}) {
        super()
        this.wanted = item.of(wanted)
        this.keep = keep
    }

    *run() {
        require_container()
        for (const slot of find(this.wanted, STORAGE).reverse()) { // the preferred ones stay
            const in_slot = open().getSlot(slot).getCount()
            if (count(this.wanted, STORAGE) - in_slot < this.keep) continue

            open().quick(slot)
            yield* pause()
            if (!open().getSlot(slot).isEmpty()) throw new Error(`The container is full; couldn't store all ${this.wanted}`)
        }
    }
}

/**
 * With a container open: takes what's missing from `list` out of it. Whole stacks, so it can
 * take up to one stack more than asked. Fails, naming what's still missing, when the container
 * doesn't have enough or the inventory is full; with `partial`, takes what it can and succeeds.
 */
class Take extends ActionNode {
    constructor(list, { partial = false } = {}) {
        super()
        this.list = item.list(list)
        this.partial = partial
    }

    *run() {
        require_container()
        for (const entry of this.list.combined()) {
            for (const slot of find(entry.item, ["container"])) {
                if (entry.value_of(stacks(STORAGE)) >= entry.amount) break

                open().quick(slot)
                yield* pause()
                if (!open().getSlot(slot).isEmpty()) break // inventory full
            }
        }

        const short = missing(this.list, STORAGE)
        if (short.length > 0 && !this.partial) throw new Error(`Couldn't take ${short.join(", ")}`)
    }
}

/** The item id in `stack`, or null for an empty slot. */
function id_of(stack) {
    return !stack || stack.isEmpty() ? null : stack.getItemId()
}

/**
 * The layout of the player's inventory: which item (id) is in each slot, and the selected
 * hotbar slot. Slots are kept by section and position, so it can be restored with a menu open.
 */
function layout(sections = PLAYER) {
    const inv = open()
    return {
        selected: inv.getSelectedHotbarSlotIndex(),
        slots: sections.flatMap(section => slots(section).map((slot, index) => ({ section, index, id: id_of(inv.getSlot(slot)) }))),
    }
}

/**
 * Puts the items back as in `saved` (from layout()). Only by item: counts and durability may
 * differ, and what was used up stays gone. A slot that was empty is left as it is; a slot that
 * holds its item already is never touched. Use with yield*. Best effort: what can't be put back
 * stays where it is.
 */
function* restore(saved) {
    if (!open().getHeld().isEmpty()) return // something on the cursor: clicks would mix it in

    const slot_of = (entry) => slots(entry.section)[entry.index]
    const id_at = (entry) => slot_of(entry) === undefined ? undefined : id_of(open().getSlot(slot_of(entry)))
    for (const entry of saved.slots) {
        if (entry.id === null || slot_of(entry) === undefined || id_at(entry) === entry.id) continue

        // a stack of it in a slot where it doesn't belong (so no slot that's right is disturbed)
        const source = saved.slots.find(other => other !== entry && other.id !== entry.id && id_at(other) === entry.id)
        if (!source) continue // used up, or dropped

        const [from, to] = [slot_of(source), slot_of(entry)]
        synced = false // what's held may change
        if (entry.section === "hotbar") open().swapHotbar(from, entry.index)
        else if (source.section === "hotbar") open().swapHotbar(to, source.index)
        else yield* swap(from, to)

        yield* wait.until(() => id_at(entry) === entry.id, ARRIVE_TICKS)
        yield* pause()
    }

    if (saved.selected >= 0 && saved.selected <= 8) select_index(saved.selected)
}

/**
 * Remembers the inventory layout when it starts and, once its child is done (SUCCESS or
 * FAILURE), puts the items back in their slots (see restore) and selects the same hotbar slot;
 * then gives the child's status. Halting it forgets the layout without restoring.
 *
 *   new inventory.KeepLayout(work)
 */
class KeepLayout extends BaseNode {
    /** The layout when it started; null before. */
    saved = null
    /** The child's status while restoring; null before that. */
    result = null

    constructor(child = null, sections = PLAYER) {
        super()
        this.child = child
        this.sections = sections
        const node = this
        this.restorer = new ActionNode(function* restore_layout() { yield* restore(node.saved) })
    }

    tick() {
        if (this.result === null) {
            if (this.saved === null) this.saved = layout(this.sections)
            const status = tick_child(this)
            if (status === Status.RUNNING) return status
            this.result = status
        }

        if (tick_node(this.restorer) === Status.RUNNING) return Status.RUNNING
        const result = this.result
        this.saved = null
        this.result = null
        return result
    }

    halt() {
        this.child?.halt()
        this.restorer.halt()
        this.saved = null
        this.result = null
    }
}

/** The player's hunger, 0..20 (20 is full). */
function food_level() {
    return Player.getPlayer()?.getFoodLevel() ?? 20
}

/** Hunger (0..20) below which the bot eats: half full. */
const EAT_BELOW = 10
/** It eats until hunger is above this. */
const EAT_UNTIL_ABOVE = 14

/**
 * Eats `food` (held in hotbar `slot`; default item.food: cooked porkchop, steak, baked potato
 * or bread) when hunger is below `below` (default half full), until it's at least `until`
 * (default: above 14).
 * Succeeds right away when not hungry; fails when there's no food, or eating doesn't help.
 *
 *   new inventory.Eat()
 *   new inventory.Eat(item("baked_potato"))
 */
class Eat extends BehaviourNode {
    constructor(food = item.food, { below = EAT_BELOW, until = EAT_UNTIL_ABOVE + 1, slot = 8 } = {}) {
        super({
            goal: () => food_level() >= resolve(until),
            repeat: 10, // one bite per run
        }, new SequenceNode(
            // selected once, not with Holding: eating the last one would look like running out
            new MoveTo(food, slot, { select: true }),
            new input.Hold(USE, new wait.Ticks(36)),
        ))
        this.below = below
    }

    *run() {
        if (food_level() >= resolve(this.below)) return Status.SUCCESS // not hungry
        return yield* super.run()
    }
}

module.exports = {
    PLAYER,
    EAT_BELOW,
    open,
    slots,
    find,
    count,
    missing,
    has,
    full,
    room,
    pause,
    select_index,
    Has,
    DropAll,
    DropStacksBut,
    Combine,
    MoveTo,
    Holding,
    Craft,
    Store,
    Take,
    layout,
    restore,
    KeepLayout,
    food_level,
    Eat,
}
