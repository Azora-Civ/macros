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
        // for 3 s: walk forward, click attack once at the start, use every other tick
        return new input.Keys({
            [ATTACK]: input.HOLD,
        }, new wait.Millis(3000))
    }
}
