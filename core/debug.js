/*
 * A scratchpad for trying things out. With the "debug" setting on (/bot config debug true),
 * pressing the script key where there's no farm runs this tree instead of saying so.
 * It runs like a farm: press again to pause, hold to stop.
 *
 * The service loads this once: after editing, hold the key while idle to reload.
 */
module.exports = {
    name: "Debug",
    announce: false, // no "started: Debug" in the group
    logout: false,

    tree: () => {
        const start = vec.player()
        const chest = start.add(vec(-1, 0, 0)) // TODO: the restock chest, next to start
        const farm = tasks.tree_farm(start, {
            wood: "dark_oak", trunk: [EAST, SOUTH],
            rows: 1, row_offset: 5, row_dir: SOUTH,
            cols: 1, col_offset: 8, col_dir: EAST,
        })
        // the frame (tasks.job) asks for help when this fails, saying what's missing
        return new BehaviourNode({ retry: 3 }, new SelectorNode(
            farm, // fails back at start when out of saplings or axes: the retry restocks
        ))
    }
}
