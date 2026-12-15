/*
 * /bot farms          list the farms, closest first
 * /bot farms <name>   run a farm from anywhere (it has to be able to get there itself)
 */
const farms = require("../../farms/_index.js")

module.exports = {
    help: "Lists the farms, closest first. /bot farms <name> runs one, wherever you are.",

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
        const here = Player.getPlayer() ? vec.player() : null
        const listed = farms.list
            .map(farm => ({ farm, distance: here ? farm.area.distance(here) : null }))
            .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))
        for (const { farm, distance } of listed) {
            const where = distance === null ? "" : distance === 0 ? " (here)" : ` (${Math.round(distance)} blocks)`
            Chat.log(`[bot] ${farm.name}${where}: ${farm.area}`)
        }
    },
}
