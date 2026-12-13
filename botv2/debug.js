/*
 * A scratchpad for trying things out. With the "debug" setting on (/bot config debug true),
 * pressing the script key where there's no farm runs this tree instead of saying so.
 * It runs like a farm: press again to pause, hold to stop.
 *
 * The service loads this once: after editing, hold the key while idle to reload.
 */
module.exports = {
    name: "Debug",

    tree: () => new SequenceNode(
        new ActionNode(() => logger.info("[debug] Nothing here yet: edit botv2/debug.js")),
    ),
}
