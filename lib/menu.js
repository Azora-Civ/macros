module.exports = {
    /** Every menu type a chest-like container can open as. */
    CHESTS: ["1 Row Chest", "2 Row Chest", "3 Row Chest", "4 Row Chest", "5 Row Chest", "6 Row Chest", "Shulker Box", "3x3 Container", "Hopper"],

    /**
     *
     * @param {InventoryType | InventoryType[]} type one type, or any of several
     * @returns {boolean}
     */
    is_in(type) {
        const inv = bot.inv()
        return [].concat(type).includes(inv.getType())
    },

    /**
     *
     * @param {InventoryType | InventoryType[]} type one type, or any of several
     * @returns {boolean}
     */
    try_open(type) {
        const types = [].concat(type)
        if (types.some(t => t.includes("Inventory"))) {
            bot.menu.exit_menu()
        } else {
            bot.input.add(bot.input.USE)
            bot.control.loop(() => !bot.menu.is_in(types), {timeout: 500, interval:25})
            bot.input.remove(bot.input.USE)
        }

        return bot.menu.is_in(types)
    },

    exit_menu() {
        const inv = bot.inv()
        if (["Survival Inventory", "Creative Inventory"].includes(inv.getType()))
            return
        const type = inv.getType()

        inv.close()
        bot.control.loop(() => bot.menu.is_in(type), {timeout: 500})
    },

    /**
     * Slot indices of the given sections of the open menu, e.g. slots("main", "hotbar") for the
     * player's own storage or slots("container") for an open chest. Missing sections are skipped.
     * @param {...InvMapId} sections
     * @returns {number[]}
     */
    slots(...sections) {
        const map = bot.inv().getMap()
        const result = []
        for (const section of sections) {
            const slots = map.get(section)
            if (slots) result.push(...Array.from(slots))
        }
        return result
    },
}
