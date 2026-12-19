/*
 * Chops the tree the bot stands in: mines the logs above it, replants, and when there's anything
 * to drop, throws it diagonally (an ordinal yaw) towards `center`, so it doesn't land on a walkway;
 * or, with `drop_dir`, that way (a 2x2 tree throws away from its other cells, off its platform).
 *
 * The default chop is straight up (tasks.chop_straight), sampling the log with pick-block. Pick-block
 * only knows logs that are in the inventory, so when it drops the logs it keeps a stack of them.
 *
 * The settings tree_do_mine and tree_do_plant (/bot config) turn the top and the replanting off.
 * The bottom of the tree is mined anyway, by whoever walks into it (see tasks.tree_farm).
 */

/** How high a chop may climb above where it started. */
const HEIGHT = 16
/** Stacks of logs kept when dropping (the fullest, whatever its size), so the next tree's samples work. */
const KEEP_LOG_STACKS = 1
/** How far down it looks when throwing. */
const DROP_PITCH = 55

/** `node` when the boolean setting `name` is on; otherwise SUCCESS without it. */
function only_if(name, node) {
    return new SelectorNode(new ConditionNode(() => !config.get(name)), node)
}

/**
 * Mines the tree at the bot's position, replants it, and drops items.
 *
 * @param {any} axe what to chop with
 * @param {any} sapling what to replant
 * @param {{ log?: any, drop?: any[] | null | (() => any[] | null), center?: {x: number, y: number, z: number} | null, drop_dir?: number | (() => number) | null, chop?: BaseNode | null, plant?: BaseNode | null, hoe?: any, area?: ((position: any) => any) | null }} [options]
 *   log: the tree's log (needed for the default chop, which samples it with pick-block; of these
 *   it drops all but one stack, its fullest); drop: items to throw away after replanting (none: nothing);
 *   center: what to throw towards (default: the way the player faces); drop_dir: a direction
 *   to throw in instead (e.g. NORTHWEST), whatever center is; chop: how to chop the tree, for
 *   trees that aren't a straight trunk (e.g. tasks.chop_acacia), by default straight up
 *   (tasks.chop_straight); plant: how to replant (e.g. tasks.plant_square for a 2x2), by default one sapling
 *   below; hoe: what the default chop sweeps the leaves with (setting tree_sweep_leaves;
 *   default any hoe); area: where the bot may go while at it, given the tree's spot (default
 *   its column; a chop that steps into the rest of a 2x2 needs that too). drop may be a
 *   function, resolved each time the node starts.
 */
function tree_basic(axe, sapling, { log = null, drop = null, center = null, drop_dir = null, chop = null, plant = null, hoe = item.tools.hoe, area = null } = {}) {
    if (!chop && !log) throw new Error("tree_basic: the default chop needs `log` (to sample with pick-block)")
    const state = {}
    const log_key = log && item.of(log).key()

    /** drop_dir, or else the ordinal (diagonal) yaw closest to pointing at `center`. */
    function drop_yaw() {
        if (drop_dir !== null) return resolve(drop_dir)
        if (!center) return direction.of_player(0)
        const towards = direction.from_vec(vec.from(center).sub(vec.player()))
        return direction.normalize(Math.floor(towards / 90) * 90 + 45)
    }

    /** Drops all of `wanted`, whole stacks; of the log all but one stack, which pick-block needs. */
    const drop_node = (wanted) => log_key && item.of(wanted).key() === log_key
        ? new inventory.DropStacksBut(wanted, KEEP_LOG_STACKS)
        : new inventory.DropAll(wanted)

    return new SequenceNode(
        // clean state
        new ActionNode(() => {
            state.position = move.origin()
            // its column (a chop may climb), or the chop's own area
            state.box = area?.(state.position) ?? vec.box(state.position, state.position.add(vec(0, HEIGHT, 0)))
            state.drop = resolve(drop) ?? []
        }),
        // run, in its column (or area): pushed out, it walks back onto its spot and starts again
        new move.StayIn(() => state.box,
            new SequenceNode(
                // mine top
                only_if("tree_do_mine", chop ?? tasks.chop_straight(axe, { log, hoe })),

                // replant
                only_if("tree_do_plant", plant ?? new NestNode(
                    new move.Steer(() => state.position),
                    new inventory.Holding(sapling, 1),
                    new look.Towards(direction.of_player, 90),
                    new input.Hold(USE),
                    new wait.Millis(200),
                )),

                // drop
                new DynamicNode(() => state.drop.length === 0
                    ? new ActionNode(() => {})
                    : new NestNode(
                        new move.Steer(() => state.position),
                        new look.Towards(drop_yaw(), DROP_PITCH),
                        new SequenceNode(
                            new wait.Millis(200), // let the camera turn first
                            ...state.drop.map(drop_node),
                        ),
                    )
                ),
            ),
            { back: () => state.position },
        )
    )
}

module.exports = Object.assign(tree_basic, { HEIGHT })
