/*
 * /bot level_up           up to the level the held tool needs to be repaired
 * /bot level_up <level>   up to that level
 */
module.exports = {
    help: "Uses emeralds to get to an XP level.",
    usage: [["", "the level the held tool needs to be repaired (its repair cost + 2)"],
        ["<level>", "that level (1-30)"]],
    needs: "emeralds",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        with_args()
        with_args(b => b.intArg("level", 1, 30))
    },

    run(arg) {
        let level = arg("level")
        if (level === null) {
            const held = Player.getPlayer()?.getMainHand()
            if (!held || held.isEmpty() || !held.isDamageable())
                throw new Error("give a level, or hold a tool to level up for its repair")
            level = held.getRepairCost() + 2
        }
        return tasks.xp_up(level)
    },
}
