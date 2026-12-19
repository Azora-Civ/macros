/*
 * Chops a dark oak (2x2 trunk) from the corner of it the bot stands in. Being rebuilt step by
 * step; for now:
 *
 *   1. the base: walks round the 2x2 into each of the other three cells, chopping its way in
 *      (mining.MoveMine: the feet and head logs), then back into its own corner
 *
 *        trunk [EAST, SOUTH], the bot in the NW cell:   B -> 1
 *                                                       ^    v
 *                                                       3 <- 2
 *
 *   2. the third level (feet, head, then this) of the trunk and the branches: from its corner,
 *      the bottom of that level in the 2x2 and the ring of 12 columns around it, nearest first,
 *      sampled and chopped with pick.ClearAll, rechecked until empty (aimed at the bottom
 *      face, so each ray comes in from below, through the level it cleared in step 1)
 *
 *        . . o o . .        a: a branch column attached to the 2x2, c: a corner one,
 *        . c a a c .        o: the second ring (steps 4 and 5), T: trunk, B: the bot
 *        o a B T a o
 *        o a T T a o
 *        . c a a c .
 *        . . o o . .
 *
 *      in that order: the 2x2 (its own column first), then the attached columns, then the
 *      corners, nearest first in each; all sampled and chopped in one pass per round
 *
 *   3. the same, two levels higher (the fifth): the bottom of that level in the same columns, in
 *      the same order, after the third level is empty (so those rays come in through it)
 *
 *   4. hits the ground at its feet for a moment (a tree not grown yet: its sapling is there, in
 *      the way of the pillar), pillars up 2 (on logs, in its own column, which steps 2 and 3 cleared) and does the
 *      same again two levels higher (the seventh), plus the 8 columns of the second ring in line
 *      with the 2x2 (o above) one level lower (the sixth), after the corners
 *
 *   5. pillars up 1 more and does the eighth level: the 2x2, the attached columns and the second
 *      ring, all at that level (no corners)
 *
 *   From the pillar (4 and 5) each sweep starts with a short hoe hit (pick.HOE_TICKS) along every ray, once
 *   before its first round: up there leaves are in front, and would answer the pick-block.
 *
 *   6. mines its pillar down (mining.Down) and stands in its corner again
 *
 *   A level that has no logs (2 or 3 chopped none) ends the chop there: the tree is shorter, or
 *   hasn't grown. Steps 4-6 only with PILLAR_LOGS logs carried: fewer means the tree hasn't grown (the base gave
 *   none), so it's taken as done and tree_basic replants.
 *
 * Ends where it started (the move origin too), so tasks.plant_square can replant from there
 * (tree_basic does that after the chop).
 *
 *   tasks.chop_dark_oak(item.tools.axe, { trunk: [EAST, SOUTH] })
 *
 * Meant as the `chop` of tasks.tree_basic, with tasks.plant_square as its `plant` (tree_farm does
 * that for dark_oak).
 *
 * @param {any} axe
 * @param {{ trunk: [number, number] | (() => [number, number]), log?: any, hoe?: any }} options
 *   trunk: the directions from the bot's corner to the other trunk columns (or a function giving
 *   them, worked out when it starts: tree_farm enters a 2x2 by whichever corner it comes to); log: what pick-block
 *   samples with (default dark oak logs); hoe: what clears
 *   the leaves in front of the rays from the pillar (default any hoe)
 */
/** Logs the pillar takes (2 up, then 1): with fewer the tree is taken as done (it didn't grow). */
const PILLAR_LOGS = 3
/** Ticks the hit at the ground before pillaring lasts: a sapling there breaks, the ground doesn't. */
const GROUND_HIT_TICKS = 1

