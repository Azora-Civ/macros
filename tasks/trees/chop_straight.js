/** The pitches of the leaf sweep, from the ground: upwards only, so saplings around aren't hit. */
const SWEEP_PITCHES = [-25, -70]

/**
 * Chops a straight trunk from the bot's spot: mines straight up for as long as `logs` logs take
 * with the axe (mining.log_time, margins included). `logs` is how many are above its head (a number
 * or a function; the two at its feet and head are gone already, mined walking in). It doesn't check
 * what broke: a taller tree keeps its top logs.
 *
 * With the setting tree sweep_leaves on and a hoe carried, it then sweeps the leaves above: the
 * hoe held, attack held, the camera turning round at a few upward pitches (mining.Sweep).
 *
 * The default `chop` of tasks.tree_basic. Fails when there's no axe.
 *
 *   tasks.chop_straight(item.tools.axe, { logs: 4 })
 *
 * @param {any} axe
 * @param {{ hoe?: any, logs?: number | (() => number) }} [options] hoe: what sweeps the
 *   leaves (default any hoe)
 */
module.exports = function chop_straight(axe, { hoe = item.tools.hoe, logs = 3 } = {}) {
    const state = {}

    const trunk = new mining.Mine(() => state.position.add(vec(0, tasks.tree_basic.HEIGHT, 0)), {
        tool: axe,
        ticks: () => mining.log_time(resolve(logs)),
    })

    return new SequenceNode(
        new ActionNode(() => { state.position = move.origin() }),
        new move.Steer(() => state.position, trunk),
        new SelectorNode(
            new ConditionNode(() => !config.get("tree.sweep_leaves") || inventory.count(hoe) === 0),
            new mining.Sweep(hoe, { origin: () => state.position, pitches: SWEEP_PITCHES }),
        ),
    )
}
