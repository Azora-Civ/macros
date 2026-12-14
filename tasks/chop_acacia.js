/**
 * Chops an acacia tree from the bot's spot (where its trunk stood): the trunk above, then the
 * diagonal branches all around, at the spots acacia branches end up. For each spot: a quick hit
 * with the hoe clears leaves, then pick-block tells whether there's a log; if so, it's chopped with
 * the axe, and checked again. Meant as the `chop` of tasks.tree_basic (tree_farm does that for
 * acacia).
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

    /** Hit `target` with `tool` (hotbar `slot`) for `ms`. */
    const hit = (tool, slot, ms, target) => new NestNode(
        new move.Steer(() => state.origin),
        new look.At(target),
        new inventory.Holding(tool, slot),
        new input.Hold(ATTACK),
        new wait.Millis(ms),
    )

    /** Clear the leaves at `target`, and chop the log there until pick-block finds none. */
    function mine_logs(target) {
        const s = {}
        return new BehaviourNode({
            condition: () => { s.clear = false; return true },
            goal: () => s.clear,
            repeat: 10,
        }, new SequenceNode(
            hit(hoe, 2, 75, target),
            new SelectorNode(
                new SequenceNode(
                    new NestNode(new move.Steer(() => state.origin), new look.At(target), new inventory.Picks(log)),
                    hit(axe, 0, 425, target),
                ),
                new ActionNode(() => { s.clear = true }),
            ),
        ))
    }

    const rings = RINGS.map(([right, up, sneak]) => {
        const sides = new SequenceNode(...[NORTH, EAST, SOUTH, WEST].map(facing => mine_logs(spot(facing, right, up))))
        return sneak ? new input.Hold(SNEAK, sides) : sides
    })

    return new SequenceNode(
        new ActionNode(() => { state.origin = move.origin() }),
        mine_logs(spot(NORTH, ...TRUNK)),
        ...rings,
    )
}
