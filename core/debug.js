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

    tree: () => dark_oak(),
}

/** Chops the dark oak whose 2x2 lies east and south of where it stands, times it, replants. */
function dark_oak() {
    return new SequenceNode(
        new move.Here(),
        new logger.Timed("[debug] dark oak mined", tasks.chop_dark_oak(item.tools.axe, { trunk: [EAST, SOUTH] }), { say: logger.info }),
        // then the saplings in the 2x2, from its corner (where the chop ends)
        tasks.plant_square(item("dark_oak_sapling"), [EAST, SOUTH]),
    )
}
