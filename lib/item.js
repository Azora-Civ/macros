/*
 * Describing items, and lists of how much of them you want.
 *
 * A description matches item stacks. Each method returns a new description, so a base
 * description can be shared:
 *
 *   item("axe")                              any item whose id contains "axe"
 *   item("diamond_axe").enchant("efficiency", 5).durability(10)
 *   item("cobblestone").compacted()          compacted (lore "Compacted Item"); .compacted(false): not
 *   item("paper").named("Ticket")            this custom name; .named(): any; .named(false): none
 *   item("melon").exact()                    only minecraft:melon, not melon_slice
 *   item("diamond_pickaxe").enchanted(false) without enchantments
 *   item("bucket").exact().stacked(3)        only stacks of 3 or more
 *   item.tools.axe                           any uncompacted axe, best first (see below)
 *
 * Which of the matching stacks to use first (inventory.MoveTo, Holding, Take pick the best one):
 *
 *   item("axe").prefer(item.by.tier, item.by.enchant("efficiency"), item.by.durability.lowest)
 *                                            highest tier, ties by highest Efficiency, then
 *                                            the most worn one (to use that up first)
 *   item("bread").prefer(stack => stack.getCount())     any score: a function stack -> number,
 *                                            highest first
 *
 * Amounts, for lists:
 *
 *   item("oak_sapling").times(64)            64 items
 *   item("axe").uses(500)                    tools with 500 durability in total, keeping
 *                                            item.RESERVE (10) per tool so none breaks
 *
 *   const list = item.list(
 *       item("oak_sapling").times(64),
 *       item("axe").uses(500),
 *       ["bone_meal", 192],                  // [item or id, count] works too
 *   )
 *   list.combined()                          entries for the same item and measure added up
 */

/** Durability kept free per tool when counting uses, so a tool never gets used up. */
const RESERVE = 10

/** "efficiency" -> "minecraft:efficiency"; ids that already have a namespace stay as they are. */
function enchant_id(name) {
    name = name.toLowerCase().replace(/ /g, "_")
    return name.includes(":") ? name : "minecraft:" + name
}

class Item {
    /** @param {string} id part of the item id to look for, e.g. "axe" or "minecraft:oak_log" */
    constructor(id) {
        this.id = id
        /** @type {undefined | boolean | string} undefined: don't care */
        this.custom_name = undefined
        /** @type {undefined | boolean} undefined: don't care */
        this.is_compacted = undefined
        this.min_durability = 0
        /** Only stacks of at least this many items. */
        this.min_stack = 1
        /** @type {[string, number][]} enchantment id, minimum level */
        this.enchants = []
        /** @type {undefined | boolean} undefined: don't care */
        this.is_enchanted = undefined
        /** Whether the id must be exactly this one, not just contain it. */
        this.is_exact = false
        /** @type {((stack: any) => number)[]} scores to pick the best match by, see prefer() */
        this.preferences = []
    }

    /** A copy with some fields changed. */
    with(changes) {
        return Object.assign(Object.create(Item.prototype), this, changes)
    }

    /** Only the item with exactly this id ("melon" doesn't match "melon_slice" then). */
    exact(value = true) {
        return this.with({ is_exact: value })
    }

    /** Only enchanted items; false: only items without enchantments. */
    enchanted(value = true) {
        return this.with({ is_enchanted: value })
    }

    /** Only items with this custom name; true: any custom name; false: no custom name. */
    named(name = true) {
        return this.with({ custom_name: name })
    }

    /** Only compacted items; false: only items that aren't compacted. */
    compacted(value = true) {
        return this.with({ is_compacted: value })
    }

    /** Only items with at least `min` durability left (items without durability always match). */
    durability(min) {
        return this.with({ min_durability: min })
    }

    /**
     * Only stacks of at least `min` items: e.g. to stop using a stack before its last few, when
     * using one changes the stack and the server answers late (an empty bucket turning into a
     * full one in hand, then placed by the next click).
     */
    stacked(min) {
        return this.with({ min_stack: min })
    }

    /** Only items with this enchantment at `min_level` or higher. */
    enchant(name, min_level = 1) {
        return this.with({ enchants: [...this.enchants, [enchant_id(name), min_level]] })
    }

    /**
     * Which matching stack to use first. Each score is a function stack -> number, higher is
     * better; a tie goes to the next score (added after any earlier ones). It doesn't change what
     * matches. See item.by for common scores.
     * @param {...((stack: any) => number)} scores
     */
    prefer(...scores) {
        return this.with({ preferences: [...this.preferences, ...scores] })
    }

    /** For sorting matching stacks best first: negative when `a` is preferred over `b`, 0 for a tie. */
    compare(a, b) {
        for (const score of this.preferences) {
            const difference = score(b) - score(a)
            if (difference !== 0) return difference
        }
        return 0
    }

    /** An amount of this item: `count` items. */
    times(count) {
        return new Entry(this, count, "count")
    }