module.exports = function chop_dark_oak(axe, { trunk, log = item("dark_oak_log"), hoe = item.tools.hoe }) {
    if (!trunk) throw new Error("chop_dark_oak needs `trunk`: the two directions from the bot's corner to the rest of its 2x2")
    const state = {}

    /** The cell `i` along trunk[0] and `j` along trunk[1] from the bot's corner. */
    const cell = (i, j) => () => direction.cell(state.origin, state.trunk, i, j)

    /** The bottom face of `level` (0: feet) in cell (i, j), in its middle. */
    const bottom = (i, j, level) => cell(i, j)().add(vec(0, level, 0))

    /** 0: the 2x2, 1: a branch column attached to it, 2: a corner of the ring, 3: the second ring. */
    const group = (i, j) => (i < -1 || i > 2 || j < -1 || j > 2) ? 3
        : (i < 0 || i > 1 ? 1 : 0) + (j < 0 || j > 1 ? 1 : 0)
    const order = ([i1, j1], [i2, j2]) => group(i1, j1) - group(i2, j2) || Math.hypot(i1, j1) - Math.hypot(i2, j2)

    /**
     * The 2x2 and the ring of branch columns around it, as (i, j): the 2x2, then the columns
     * attached to it, then the corners; nearest to the bot's corner first in each.
     */
    const COLUMNS = []
    for (let i = -1; i <= 2; i++) {
        for (let j = -1; j <= 2; j++) COLUMNS.push([i, j])
    }
    COLUMNS.sort(order)

    /** The 8 columns of the second ring in line with the 2x2 (two out from it, beside a trunk column). */
    const RING_2 = [[-2, 0], [-2, 1], [3, 0], [3, 1], [0, -2], [1, -2], [0, 3], [1, 3]].sort(order)

    /**
     * Samples and chops the bottom faces of `targets` ([i, j, level]), standing `up` blocks above
     * its corner, rechecked until empty. `.clear` is the pick.ClearAll (its `found`).
     */
    const sweep = (targets, up = 0) => {
        const clear = new pick.ClearAll(() => targets.map(([i, j, level]) => bottom(i, j, level)), {
            log, axe,
            // from the pillar, up in the leaves: a short hoe hit along each ray first, once (not
            // every round), so a leaf in front doesn't answer the pick-block
            ...(up > 0 ? { hoe, hoe_mode: "once" } : {}),
        })
        return Object.assign(new move.Steer(() => state.origin.add(vec(0, up, 0)), clear), { clear })
    }
    /** The bottom face of `level` in every column of COLUMNS. */
    const at_level = (level) => COLUMNS.map(([i, j]) => [i, j, level])
    /** The bottom face of `level` in the 2x2 and the columns attached to it (no corners). */
    const no_corners = (level) => at_level(level).filter(([i, j]) => group(i, j) !== 2)

    /** `nodes` in sequence; with debug on, says how long they took as step `name`. */
    const timed = (name, ...nodes) => {
        const sequence = new SequenceNode(...nodes)
        return new ActionNode(function* timed_step() {
            const started = runner.time()
            try {
                return yield* run_node(sequence)
            } finally {
                logger.debug(`dark oak ${name}: ${logger.seconds_since(started)}`)
            }
        })
    }

    const level_2 = sweep(at_level(2))
    const level_4 = sweep(at_level(4))

    /** `nodes` in sequence, only when `swept` (a sweep that ran) chopped any log. */
    const if_found = (swept, name, ...nodes) => new DynamicNode(() => swept.clear.found > 0
        ? new SequenceNode(...nodes)
        : new ActionNode(() => logger.debug(`dark oak: no logs at ${name}; the rest is skipped`)))

    /** Steps 4-6: up the pillar, the levels from there, and down again. */
    const upper = new SequenceNode(
        // 4. up 2 on logs (a stack is carried for sampling: in the sample slot already), then two
        // levels higher again, plus the second ring one level lower
        timed("4 pillar 2",
            // a tree not grown yet leaves its sapling at the feet, where the pillar's first block
            // goes: a short hit at the ground breaks it (instantly, with anything); the ground
            // itself takes far longer, so it stays
            new NestNode(
                new move.Steer(() => state.origin),
                new look.Towards(direction.of_player, 90),
                new SequenceNode(new wait.Ticks(look.AIM_TICKS), new input.Hold(ATTACK, new wait.Ticks(GROUND_HIT_TICKS))),
            ),
            new build.Pillar(2, log, { slot: pick.SAMPLE_SLOT }),
        ),
        timed("4 level 6", sweep([...at_level(6), ...RING_2.map(([i, j]) => [i, j, 5])], 2)),
        // 5. up 1 more, then one level higher: no corners, the second ring at the same level
        timed("5 pillar 1", new build.Pillar(1, log, { slot: pick.SAMPLE_SLOT })),
        timed("5 level 7", sweep([...no_corners(7), ...RING_2.map(([i, j]) => [i, j, 7])], 3)),

        // 6. the pillar mined down, back in its corner (the origin tree_basic replants from)
        timed("6 down",
            new mining.Down(() => Math.floor(state.origin.y), { axe, at: () => state.origin }),
            new ActionNode(() => move.set_origin(state.origin)),
        ),
    )

    return new SequenceNode(
        new ActionNode(() => {
            state.origin = move.origin()
            state.trunk = resolve(trunk) // which corner it stands in may change per tree (see tree_farm)
        }),
        // 1. the base, round the 2x2, and back
        timed("1 base",
            new mining.MoveMine(cell(1, 0), { tool: axe }),
            new mining.MoveMine(cell(1, 1), { tool: axe }),
            new mining.MoveMine(cell(0, 1), { tool: axe }),
            new move.To(() => state.origin),
        ),

        // 2. the third level, trunk and branches: sampled, then chopped (the 2x2 first)
        timed("2 level 2",
            new pick.CarryLog(log), // pick-block samples with one (the base just gave some)
            level_2,
        ),
        // a level with no logs: the tree ends below it (or hasn't grown), the rest is skipped
        if_found(level_2, "level 2",
            // 3. two levels higher, the same way
            timed("3 level 4", level_4),
            if_found(level_4, "level 4",
                // 4-6 pillar on logs: only with enough for the pillar; else taken as done
                new DynamicNode(() => inventory.count(log) >= PILLAR_LOGS
                    ? upper
                    : new ActionNode(() => logger.debug(`dark oak: ${inventory.count(log)} logs, not enough to pillar; taken as done`))),
            ),
        ),
    )
}
