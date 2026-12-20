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
        // chop the dark oak whose NW log is 1 south of where it stands (its 2x2 east and south of
        // that), the way tree_farm does: walking into that log first, then the chop from there
        const axe = item.tools.axe
        const state = {}
        return new SequenceNode(
            new move.Here(),
            new ActionNode(() => {
                state.spot = move.origin().add(direction.to_vec(EAST))
                state.started = runner.time()
            }),
            new mining.MoveMine(() => state.spot, { tool: axe }),
            tasks.chop_dark_oak(axe, { trunk: [EAST, SOUTH] }),
            // how long the tree took, from walking into its first log until back in its corner
            new ActionNode(() => logger.info(`[debug] dark oak mined in ${logger.seconds_since(state.started)}`)),
            // then the saplings in the 2x2, from its corner (where the chop ends)
            tasks.plant_square(item("dark_oak_sapling"), [EAST, SOUTH]),
        )
    }
}
