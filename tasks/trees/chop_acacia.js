/**
 * Chops an acacia tree from the bot's spot (where its trunk stood): the trunk above, then the
 * diagonal branches all around, at the spots acacia branches end up: rings of four spots, one on
 * each side. The trunk: a quick hit with the hoe clears leaves, then pick-block tells whether
 * there's a log; if so, it's chopped with the axe, and checked again (mining.Clear). Each ring, in
 * rounds (mining.ClearAll): a hoe hit on all four spots, then all four sampled, then the ones that
 * had a log chopped; again until a round samples none. Meant as the `chop` of tasks.tree_basic
 * (tree_farm does that for acacia).
 *
 *   tasks.chop_acacia(item.tools.axe, { log: item("acacia_log") })
 *
 * Pick-block only finds logs that are in the inventory, so the trunk (mined first) supplies them.
 *
 * @param {any} axe
 * @param {{ log?: any, hoe?: any }} [options]
 */
module.exports = function chop_acacia(axe, { log = item("acacia_log"), hoe = item.tools.hoe } = {}) {
    const state = {}
    // the spots, as (right, up) of the trunk; rings are checked on all four sides
    const TRUNK = [0, 5]
    const RINGS = [[3.4, 4, true], [2.6, 5, false], [1.5, 5.2, false]] // right, up, sneaking

    /** The spot `right` of the trunk and `up`, on side `facing`. */
    const spot = (facing, right, up) => () => direction.relative_to(state.origin, facing, 0, right, up)

    /** Clear the leaf in front of `target` (hoe), and chop logs on that ray until pick-block finds none. */
    const mine_logs = (target, sneak = false) => new mining.Clear(target, { log, axe, hoe, sneak, origin: () => state.origin })

    // each ring: a hoe hit on all four spots, sample all four, chop the ones that had a log;
    // again (hoe first every round) until a round samples nothing
    const rings = RINGS.map(([right, up, sneak]) => new mining.ClearAll(
        () => [NORTH, EAST, SOUTH, WEST].map(facing => spot(facing, right, up)()),
        { log, axe, hoe, sneak, origin: () => state.origin },
    ))

    return new SequenceNode(
        new ActionNode(() => { state.origin = move.origin() }),
        // pick-block samples with a log: none (also after waiting for the first ones): fail
        new mining.CarryLog(log),
        mine_logs(spot(NORTH, ...TRUNK)),
        ...rings,
    )
}
