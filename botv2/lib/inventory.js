/*
 * The player's inventory: counting and moving items described with lib/item.js.
 *
 * Functions, for conditions and your own nodes:
 *   inventory.count(item("axe"))                       how many
 *   inventory.count(item("axe").uses(0))               how much usable durability
 *   inventory.missing(list)                            entries that are short, with the shortfall
 *   inventory.has(list)                                whether nothing is missing
 *
 * Nodes:
 *   new inventory.Has(list)                            condition: carries everything on the list
 *   new inventory.DropAll(item("dirt"))                drop every matching stack
 *   new inventory.DropAllBut(item("dirt"), 64)         drop until 64 are left
 *   new inventory.MoveTo(item("axe"), 0)               put one in hotbar slot 0
 *   new inventory.MoveTo(item("axe"), 0, { select: true })                  ...and hold it
 *   new inventory.MoveTo(item("axe"), 5, { scope: "main" })                 main inventory slot 5
 *   new inventory.Craft(item("oak_planks"))            craft once
 *   new inventory.Craft(item("oak_planks"), { stack: true, until: 128 })    until 128 are carried
 *
 * Anywhere a list is taken, an entry, an item or an id works too (meaning one of it).
 */

/** The player's own storage. */
const PLAYER = ["main", "hotbar", "offhand"]
/** How long to give the server after an inventory action. */
const ACTION_MS = 150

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

/** Slot indices holding `wanted` (a description), within `sections`. */
function find(wanted, sections = PLAYER) {
    const inv = open()
    return slots(...sections).filter(slot => wanted.matches(inv.getSlot(slot)))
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

/** Wait `ms` milliseconds. Use with yield*. */
function* pause(ms = ACTION_MS) {
    const until = runner.time() + ms
    while (runner.time() < until) yield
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

/** Drops items matching `wanted` until `keep` are left: whole stacks first, then one by one. */
class DropAllBut extends ActionNode {
    constructor(wanted, keep, sections = PLAYER) {
        super()
        this.wanted = item.of(wanted)
        this.keep = keep
        this.sections = sections
    }

    *run() {
        for (const slot of find(this.wanted, this.sections)) {
            const excess = count(this.wanted, this.sections) - this.keep
            if (excess <= 0) return

            const in_slot = open().getSlot(slot).getCount()
            if (in_slot <= excess) {
                open().dropSlot(slot, true)
                yield* pause()
            } else {
                for (let i = 0; i < excess; i++) {
                    open().dropSlot(slot, false)
                    yield* pause()
                }
            }
        }
    }
}

/**
 * Puts an item matching `wanted` in slot `index` of `scope` (a section: "hotbar" by default,
 * or e.g. "main"). Succeeds right away if one is there already. With select (hotbar only),
 * also makes that the held slot. Fails when there's none, or it didn't arrive.
 */
class MoveTo extends ActionNode {
    constructor(wanted, index = 0, { scope = "hotbar", select = false } = {}) {
        super()
        this.wanted = item.of(wanted)
        this.index = index
        this.scope = scope
        this.select = select
    }

    *run() {
        const target = slots(this.scope)[this.index]
        if (target === undefined) throw new Error(`No slot ${this.index} in ${this.scope}`)

        if (!this.wanted.matches(open().getSlot(target))) {
            const source = find(this.wanted).find(slot => slot !== target)
            if (source === undefined) throw new Error(`No ${this.wanted} in the inventory`)

            if (this.scope === "hotbar") {
                open().swapHotbar(source, this.index)
            } else {
                // pick up, put down (swapping with what was there), put that back
                open().click(source)
                yield* pause()
                open().click(target)
                yield* pause()
                open().click(source)
            }

            const deadline = runner.time() + 1000
            while (!this.wanted.matches(open().getSlot(target))) {
                if (runner.time() > deadline) throw new Error(`${this.wanted} didn't arrive in ${this.scope} slot ${this.index}`)
                yield
            }
        }

        if (this.select && this.scope === "hotbar") {
            open().setSelectedHotbarSlotIndex(this.index)
        }
    }
}

/**
 * Crafts `wanted` with the recipe book (the 2x2 grid, or a crafting table that's open) and
 * takes the result. Once, or with `until` as long as fewer than that are carried. With
 * stack, crafts as many as one click allows. Fails when it can't be crafted.
 */
class Craft extends ActionNode {
    constructor(wanted, { stack = false, until = null } = {}) {
        super()
        this.wanted = item.of(wanted)
        this.stack = stack
        this.until = until
    }

    *run() {
        let first = true
        while (this.until === null ? first : count(this.wanted) < this.until) {
            first = false
            const before = count(this.wanted)

            const inv = open()
            const recipe = Array.from(inv.getCraftableRecipes())
                .find(r => this.wanted.matches(r.getOutput()))
            if (!recipe || !recipe.canCraft()) throw new Error(`Can't craft ${this.wanted}: missing ingredients`)

            recipe.craft(this.stack)
            yield* pause()
            inv.quick(0) // take the result
            yield* pause(250)

            if (count(this.wanted) <= before) throw new Error(`Crafted ${this.wanted} didn't arrive; inventory full?`)
        }
    }
}

module.exports = {
    PLAYER,
    slots,
    find,
    count,
    missing,
    has,
    Has,
    DropAll,
    DropAllBut,
    MoveTo,
    Craft,
}
