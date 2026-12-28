/*
 * Every farm the script key can start. Copy template.js to add one, then list it here.
 * A press looks for the farm whose area the player stands in, or else the closest one
 * within NEARBY blocks. Farms in layers are made with layered.js.
 */

/**
 * @typedef {{ name: string, area: InstanceType<typeof vec.Box>, tree: () => BaseNode,
 *     job_name?: () => string, announce?: boolean, logout?: boolean, bypass?: boolean | null }} Farm
 */
module.exports = {
    NEARBY: 8,

    /** @type {Farm[]} */
    list: [
        require("./badlands/oak"),
        require("./badlands/obby"),
        require("./savanna/oak"),
        require("./savanna/acacia"),
        require("./savanna/melon"),
        require("./dark_forest/jungle"),
        require("./dark_forest/dark_oak"),
        require("./nf/spruce"),
        ...require("./other/bleeze"),
    ],

    /** The farm at `pos`: the one it's in, else the closest within NEARBY; or null. */
    find(pos) {
        let best = null
        let best_distance = Infinity
        for (const farm of module.exports.list) {
            const distance = farm.area.distance(pos)
            if (distance < best_distance) {
                best = farm
                best_distance = distance
            }
        }
        return best_distance <= module.exports.NEARBY ? best : null
    },

    /**
     * A fresh tree to run `farm`: its tree in the common frame (tasks.job: stay joined, announce,
     * ask for help, ...). The farm's own fields (announce, logout, ...) are the options.
     */
    build(farm) {
        return tasks.job(farm.job_name?.() ?? farm.name, farm.tree(), farm)
    },

    /** The farm called `name` (case ignored), or null. */
    named(name) {
        name = name.toLowerCase()
        return module.exports.list.find(farm => farm.name.toLowerCase() === name) ?? null
    },
}
