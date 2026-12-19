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
        // walk a square of 5 blocks while turning to face the way: it should stop on each corner
        // without walking past it and back
        return new look.Forward(new SequenceNode(
            new move.Here(),
            new move.Dir(EAST, 5),
            new move.Dir(SOUTH, 5),
            new move.Dir(WEST, 5),
            new move.Dir(NORTH, 5),
        ))
    }
}
