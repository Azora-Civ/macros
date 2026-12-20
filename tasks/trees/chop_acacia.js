/**
 * Chops an acacia tree from the bot's spot (where its trunk stood): the trunk above, then the
 * diagonal branches all around, at the spots acacia branches end up: rings of four spots, one on
 * each side. The trunk (pick.Clear) and each ring (pick.ClearAll), in rounds: a hoe hit on each
 * spot, each sampled with pick-block, the ones that had a log chopped; again until a round
 * samples none. Meant as the `chop` of tasks.tree_basic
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
    const clearing = { block: log, tool: axe, ticks: mining.chop_ticks, hoe }
    const mine_logs = (target) => new pick.Clear(target, clearing)

    // each ring: a hoe hit on all four spots, sample all four, chop the ones that had a log;
    // again (hoe first every round) until a round samples nothing
    const rings = RINGS.map(([right, up, sneak]) => {
        const clear = new pick.ClearAll(() => [NORTH, EAST, SOUTH, WEST].map(facing => spot(facing, right, up)()), clearing)
        return sneak ? new input.Hold(SNEAK, clear) : clear
    })

    return new SequenceNode(
        new ActionNode(() => { state.origin = move.origin() }),
        // standing at the origin throughout
        new move.Steer(() => state.origin, new SequenceNode(
            // pick-block samples with a log: wait a moment for the first ones (none: nothing to chop)
            new pick.CarryLog(log),
            mine_logs(spot(NORTH, ...TRUNK)),
            ...rings,
        )),
    )
}
