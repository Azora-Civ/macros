/** Logs mined between two pick-block samples. */
const LOGS_PER_SAMPLE = 2
/** With no logs in the inventory before a sample, how long to wait for the mined ones to be picked up. */
const PICKUP_MS = 500
/** The pitches of the leaf sweep, from the ground: upwards only, so saplings around aren't hit. */
const SWEEP_PITCHES = [-50, -80]

/**
 * Chops a straight trunk from the bot's spot (where it stood), straight up. It doesn't guess the
 * height: it mines LOGS_PER_SAMPLE logs, then asks pick-block whether there's still a log above,
 * and if so mines on and asks again, up to tasks.tree_basic.HEIGHT. Pick-block only knows logs
 * that are in the inventory, so it waits a moment for the first ones to be picked up, and stops
 * when none came (nothing was there).
 *
 * With the setting tree_sweep_leaves on and a hoe carried, it then sweeps the leaves above: the
 * hoe held, attack held, the camera turning round at a few upward pitches (mining.Sweep).
 *
 * The default `chop` of tasks.tree_basic.
 *
 *   tasks.chop_straight(item.tools.axe, { log: item("oak_log") })
 *
 * Fails when there's no axe.
 *
 * @param {any} axe
 * @param {{ log: any, hoe?: any }} options log: what pick-block samples with; hoe: what sweeps
 *   the leaves (default any hoe)
 */
module.exports = function chop_straight(axe, { log, hoe = item.tools.hoe }) {
    const state = {}

    const up = (child) => new NestNode(
        new move.Steer(() => state.position),
        new look.Towards(direction.of_player, -90),
        child,
    )
    const mine = up(new inventory.Holding(axe, 0, new input.Hold(ATTACK, new wait.Millis(() => mining.log_time(LOGS_PER_SAMPLE)))))
    // pick-block can't tell while a log is held: hold the axe first (see pick.Clear)
    const hold_axe = new inventory.MoveTo(axe, 0, { select: true })
    const sample = up(new pick.Picks(log))

    const climb = new ActionNode(function* chop_up() {
        for (let mined = 0; mined < tasks.tree_basic.HEIGHT; mined += LOGS_PER_SAMPLE) {
            if ((yield* run_node(mine)) === Status.FAILURE) return Status.FAILURE
            // the logs just mined may take a moment to be picked up; none came down: nothing was there
            if (!(yield* wait.until(() => inventory.count(log) > 0, PICKUP_MS))) return
            if ((yield* run_node(hold_axe)) === Status.FAILURE) return Status.FAILURE
            if ((yield* run_node(sample)) !== Status.SUCCESS) return // no log above: done
        }
    })

    return new SequenceNode(
        new ActionNode(() => { state.position = move.origin() }),
        climb,
        new SelectorNode(
            new ConditionNode(() => !config.get("tree_sweep_leaves") || inventory.count(hoe) === 0),
            new mining.Sweep(hoe, { origin: () => state.position, pitches: SWEEP_PITCHES }),
        ),
    )
}
