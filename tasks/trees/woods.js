/**
 * What a tree farm needs to know about a wood: its sapling, log and drops, and, for woods not
 * chopped straight up, how to chop and replant one tree.
 *
 *   const kind = woods("dark_oak", { axe, trunk: [EAST, SOUTH] })
 *
 * The result (everything but the items is optional, with the defaults of a straight trunk):
 *   - sapling, log: the items (uncompacted, unnamed); drops: what to throw away
 *   - chop(), plant(): build the nodes that chop and replant a tree (null: tree_basic's own,
 *     straight up and one sapling below)
 *   - cells(spot): the cells of the tree at `spot`, any of which the bot may come into (a 2x2: all four)
 *   - enter(spot, entry): the bot is coming into the tree at `spot` by its cell `entry`
 *   - area(spot): where the bot may go while at the tree (null: its column)
 *   - drop_dir: which way to throw the drops (null: towards the middle of the farm)
 *   - per_tree: what a tree takes, as estimates for farm.needs(): saplings, axe_uses (null:
 *     about the logs), hoe_uses
 *
 * @param {string} wood e.g. "oak", "acacia", "dark_oak"
 * @param {{ axe: any, trunk?: [number, number] | null }} options trunk: for a 2x2 (dark_oak),
 *   the two directions from each tree's spot to the rest of it
 */
module.exports = function woods(wood, { axe, trunk = null }) {
    const sapling = plain(`${wood}_sapling`)
    const log = plain(`${wood}_log`)
    const straight = {
        sapling,
        log,
        drops: [log, plain(`${wood}_leaves`), plain("stick"), plain("minecraft:apple")],
        /** @type {(() => BaseNode) | null} */
        chop: null,
        /** @type {(() => BaseNode) | null} */
        plant: null,
        cells: (spot) => [spot],
        enter: (spot, entry) => {},
        /** @type {((spot: any) => any) | null} */
        area: null,
        /** @type {number | (() => number) | null} */
        drop_dir: null,
        per_tree: { saplings: 1, axe_uses: null, hoe_uses: 0 },
    }
    const shape = SHAPES[wood]?.({ axe, sapling, log, trunk }) ?? {}
    return { ...straight, ...shape, per_tree: { ...straight.per_tree, ...shape.per_tree } }
}

/**
 * Walks round a 2x2 from the corner the bot stands in (`corner`: the directions to the rest of
 * it), through the other three cells and back: picks up the items that got stuck on it. Plain
 * walking, no attack, so the saplings just planted stay. The move origin is the corner again after.
 */
function round_square(corner) {
    return new ActionNode(function* round_square() {
        const origin = move.origin()
        const dirs = resolve(corner)
        for (const [i, j] of [[1, 0], [1, 1], [0, 1], [0, 0]]) {
            if ((yield* run_node(new move.To(direction.cell(origin, dirs, i, j)))) === Status.FAILURE) {
                throw new Error("Couldn't walk round the 2x2")
            }
        }
        move.set_origin(origin)
    })
}

/** An item, uncompacted and unnamed. */
function plain(id) {
    return item(id).compacted(false).named(false)
}

/** The woods that aren't a straight trunk, by name: what they change (see the top). */
const SHAPES = {
    acacia: ({ axe, log }) => ({
        chop: () => tasks.chop_acacia(axe, { log }),
        per_tree: { hoe_uses: 20 },
    }),

    dark_oak: ({ axe, sapling, log, trunk }) => {
        if (!trunk) throw new Error("A dark oak farm needs `trunk`: the two directions from the tree's spot to the rest of its 2x2")
        // the snake comes to a 2x2 from different sides: the directions from the corner the bot
        // came in by to the rest of it (from the spot's corner before any approach)
        let corner = trunk
        const corner_trunk = () => corner
        return {
            chop: () => tasks.chop_dark_oak(axe, { trunk: corner_trunk, log }),
            // then round the 2x2 and back, picking up items left lying on the platform
            plant: () => new SequenceNode(tasks.plant_square(sapling, corner_trunk), round_square(corner_trunk)),
            cells: (spot) => direction.square(spot, trunk),
            // each of the 2x2's directions turned around when the entry lies that way from the spot
            enter: (spot, entry) => {
                const offset = entry.floor().sub(spot.floor())
                corner = trunk.map(dir => offset.dot(direction.to_vec(dir)) > 0 ? direction.back(dir) : dir)
            },
            // the chop steps into the rest of the 2x2, from the corner it's in
            area: (pos) => vec.box(pos, direction.cell(pos, corner, 1, 1).add(vec(0, tasks.tree_basic.HEIGHT, 0))),
            // away from the rest of the 2x2 (from the NW cell of a 2x2 east and south: NORTHWEST):
            // towards the farm's middle the drops can land on the tree's own platform
            drop_dir: () => direction.back(direction.between(...corner)),
            per_tree: { saplings: 4, axe_uses: 50, hoe_uses: 80 },
        }
    },
}
