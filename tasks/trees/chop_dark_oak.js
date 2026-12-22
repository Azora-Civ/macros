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
/** How close to that it walks: within 0.08 (move.To adds 0.05). */
const STAND_EPS = 0.03
/** Ray aims, [x, y, z]: the column beside it along x, along z, and the corner one. */
const AIMS = [[1.8, 5, 0], [0, 5, 1.8], [1.39, 4, 1.39]]
/** A block mined along a ray (MineTimed) must break within these shares of one log's time. */
const MIN_LOG_SHARE = 0.75
const MAX_LOG_SHARE = 1.75
/** How high straight up aims. */
const UP = 5
/** How high the pillar goes. */
const PILLAR = 3
/** How long it punches the ground before pillaring (a sapling there breaks in one hit). */
const PUNCH_TICKS = 2
/** How far out from a column's middle a far corner aim is (along both): 0.1 inside its edge. */
const FAR_CORNER = 0.4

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

    const cell = (i, j) => direction.cell(state.origin, state.trunk, i, j)
    /** Column (i, j) (cells from a, along trunk[0] and trunk[1]; fractions allowed), `y` above a's feet. */
    const at = (i, j, y) => cell(i, j).add(vec(0, y, 0))
    const outward = (n) => n < 0.5 ? -1 : 1
    /** In column (i, j): `x`, `y`, `z` from its middle, x and z outwards from the tree. */
    const point = (i, j, x, y, z) => at(i + outward(i) * x, j + outward(j) * z, y)
    const far_corner = (i, j, y) => point(i, j, FAR_CORNER, y, FAR_CORNER)

    const log_ticks = () => mining.block_ticks(mining.hardness.LOG)
    const mine_toward = (target) => new mining.MineTimed(target, {
        tool: axe,
        min: () => MIN_LOG_SHARE * log_ticks(),
        max: () => MAX_LOG_SHARE * log_ticks(),
    })
    const mine_if_log = (target) => new pick.IfFound(target, log, mine_toward(target))
    const chop_all = (targets, hoe_rounds) => new pick.ClearAll(targets, { block: log, tool: axe, ticks: mining.chop_ticks, hoe, hoe_rounds })
    const sneak_at = (pos, child) => new input.Hold(SNEAK, new move.StandAt(pos, child, { eps: STAND_EPS }))

    /** Cell (i, j), the bot in it already. */
    const corner = (i, j) => new SequenceNode(
        // mine straight up until no more cti
        new move.Steer(() => cell(i, j), mine_toward(() => at(i, j, UP))),

        // hold shift for now
        // on b walk towards x +.2, z +.2, low tolerance around .08
        sneak_at(() => point(i, j, STAND, 0, STAND), new SequenceNode(
            // mine toward x +1.8, y +5, z 0 (rel to origin) until no more cti
            // mine toward x 0, y +5, z +1.8 (rel to origin) until no more cti
            // mine toward x +1.15, y +4, z +1.15 (rel to origin) until no more cti
            // (each only when a sample finds a log that way first)
            ...AIMS.map(([x, y, z]) => mine_if_log(() => point(i, j, x, y, z))),
        )),
        // unshift
    )

    return new SequenceNode(
        // start in corner a
        new ActionNode(() => {
            state.origin = move.origin()
            state.trunk = resolve(trunk) // which corner it stands in may change per tree (see tree_farm)
        }),

        // move mine to corner b
        // go round: d is beside b (c is across from it)
        // go to d do the same
        // go to c do the same
        ...[[1, 0], [1, 1], [0, 1]].map(([i, j]) => new SequenceNode(new mining.MoveMine(() => cell(i, j), { tool: axe }), corner(i, j))),

        // go to a do the same
        new SequenceNode(new move.To(() => cell(0, 0)), corner(0, 0)),

        // next pillar up by 3 (from the middle of a, on logs: a stack is carried for sampling)
        new move.To(() => state.origin),
        // punch the ground first: a sapling there (it isn't replaceable) would block the pillar.
        // A sapling breaks at once and costs no durability; the ground takes far longer than this
        new move.Steer(() => state.origin, mining.settled(() => state.origin, new input.Hold(ATTACK, new wait.Ticks(PUNCH_TICKS)))),
        new build.Pillar(PILLAR, log, { slot: pick.SAMPLE_SLOT }),

        // hold shift
        // move to the center of the tree (abcd)
        sneak_at(() => at(0.5, 0.5, PILLAR), new SequenceNode(
            // next aim at the far corners of y +7 for efghijkl and chopall (hoe each cycle)
            chop_all(() => SECOND_RING.map(([i, j]) => far_corner(i, j, 7)), Infinity),
            // next aim at y +6 corner ABCD's  (so not directly adjacent to abcd) and ChopAll (no hoe)
            chop_all(() => RING_CORNERS.map(([i, j]) => at(i, j, 6)), 0),
            // next aim at y +7 abcd and ABCD's without the corners and ChopAll (one cycle, hoe start)
            chop_all(() => [...TRUNK, ...RING_SIDES].map(([i, j]) => at(i, j, 7)), 1),
        )),

        // unshift, move back to center of a, remove pillar and done
        new move.To(() => at(0, 0, PILLAR)),
        new mining.Down(() => Math.floor(state.origin.y), { axe, at: () => state.origin }),

        // back in the middle of a, the move origin again: tree_basic replants from there
        new move.To(() => state.origin),
    )
}
