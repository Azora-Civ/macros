/**
 * Enchants every unenchanted item matching `wanted` at an enchanting table, with the level 30
 * option: for each, it levels up to 30 with emeralds (tasks.xp_up), makes sure there are 3 lapis
 * (crafted from lapis blocks when needed), opens the table by looking at it (`yaw`, `pitch`) with
 * an empty hand, and enchants.
 *
 *   tasks.enchant_all(item("diamond_pickaxe"), yaw, pitch)
 *
 * @param {any} wanted what to enchant (only the unenchanted ones are)
 * @param {number} yaw where the table is
 * @param {number} pitch
 */
module.exports = function enchant_all(wanted, yaw, pitch) {
    const candidate = item.of(wanted).enchanted(false)
    const lapis = item("lapis_lazuli")

    const put_in = new ActionNode(function* () {
        const inv = Player.openInventory()
        const lapis_slot = inventory.find(lapis)[0]
        const item_slot = inventory.find(candidate)[0]
        if (lapis_slot === undefined || item_slot === undefined) throw new Error(`No lapis or ${candidate} to put in`)
        inv.quick(lapis_slot)
        yield* inventory.pause()
        inv.quick(item_slot)
        yield* inventory.pause()
    })

    const enchant = new ActionNode(function* () {
        const inv = Player.openInventory()
        for (let tries = 0; tries < 10; tries++) {
            const target = inv.getItemToEnchant()
            if (!target || target.isEmpty() || target.isEnchanted()) return
            inv.doEnchant(2) // the bottom option: level 30
            yield* inventory.pause(250)
        }
        throw new Error("Enchanting didn't work")
    })

    return new BehaviourNode({
        goal: () => inventory.count(candidate) === 0,
        goal_first: true,
        repeat: true,
    }, new SequenceNode(
        tasks.xp_up(30),
        new inventory.Craft(lapis, { until: 3 }),
        new inventory.MoveTo(null, 0, { select: true }), // an empty hand: use opens the table
        new look.Towards(yaw, pitch, new menu.Using("Enchanting Table", new SequenceNode(put_in, enchant))),
        new wait.Millis(1000),
    ))
}
