/**
 * Gets the player to XP level `level` with emeralds: used straight away (right-click, looking down)
 * while a lot is still needed, then bottles o' enchanting crafted from them, thrown at its feet.
 * Emeralds are crafted from emerald blocks when needed. Uses hotbar `slot`.
 *
 *   tasks.xp_up(30)
 *
 * Fails (naming what's missing) when it runs out of emeralds.
 *
 * @param {number | (() => number)} level
 * @param {{ slot?: number }} [options]
 */
module.exports = function xp_up(level, { slot = 0 } = {}) {
    const emerald = item("emerald").exact()
    const bottle = item("experience_bottle")
    const state = {}

    /**
     * Holds `what` and right-clicks once, looking down; then waits (up to `ticks`) for XP to change.
     * Selected once, not with Holding: the click may use up the last one, which Holding would take
     * for running out (and fail) before the next step crafts more.
     */
    function use(what, ticks) {
        return new SequenceNode(
            new ActionNode(() => { state.xp = total_xp() }),
            new inventory.MoveTo(what, slot, { select: true }),
            new NestNode(
                new look.Towards(direction.of_player, 90),
                new input.Hold(USE),
                new wait.Ticks(2),
            ),
            new ActionNode(function* () {
                yield* wait.until(() => total_xp() !== state.xp, ticks)
            }),
        )
    }

    // one step: an emerald while 90+ XP is needed (cheaper), else a bottle
    const step = new DynamicNode(() => {
        const use_emerald = xp_needed(resolve(level)) >= 90 && inventory.count(emerald) + inventory.count(item("emerald_block")) > 0
        return use_emerald
            ? new SequenceNode(new inventory.Craft(emerald, { until: 1 }), use(emerald, 5))
            : new SequenceNode(
                new SelectorNode(
                    new inventory.Has(bottle),
                    new SequenceNode(new inventory.Craft(emerald, { until: 1 }), new inventory.Craft(bottle, { until: 1 })),
                ),
                use(bottle, 10),
            )
    })

    return new help.Needs(() => item.list(emerald.times(1)), new BehaviourNode({
        goal: () => Player.getPlayer().getXPLevel() >= resolve(level),
        goal_first: true,
        repeat: true,
    }, step))
}

/** Total XP points it takes to reach `level` (vanilla). */
function xp_for_level(level) {
    if (level <= 16) return level * level + 6 * level
    if (level <= 31) return Math.floor(2.5 * level * level - 40.5 * level + 360)
    return Math.floor(4.5 * level * level - 162.5 * level + 2220)
}

/** The player's total XP points. */
function total_xp() {
    const player = Player.getPlayer()
    return xp_for_level(player.getXPLevel()) + player.getXPProgress() * player.getXPToLevelUp()
}

/** XP points still needed to reach `level`. */
function xp_needed(level) {
    return Math.max(0, xp_for_level(level) - total_xp())
}

Object.assign(module.exports, { xp_for_level, total_xp, xp_needed })