    /** An amount of this item: tools with `durability` uses in total, counting Unbreaking (RESERVE kept per tool). */
    uses(durability) {
        return new Entry(this, durability, "durability")
    }

    /** Whether an item stack (jsMacros ItemStackHelper) fits this description. */
    matches(stack) {
        if (!stack || stack.isEmpty()) return false
        const id = String(stack.getItemId())
        if (this.is_exact ? id !== (this.id.includes(":") ? this.id : "minecraft:" + this.id) : !id.includes(this.id)) return false

        if (this.custom_name !== undefined) {
            const name = stack.getName().getString()
            const has_custom = name !== stack.getDefaultName().getString()
            if (typeof this.custom_name === "string") {
                if (!has_custom || name !== this.custom_name) return false
            } else if (has_custom !== this.custom_name) {
                return false
            }
        }

        if (this.is_compacted !== undefined) {
            const lore = stack.getLore().map(line => line.withoutFormatting().getString())
            if (lore.includes("Compacted Item") !== this.is_compacted) return false
        }

        if (stack.getCount() < this.min_stack) return false

        if (this.min_durability > 0 && stack.getMaxDurability() > 0) {
            if (stack.getDurability() < this.min_durability) return false
        }

        for (const [id, level] of this.enchants) {
            const enchantment = stack.getEnchantment(id)
            if (!enchantment || enchantment.getLevel() < level) return false
        }

        if (this.is_enchanted !== undefined && Boolean(stack.isEnchanted()) !== this.is_enchanted) return false

        return true
    }

    /** The same for descriptions that match the same items; used to combine list entries. */
    key() {
        const enchants = [...this.enchants].sort((a, b) => a[0].localeCompare(b[0]))
        return JSON.stringify([this.id, this.is_exact, this.custom_name, this.is_compacted, this.is_enchanted, this.min_durability, this.min_stack, enchants])
    }

    /** e.g. `>10 Diamond Axe "Chopper" e5 u3 [C]` */
    toString() {
        const words = id => id.replace(/^.*:/, "").split("_").filter(Boolean)
        const parts = []
        if (this.min_durability > 0) parts.push(">" + this.min_durability)
        parts.push(words(this.id).map(w => w[0].toUpperCase() + w.slice(1)).join(" "))
        if (typeof this.custom_name === "string") parts.push(`"${this.custom_name}"`)
        // initial of each word + level: efficiency 5 -> e5, silk_touch 1 -> st1
        for (const [id, level] of this.enchants) parts.push(words(id).map(w => w[0]).join("") + level)
        if (this.is_compacted) parts.push("[C]")
        if (this.min_stack > 1) parts.push(`(stacks of ${this.min_stack}+)`)
        return parts.join(" ")
    }
}

/**
 * Uses per point of durability: Unbreaking N makes a tool lose durability only 1 in N+1 uses
 * (vanilla, tools). The expected value, not a guarantee: RESERVE covers bad luck.
 */
function unbreaking_factor(stack) {
    const enchantment = stack.getEnchantment("minecraft:unbreaking")
    return enchantment ? enchantment.getLevel() + 1 : 1
}

/** An amount of an item: `amount` items ("count") or uses of tools ("durability"), counting Unbreaking. */
class Entry {
    constructor(item, amount, measure = "count") {
        this.item = item
        this.amount = amount
        this.measure = measure
    }

    /** How much these stacks are worth for this entry: their count, or their usable durability. */
    value_of(stacks) {
        let total = 0
        for (const stack of stacks) {
            if (!this.item.matches(stack)) continue
            total += this.measure === "durability"
                ? Math.max(0, stack.getDurability() - RESERVE) * unbreaking_factor(stack) * stack.getCount()
                : stack.getCount()
        }
        return total
    }

    /** The same entry with another amount. */
    with_amount(amount) {
        return new Entry(this.item, amount, this.measure)
    }

    toString() {
        return this.measure === "durability"
            ? `${this.item} (${this.amount} uses)`
            : `${this.amount}x ${this.item}`
    }
}

/** A list of entries; the same item may appear more than once. */
class List {
    /** @param {Entry[]} entries */
    constructor(entries) {
        this.entries = entries
    }

    /** One entry per item and measure, with their amounts added up. */
    combined() {
        const merged = new Map()
        for (const entry of this.entries) {
            const key = entry.measure + ":" + entry.item.key()
            const existing = merged.get(key)
            merged.set(key, existing ? existing.with_amount(existing.amount + entry.amount) : entry)
        }
        return new List([...merged.values()])
    }

    /** This list with more entries added (or another list). */
    and(...entries) {
        return new List([...this.entries, ...to_entries(entries)])
    }

    [Symbol.iterator]() {
        return this.entries[Symbol.iterator]()
    }

    toString() {
        return this.entries.join(", ")
    }
}

/** An Item from an Item or an id. */
function to_item(value) {
    return value instanceof Item ? value : new Item(String(value))
}

