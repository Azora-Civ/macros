/*
 * /bot farm list   the closest farms: "<name> (<blocks> <direction>)"
 */
const farms = require("../../farms/_index.js")

/** How many farms it lists. */
const SHOWN = 3

/** The middle of the block of `box` closest to `pos`. */
function closest_block(box, pos) {
    return box.clamp(pos).floor().center()
}

module.exports = {
    help: "Lists the closest farms.",

    run() {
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
