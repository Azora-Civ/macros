/*
 *
 * ---> x+
 *
 *    fg    ^ z+
 *   AABB   |
 *  eAabBh  |
 *  lCcdDi  |
 *   CCDD   |
 *    kj    |
 *
 * y measured from feet
 * y0 at feet
 * y1 at knees
 * y2 at head
 * etc...
 */

/*
 * The offsets below are from the origin: the middle of the cell it's in (where move mine leaves
 * it). Written for b; for the other cells they're mirrored, so x+ and z+ always point outwards,
 * away from the rest of the 2x2 (x along trunk[0], z along trunk[1]).
 */
/** Where it stands in a cell: this far outwards from its middle, along both. */
const STAND = 0.2
/** How close to that it walks (move.To counts 0.05 more than its eps). */
const STAND_TOLERANCE = 0.08
/** Ray aims, [x, y, z]: the column beside it along x, along z, and the corner one. */
const AIMS = [[1.8, 5, 0], [0, 5, 1.8], [1.39, 4, 1.39]]
/** How high straight up aims. */
const UP = 5
/** The highest level a log can be at (a tree at most 8 tall: levels 0-7). */
const TOP_LEVEL = 7
/** How high the pillar goes. */
const PILLAR = 3
/** How far a far corner aim is moved towards the middle of the tree (along both), to stay in its column. */
const FAR_CORNER_INSET = 0.1

/*
 * Columns as (i, j): i along trunk[0], j along trunk[1], a at (0, 0). In the picture (b at 1, 0):
 * abcd the trunk, ABCD's the ring round it (its corners, and the sides next to abcd), efghijkl the
 * second ring in line with the trunk.
 */
const TRUNK = [[0, 0], [1, 0], [0, 1], [1, 1]]
const RING_SIDES = [[-1, 0], [-1, 1], [2, 0], [2, 1], [0, -1], [1, -1], [0, 2], [1, 2]]
const RING_CORNERS = [[-1, -1], [2, -1], [-1, 2], [2, 2]]
const SECOND_RING = [[-2, 0], [-2, 1], [3, 0], [3, 1], [0, -2], [1, -2], [0, 3], [1, 3]]

