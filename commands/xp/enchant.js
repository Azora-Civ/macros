/*
 * /bot xp enchant   look at an enchanting table, holding a tool: enchants every unenchanted tool
 *                of that kind in your inventory, paying with emeralds (and lapis)
 */
module.exports = {
    help: "Enchants every unenchanted tool of the held kind in your inventory at level 30, using "
        + "your emeralds for the XP. Look at an enchanting table and hold the tool to enchant.",
    needs: "emeralds",

    run() {
        const player = Player.getPlayer()
        if (!player) throw new Error("join a world first")
        const held = player.getMainHand()
        if (held.isEmpty() || !held.isEnchantable()) throw new Error("hold the tool to enchant")
        if (item("").compacted().matches(held)) throw new Error("uncompact the item first")

        const wanted = item(String(held.getItemId())).exact().compacted(false)
        return tasks.enchant_all(wanted, player.getYaw(), player.getPitch())
    },
}
