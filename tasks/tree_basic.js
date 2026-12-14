/*
 * Chops the tree the bot stands in: mines the logs above it, replants, and when there's anything
 * to drop, throws it diagonally (an ordinal yaw) towards `center`, so it doesn't land on a walkway;
 * or, with `drop_dir`, that way (a 2x2 tree throws away from its other cells, off its platform).
 */

/** How high a chop may climb above where it started. */
const HEIGHT = 16

/**
 * Mines the tree at the bot's position, replants it, and drops items.
 *
 * @param {any} axe what to chop with
 * @param {any} sapling what to replant
 * @param {{ logs?: number | (() => number), drop?: any[] | null | (() => any[] | null), center?: {x: number, y: number, z: number} | null, drop_dir?: number | null, chop?: BaseNode | null, plant?: BaseNode | null }} [options]
 *   logs: how many logs to mine up top (default 3); drop: items to throw away after replanting
 *   (none: nothing); center: what to throw towards (default: the way the player faces);
 *   drop_dir: a direction to throw in instead (e.g. NORTHWEST), whatever center is;
 *   chop: how to chop the tree, for trees that aren't a straight trunk (e.g. tasks.chop_acacia);
 *   by default it mines `logs` logs straight up; plant: how to replant (e.g. tasks.plant_square
 *   for a 2x2), by default one sapling below.
 *   logs and drop may be functions, resolved each time the node starts.
 */
module.exports = function tree_basic(axe, sapling, { logs = 3, drop = null, center = null, drop_dir = null, chop = null, plant = null } = {}) {
    const state = {}

    /** drop_dir, or else the ordinal (diagonal) yaw closest to pointing at `center`. */
    function drop_yaw() {
        if (drop_dir !== null) return drop_dir
        if (!center) return direction.of_player(0)
        const towards = direction.from_vec(vec.from(center).sub(vec.player()))
        return direction.normalize(Math.floor(towards / 90) * 90 + 45)
    }

    return new SequenceNode(
        // clean state
        new ActionNode(() => {
            state.position = move.origin()
            // its column: a chop may climb (tasks.chop_dark_oak pillars up)
            state.box = vec.box(state.position, state.position.add(vec(0, HEIGHT, 0)))
            state.logs = resolve(logs)
            state.drop = resolve(drop) ?? []
        }),
        // run
        new ReactiveSequenceNode(
            new move.Within(() => state.box),
            new SequenceNode(
                // mine top
                chop ?? new NestNode(
                    new move.Steer(() => state.position),
                    new inventory.Holding(axe, 0),
                    new look.Towards(direction.of_player, -90),
                    new input.Hold(ATTACK),
                    new wait.Millis(() => mining.log_time(state.logs)),
                ),

                // replant
                plant ?? new NestNode(
                    new move.Steer(() => state.position),
                    new inventory.Holding(sapling, 1),
                    new look.Towards(direction.of_player, 90),
                    new input.Hold(USE),
                    new wait.Millis(200),
                ),

                // drop
                new DynamicNode(() => state.drop.length === 0
                    ? new ActionNode(() => {})
                    : new NestNode(
                        new move.Steer(() => state.position),
                        new look.Towards(drop_yaw(), 60),
                        new SequenceNode(
                            new wait.Millis(200), // let the camera turn first
                            ...state.drop.map(wanted => new inventory.DropAll(wanted)),
                        ),
                    )
                ),
            )
        )
    )
}