module.exports = function chop_dark_oak(axe, { trunk, log = item("dark_oak_log"), hoe = item.tools.hoe }) {
    if (!trunk) throw new Error("chop_dark_oak needs `trunk`: the two directions from the bot's corner to the rest of its 2x2")
    const state = {}

    /** The floor middle of cell (i, j): i along trunk[0], j along trunk[1], from a. */
    const cell = (i, j) => direction.cell(state.origin, state.trunk, i, j)
    /** For cell (i, j): the point `x`, `y`, `z` from its middle, outwards (mirrored for that cell). */
    const point = (i, j, x, y, z) => direction.cell(cell(i, j), state.trunk, (i === 0 ? -1 : 1) * x, (j === 0 ? -1 : 1) * z).add(vec(0, y, 0))
    /** Where logs of this tree may be (the 4x4, one more round, up to the top): /cti outside it lets go. */
    const area = () => vec.box(cell(-2, -2), cell(3, 3).add(vec(0, TOP_LEVEL + 1, 0)))
    /** Mines along the ray to `target` until no more cti (mining.ChopRun). */
    const mine_toward = (target) => new mining.ChopRun(target, { axe, area })
    /**
     * Samples the ray to `target` first (pick.Sample): only when there's a log that way does it
     * mine toward it. No log carried: nothing found, nothing mined.
     */
    const mine_if_log = (target) => new SelectorNode(
        new InvertNode(mining.aimed(target, new pick.Sample(log))), // no log that way: done
        mine_toward(target),
    )

    /** The middle of column (i, j) (cells from a, fractions allowed), `y` above a's feet. */
    const at = (i, j, y) => cell(i, j).add(vec(0, y, 0))
    /**
     * The corner of column (i, j) farthest from the middle of the tree, `y` above a's feet; moved
     * FAR_CORNER_INSET towards the middle along both, so the aim is inside that column, not on its edge.
     */
    const far_corner = (i, j, y) => {
        const edge = 0.5 - FAR_CORNER_INSET
        return at(i + (i < 0.5 ? -edge : edge), j + (j < 0.5 ? -edge : edge), y)
    }
    /**
     * pick.ClearAll of `targets` (a function, worked out when it starts): sampled, each hit mined
     * until no more cti, again until none; the hoe along each ray by `hoe_mode` ("always": each
     * cycle, "once": at the start, "never").
     */
    const chop_all = (targets, hoe_mode) => new pick.ClearAll(targets, { log, axe, run: true, area, hoe, hoe_mode })

    /** Cell (i, j), the bot in it already. */
    const corner = (i, j) => new SequenceNode(
        // mine straight up until no more cti
        new move.Steer(() => cell(i, j), mine_toward(() => cell(i, j).add(vec(0, UP, 0)))),

        // hold shift for now
        new input.Hold(SNEAK, new SequenceNode(
            // on b walk towards x +.2, z +.2, low tolerance around .08
            new move.To(() => point(i, j, STAND, 0, STAND), { eps: STAND_TOLERANCE - 0.05 }),
            new move.Steer(() => point(i, j, STAND, 0, STAND), new SequenceNode(
                // mine toward x +1.8, y +5, z 0 (rel to origin) until no more cti
                // mine toward x 0, y +5, z +1.8 (rel to origin) until no more cti
                // mine toward x +1.15, y +4, z +1.15 (rel to origin) until no more cti
                // (each only when a sample finds a log that way first)
                ...AIMS.map(([x, y, z]) => mine_if_log(() => point(i, j, x, y, z))),
            )),
        )),
        // unshift (input.Hold lets go of it here)
    )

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

    return new SequenceNode(
        // start in corner a
        new ActionNode(() => {
            state.origin = move.origin()
            state.trunk = resolve(trunk) // which corner it stands in may change per tree (see tree_farm)
        }),

        // move mine to corner b
        timed("b", new mining.MoveMine(() => cell(1, 0), { tool: axe }), corner(1, 0)),

        // go round: d is beside b (c is across from it)
        // go to d do the same
        timed("d", new mining.MoveMine(() => cell(1, 1), { tool: axe }), corner(1, 1)),
        // go to c do the same
        timed("c", new mining.MoveMine(() => cell(0, 1), { tool: axe }), corner(0, 1)),
        // go to a do the same
        timed("a", new move.To(() => cell(0, 0)), corner(0, 0)),

        // next pillar up by 3 (from the middle of a, on logs: a stack is carried for sampling)
        timed("pillar",
            new move.To(() => state.origin),
            new build.Pillar(PILLAR, log, { slot: pick.SAMPLE_SLOT }),
        ),

        // hold shift
        timed("top", new input.Hold(SNEAK, new SequenceNode(
            // move to the center of the tree (abcd)
            new move.To(() => cell(0.5, 0.5).add(vec(0, PILLAR, 0)), { eps: STAND_TOLERANCE - 0.05 }),
            new move.Steer(() => cell(0.5, 0.5).add(vec(0, PILLAR, 0)), new SequenceNode(
                // next aim at the far corners of y +7 for efghijkl and chopall (hoe each cycle)
                chop_all(() => SECOND_RING.map(([i, j]) => far_corner(i, j, 7)), "always"),
                // next aim at y +6 corner ABCD's  (so not directly adjacent to abcd) and ChopAll (no hoe)
                chop_all(() => RING_CORNERS.map(([i, j]) => at(i, j, 6)), "never"),
                // next aim at y +7 abcd and ABCD's without the corners and ChopAll (one cycle, hoe start)
                chop_all(() => [...TRUNK, ...RING_SIDES].map(([i, j]) => at(i, j, 7)), "once"),
            )),
        ))),

        // unshift, move back to center of a, remove pillar and done
        timed("down",
            new move.To(() => state.origin.add(vec(0, PILLAR, 0))),
            new mining.Down(() => Math.floor(state.origin.y), { axe, at: () => state.origin }),
        ),

        // back in the middle of a, the move origin again: tree_basic replants from there
        new move.To(() => state.origin),
    )
}
