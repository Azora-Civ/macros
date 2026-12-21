/*
 * /bot farms          the closest farms: "<name> (<blocks> <direction>)"
 * /bot farms <name>   run a farm from anywhere (it has to be able to get there itself)
 */
const farms = require("../../farms/_index.js")

/** How many farms /bot farms lists. */
const SHOWN = 3

/** The middle of the block of `box` closest to `pos`. */
function closest_block(box, pos) {
    return box.clamp(pos).floor().center()
}

module.exports = {
    help: "Lists the closest farms, or runs one wherever you are.",
    usage: [["", "lists the closest farms"], ["<name>", "runs that farm"]],

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        with_args()
        with_args(b => b.greedyStringArg("name").suggestMatching(...farms.list.map(farm => farm.name)))
    },

    run(arg) {
        const name = arg("name")
        if (name !== null) {
            const farm = farms.named(String(name))
            if (!farm) throw new Error(`no farm called '${name}'`)
            return farms.build(farm)
        }

        if (farms.list.length === 0) return Chat.log("[bot] No farms yet: see farms/template.js.")
        if (!Player.getPlayer()) return Chat.log(`[bot] Farms: ${farms.list.map(farm => farm.name).join(", ")}`)
        const here = vec.player()
        const closest = farms.list
            .map(farm => ({ farm, offset: closest_block(farm.area, here).sub(here).flat() }))
            .sort((a, b) => a.offset.length() - b.offset.length())
            .slice(0, SHOWN)
        for (const { farm, offset } of closest) {
            const where = farm.area.contains(here) ? "here" : `${Math.round(offset.length())} ${direction.compass(direction.from_vec(offset))}`
            Chat.log(`[bot] ${farm.name} (${where})`)
        }
    },
}
