/*
 * A scratchpad for trying things out. With the "version" setting on debug (/bot config version debug),
 * pressing the script key where there's no farm runs this tree instead of saying so.
 * It runs like a farm: press again to pause, hold to stop.
 *
 * The service loads this once: after editing, hold the key while idle to reload.
 */

/** Logs which leg starts, so a fall can be traced to it; succeeds right away. */
function leg(name) {
    return new ActionNode(function* () {
        logger.info(`leg ${name} from ${vec.player().floor()}`)
    })
}

/** 15 blocks in `dir`, in three legs of 5 (no stop between them). */
function long(dir, name) {
    return [
        leg(`${name} 1/3`), new move.Dir(dir, 5),
        leg(`${name} 2/3`), new move.Dir(dir, 5),
        leg(`${name} 3/3`), new move.Dir(dir, 5),
    ]
}

/** 5 blocks in `dir`, in one leg. */
function short(dir, name) {
    return [leg(name), new move.Dir(dir, 5)]
}

module.exports = {
    name: "Debug",
    announce: false, // no "started: Debug" in the group
    logout: false,

    // Move test: a 1-wide walkway around a 6 x 16 rectangle (see the chat for which leg runs).
    // Start on its north-west corner. Twice round with left turns (S, E, N, W), then twice
    // with right turns (E, S, W, N). look.Forward turns the camera with each leg.
    tree: () => new look.Forward(new SequenceNode(
        new move.Here(),
        ...[1, 2].flatMap(lap => [
            ...long(SOUTH, `L${lap} south`), ...short(EAST, `L${lap} east (left turn)`),
            ...long(NORTH, `L${lap} north`), ...short(WEST, `L${lap} west (left turn)`),
        ]),
        ...[1, 2].flatMap(lap => [
            ...short(EAST, `R${lap} east`), ...long(SOUTH, `R${lap} south (right turn)`),
            ...short(WEST, `R${lap} west (right turn)`), ...long(NORTH, `R${lap} north (right turn)`),
        ]),
        leg("done"),
    )),
}
