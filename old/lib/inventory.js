/*
 * Shopping lists: a set of items with the amount of each you want to carry.
 *
 *   const list = bot.inventory.list([
 *       ["oak_sapling", 64],
 *       [bot.item.axe(), 1],
 *       [bot.item.of("bone_meal"), 192],
 *   ])
 *   // or: bot.inventory.list({ oak_sapling: 64, bone_meal: 192 })
 *
 *   bot.inventory.has(list)       // does the player carry everything?
 *   bot.inventory.missing(list)   // [{item, count}] still short
 *   bot.inventory.take(list)      // open the chest being looked at and take what is missing
 *
 * Every function accepts a raw definition as well as the result of list().
 */

/** Player storage that counts as "having" an item. */
const HAVE_SECTIONS = ["main", "hotbar", "offhand"]
/** Player storage that items taken from a chest can go into. */
const STORE_SECTIONS = ["main", "hotbar"]

module.exports = {
    /**
     * Normalize a shopping list definition.
     * @param {Array<[string | object, number]> | Record<string, number>} entries
     *   item name or item (from bot.item) with the wanted amount
     * @returns {{item: object, count: number}[]}
     */
    list(entries) {
        if (entries.is_shopping_list) return entries

        const pairs = Array.isArray(entries) ? entries : Object.entries(entries)
        const result = pairs.map(entry => {
            const [item, count] = Array.isArray(entry) ? entry : [entry.item, entry.count]
            if (!Number.isInteger(count) || count < 0) {
                throw new Error(`Shopping list: invalid amount ${count} for ${item}`)
            }
            return { item: typeof item === "string" ? bot.item.of(item) : item, count }
        })
        result.is_shopping_list = true
        return result
    },

    /**
     * How much of each entry the player carries.
     * @returns {{item: object, wanted: number, have: number, missing: number}[]}
     */
    status(list) {
        const player = bot.menu.slots(...HAVE_SECTIONS)
        return module.exports.list(list).map(({ item, count }) => {
            const have = bot.item.count(item, player)
            return { item, wanted: count, have, missing: Math.max(0, count - have) }
        })
    },

    /** @returns {{item: object, count: number}[]} the entries the player is short of, with the shortfall */
    missing(list) {
        return module.exports.status(list)
            .filter(s => s.missing > 0)
            .map(s => ({ item: s.item, count: s.missing }))
    },

    /** @returns {boolean} whether the player carries everything on the list */
    has(list, log_missing = false) {
        const missing = module.exports.missing(list)
        if (log_missing && missing.length > 0) {
            bot.logger.info("Missing: " + missing.map(m => `${m.count}x ${m.item}`).join(", "))
        }
        return missing.length === 0
    },

    /**
     * Take what is missing from the list out of a chest. Opens the chest being looked at, unless a
     * container is already open. When the inventory can't hold everything, free slots are shared out
     * evenly: one stack per item in turn, so 5 free slots for A (needs 5) and B (needs 2) gives 3 A, 2 B.
     * Never takes more than the list asks for.
     * @param {boolean} close close the chest afterwards
     * @returns {boolean} whether the player now carries everything on the list
     */
    take(list, close = true) {
        list = module.exports.list(list)

        if (!bot.menu.is_in(bot.menu.CHESTS) && !bot.menu.try_open(bot.menu.CHESTS)) {
            throw new Error("Couldn't open a chest to take the shopping list from")
        }

        for (const { item, count } of plan(list)) {
            take_item(item, count)
        }

        const done = module.exports.has(list, true)
        if (close) bot.menu.exit_menu()
        return done
    },
}

/**
 * Decide how many of each missing item to take, given what the chest holds and the free space.
 * @returns {{item: object, count: number}[]}
 */
function plan(list) {
    const inv = bot.inv()
    const container = bot.menu.slots("container")
    const store = bot.menu.slots(...STORE_SECTIONS)
    let free = store.filter(i => inv.getSlot(i).isEmpty()).length

    const entries = module.exports.missing(list).map(({ item, count }) => {
        const in_chest = bot.item.find(item, container)
        const available = in_chest.reduce((sum, i) => sum + inv.getSlot(i).getCount(), 0)
        const want = Math.min(count, available)
        const max = in_chest.length > 0 ? inv.getSlot(in_chest[0]).getMaxCount() : 64

        // room left in partial stacks already carried takes no new slot
        const room = bot.item.find(item, store)
            .reduce((sum, i) => sum + inv.getSlot(i).getMaxCount() - inv.getSlot(i).getCount(), 0)

        return { item, want, max, room, slots_needed: Math.ceil(Math.max(0, want - room) / max), slots: 0 }
    })

    // hand out free slots one at a time, round robin, to items that still need some
    let wanting = entries.filter(e => e.slots < e.slots_needed)
    while (free > 0 && wanting.length > 0) {
        for (const e of wanting) {
            if (free === 0) break
            e.slots++
            free--
        }
        wanting = wanting.filter(e => e.slots < e.slots_needed)
    }

    return entries
        .map(e => ({ item: e.item, count: Math.min(e.want, e.room + e.slots * e.max) }))
        .filter(e => e.count > 0)
}

/** Move exactly `amount` of `item` from the open container into the player's storage. */
function take_item(item, amount) {
    const container = bot.menu.slots("container")
    const store = bot.menu.slots(...STORE_SECTIONS)
    const target = bot.item.count(item, store) + amount

    for (const from of bot.item.find(item, container)) {
        const left = target - bot.item.count(item, store)
        if (left <= 0) break

        if (bot.inv().getSlot(from).getCount() <= left) {
            bot.inv().quick(from)
            Client.waitTick(3)
        } else {
            take_partial(item, from, left, store)
        }
    }
}

/** Pick up the stack at `from`, place `amount` one by one into the player's storage, put the rest back. */
function take_partial(item, from, amount, store) {
    const inv = bot.inv()
    const max = inv.getSlot(from).getMaxCount()

    inv.click(from)
    Client.waitTick(2)

    let left = amount
    while (left > 0) {
        const dest = destination(item, store, max)
        if (dest === null) break

        const room = max - inv.getSlot(dest).getCount()
        const n = Math.min(left, room)
        for (let i = 0; i < n; i++) {
            inv.click(dest, 1)
            Client.waitTick(1)
        }
        left -= n
    }

    inv.click(from)
    Client.waitTick(3)
}

/** A player slot to put `item` in: a partial stack of it first, else an empty slot. */
function destination(item, store, max) {
    const inv = bot.inv()
    const partial = bot.item.find(item, store).find(i => inv.getSlot(i).getCount() < max)
    if (partial !== undefined) return partial

    const empty = store.find(i => inv.getSlot(i).isEmpty())
    return empty ?? null
}
