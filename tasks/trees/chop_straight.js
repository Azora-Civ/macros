/** Each log up the trunk must break within these shares of one log's time (mining.MineTimed). */
const MIN_LOG_SHARE = 0.75
const MAX_LOG_SHARE = 1.25
/** The pitches of the leaf sweep, from the ground: upwards only, so saplings around aren't hit. */
const SWEEP_PITCHES = [-25, -70]

/**
 * Chops a straight trunk from the bot's spot, straight up, while each log breaks in a log's time
 * (mining.MineTimed), up to `logs` logs above its head (a number or a function; the two at its
 * feet and head are gone already, mined walking in), or with none up to tasks.tree_basic.HEIGHT.
 * A hit higher than that isn't this tree's: it stops there.
 *
 * With the setting tree_sweep_leaves on and a hoe carried, it then sweeps the leaves above: the
 * hoe held, attack held, the camera turning round at a few upward pitches (mining.Sweep).
 *
 * The default `chop` of tasks.tree_basic. Fails when there's no axe.
 *
 *   tasks.chop_straight(item.tools.axe, { logs: 4 })
 *
 * @param {any} axe
 * @param {{ hoe?: any, logs?: number | (() => number) | null }} [options] hoe: what sweeps the
 *   leaves (default any hoe)
 */
module.exports = function chop_straight(axe, { hoe = item.tools.hoe, logs = null } = {}) {
    const state = {}

    /** Within the trunk: from `logs` + 1 above the head on, a /cti hit isn't this tree's. */
    const in_trunk = (pos) => pos.y < state.position.y + 1 + (resolve(logs) ?? tasks.tree_basic.HEIGHT) + 1

    const log_ticks = () => mining.block_ticks(mining.hardness.LOG)
    const trunk = new mining.MineTimed(() => state.position.add(vec(0, tasks.tree_basic.HEIGHT, 0)), {
        tool: axe,
        min: () => MIN_LOG_SHARE * log_ticks(),
        max: () => MAX_LOG_SHARE * log_ticks(),
        go_on: in_trunk,
    })

    return new SequenceNode(
        new ActionNode(() => { state.position = move.origin() }),
        new move.Steer(() => state.position, trunk),
        new SelectorNode(
            new ConditionNode(() => !config.get("tree_sweep_leaves") || inventory.count(hoe) === 0),
            new mining.Sweep(hoe, { origin: () => state.position, pitches: SWEEP_PITCHES }),
        ),
    )
}