/** Entries from Entries, Lists, [item or id, count] pairs, or Items (count 1). */
function to_entries(values) {
    const entries = []
    for (const value of values) {
        if (value instanceof Entry) entries.push(value)
        else if (value instanceof List) entries.push(...value.entries)
        else if (Array.isArray(value)) entries.push(to_item(value[0]).times(value[1]))
        else entries.push(to_item(value).times(1))
    }
    return entries
}

/** A description of items whose id contains `id`. */
function item(id) {
    return new Item(id)
}

/** Tool materials, worst to best: their tier is their index here. Gold mines fast but wears out quickest. */
const TIERS = Object.freeze(["wooden", "golden", "stone", "iron", "diamond", "netherite"])

/** The material of a tool stack ("diamond" for a diamond axe), or null when it isn't a tool of a known material. */
function material(stack) {
    if (!stack || stack.isEmpty()) return null
    const match = /^(?:.*:)?(\w+?)_(?:axe|pickaxe|shovel|hoe|sword)$/.exec(String(stack.getItemId()))
    return match && TIERS.includes(match[1]) ? match[1] : null
}

/** Common scores for Item.prefer(), higher is better. */
const by = Object.freeze({
    /** The tool's material: netherite best, wooden worst (see TIERS); -1 for anything else. */
    tier: stack => TIERS.indexOf(material(stack)),
    /** The level of an enchantment, 0 without it: by.enchant("efficiency"). */
    enchant: name => {
        const id = enchant_id(name)
        return stack => stack.getEnchantment(id)?.getLevel() ?? 0
    },
    durability: Object.freeze({
        /** The most durability left first. */
        highest: stack => stack.getDurability(),
        /** The least durability left first: uses worn tools up before starting fresh ones. */
        lowest: stack => -stack.getDurability(),
    }),
})

module.exports = Object.assign(item, {
    Item,
    Entry,
    List,
    RESERVE,
    TIERS,
    material,
    by,
    /** An Item from an Item or an id. */
    of: to_item,
    /** Common tools. item("axe") would also match pickaxes. */
    tools: Object.freeze({
        /** Any uncompacted axe with 10 durability left: the highest tier first, then the highest Efficiency, then the most worn. */
        axe: new Item("_axe").compacted(false).durability(10).prefer(by.tier, by.enchant("efficiency"), by.durability.lowest),
        pickaxe: new Item("pickaxe"),
        hoe: new Item("_hoe"),
        shovel: new Item("shovel"),
    }),
    /** Enchantment ids, for .enchant(): item("diamond_axe").enchant(item.enchants.EFFICIENCY, 5) */
    enchants: Object.freeze({
        // armor
        PROTECTION: "minecraft:protection",
        FIRE_PROTECTION: "minecraft:fire_protection",
        BLAST_PROTECTION: "minecraft:blast_protection",
        PROJECTILE_PROTECTION: "minecraft:projectile_protection",
        THORNS: "minecraft:thorns",
        RESPIRATION: "minecraft:respiration",
        AQUA_AFFINITY: "minecraft:aqua_affinity",
        FEATHER_FALLING: "minecraft:feather_falling",
        DEPTH_STRIDER: "minecraft:depth_strider",
        FROST_WALKER: "minecraft:frost_walker",
        SOUL_SPEED: "minecraft:soul_speed",
        SWIFT_SNEAK: "minecraft:swift_sneak",
        // weapons
        SHARPNESS: "minecraft:sharpness",
        SMITE: "minecraft:smite",
        BANE_OF_ARTHROPODS: "minecraft:bane_of_arthropods",
        KNOCKBACK: "minecraft:knockback",
        FIRE_ASPECT: "minecraft:fire_aspect",
        LOOTING: "minecraft:looting",
        SWEEPING_EDGE: "minecraft:sweeping_edge",
        DENSITY: "minecraft:density",
        BREACH: "minecraft:breach",
        WIND_BURST: "minecraft:wind_burst",
        // tools
        EFFICIENCY: "minecraft:efficiency",
        SILK_TOUCH: "minecraft:silk_touch",
        FORTUNE: "minecraft:fortune",
        UNBREAKING: "minecraft:unbreaking",
        // bows and crossbows
        POWER: "minecraft:power",
        PUNCH: "minecraft:punch",
        FLAME: "minecraft:flame",
        INFINITY: "minecraft:infinity",
        MULTISHOT: "minecraft:multishot",
        PIERCING: "minecraft:piercing",
        QUICK_CHARGE: "minecraft:quick_charge",
        // tridents
        LOYALTY: "minecraft:loyalty",
        IMPALING: "minecraft:impaling",
        RIPTIDE: "minecraft:riptide",
        CHANNELING: "minecraft:channeling",
        // fishing rods
        LUCK_OF_THE_SEA: "minecraft:luck_of_the_sea",
        LURE: "minecraft:lure",
        // any
        MENDING: "minecraft:mending",
        BINDING_CURSE: "minecraft:binding_curse",
        VANISHING_CURSE: "minecraft:vanishing_curse",
    }),
    /** A list from entries, other lists, [item or id, count] pairs or items. */
    list(...values) {
        return new List(to_entries(values))
    },
})
