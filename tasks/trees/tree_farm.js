module.exports = tree_farm

// current goal: A tree farm script.
// A tree farm is build up in layers and this script needs to mine single layer
// it is given:
// - start: beginning position. Can be used as a root
// - row/col specs: direction, number, and offset between rows/cols. NOTE: row_direction specifies what direction to go to increase the row number
// - wood: the kind of tree, e.g. "oak": gives the sapling to replant and the items to drop
// - axe: what to chop with
// - options: { logs, chop, plant, trunk }: logs is about how many logs a tree has (for what a harvest needs); the others are passed on to tasks.tree_basic, which mines each tree (see WOODS at the bottom: acacia and dark_oak chop their own way; dark_oak needs `trunk`, the directions from the tree's spot to the rest of its 2x2). It can be assumed that it only really fails because it lacks items (no axe or no sapling to replant)
// At the end of a row, or when the inventory is full, it drops the logs, leaves, sticks and apples (uncompacted, unnamed)
// it tracks the id of up to which tree it has farmed
// To check a tree: walk into the tree while mining the second log (enough to use direction and pitch=0 rather than block position)
// if check tree times out because it cannot pass the first log, its not mined. Otherwise assume it is mined
// To mine a tree: walk into the tree while mining between the first and second log, then start tasks.tree_basic, then mark this tree as complete
// if mining the tree fails its most likely because there is no axe or sapling. This is handled outside this node, but walk back to S by backtracking, until col=0
// if walking back to where it was if its at col=0 and this and the next row are presumed done it should try to skip ahead by testing that tree

//
//      --------> rows
// cols
//  ^   T - T - T
//  |   |   |   |    S -> start
//  |   T   T   T    T -> tree
//  |   |   |   |    - -> walkway with row_offset distance between each tree and row_direction
//  |   T - T - T    | -> walkway with col_offset distance between each tree and col_direction
//      |            rows x cols -> number of trees
//      S
/** Axe uses more than a tree is expected to take, before starting it. */
const SPARE_AXE_USES = 3

function tree_farm(start, rows, row_offset, row_direction, cols, col_offset, col_direction, wood, axe, { logs = 3, chop = null, plant = null, trunk = null } = {}) {
    start = start.center()

    const sapling = plain(`${wood}_sapling`)
    const drops = [plain(`${wood}_log`), plain(`${wood}_leaves`), plain("stick"), plain("minecraft:apple")]
    // how this wood is chopped and replanted, and what a tree takes (see WOODS)
    const kind = WOODS[wood]?.({ wood, axe, sapling, trunk, corner_trunk: () => state.trunk }) ?? {}
    /** The cells of the tree at `spot` (a 2x2: all four), any of which the bot may come into. */
    const cells = (spot) => kind.cells?.(spot) ?? [spot]
    chop ??= kind.chop ?? null // a function building the node; null: straight up, see tasks.tree_basic
    plant ??= kind.plant ?? null // likewise; null: one sapling below
    const per_tree = { saplings: 1, axe_uses: null, hoe_uses: 0, ...kind.per_tree }
    // a tree is only started with an axe that lasts the whole tree: the axe description keeps
    // a reserve (e.g. 10 left), and an axe just above it would drop below halfway up the trunk,
    // leaving it stuck in the tree. A few uses spare, as a tree may be taller than `logs`.
    const tree_axe = item.of(axe).durability(item.of(axe).min_durability + (per_tree.axe_uses ?? resolve(logs) + 1) + SPARE_AXE_USES)

    const state = {
        completed_tree: -1,
        // a 2x2 tree: the directions from the corner the bot came in by to the rest of it (set on
        // each approach: the snake comes to the 2x2 from different sides)
        trunk,
    }

    const row_vec = direction.to_vec(row_direction).scale(row_offset)
    const col_vec = direction.to_vec(col_direction).scale(col_offset)

    const first_tree_pos = tree_vec2_to_pos(vec.ZERO)
    const far_tree_pos = tree_vec2_to_pos(vec(rows-1, cols-1, 0))

    // where the bot may be: the walkways and tree spots, high enough for a chop that climbs, and
    // the area a chop works in (kind.area: e.g. the rest of a 2x2), at the corner trees
    const reach = [
        vec.box(start, far_tree_pos.add(vec(0, 16, 0))),
        ...(kind.area ? [kind.area(first_tree_pos), kind.area(far_tree_pos)] : []),
    ]
    const full_bounds = vec.box(
        vec(Math.min(...reach.map(b => b.min.x)), Math.min(...reach.map(b => b.min.y)), Math.min(...reach.map(b => b.min.z))),
        vec(Math.max(...reach.map(b => b.max.x)), Math.max(...reach.map(b => b.max.y)), Math.max(...reach.map(b => b.max.z))),
    )
    const tree_bounds = vec.box(first_tree_pos, far_tree_pos)
    const tree_bounds_size = tree_bounds.size()
    const last_id = rows * cols - 1

    function tree_vec2_to_pos(vector) {
        return start
            .add(row_vec.scale(vector.x))
            .add(col_vec.scale((vector.y+1)))
    }

    function pos_to_tree_vec2(vector) {
        // clamp to tree_bounds and floor
        const in_box = tree_bounds.clamp(vector).floor()
        // bring it into farm space such that 0,0 -> tree 0,0 (and 1,0 the next row, 0,1 the next col)
        const ft_relative = in_box.sub(first_tree_pos.floor()).flat()
        const farm_x = ft_relative.dot(row_vec) / (row_offset * row_offset)
        const farm_y = ft_relative.dot(col_vec) / (col_offset * col_offset)
        // ceil x
        const x = Math.min(Math.ceil(farm_x), rows - 1)
        // ceil y if x is even otherwise floor
        const y = Math.min(Math.max(x % 2 === 0 ? Math.ceil(farm_y) : Math.floor(farm_y), 0), cols - 1)
        return vec(x, y, 0)
    }

    function tree_vec2_to_id(vector) {
        let id = vector.x * cols
        if (vector.x % 2 === 0) {
            id += vector.y
        } else {
            id += cols - vector.y - 1
        }
        return id
    }

    function tree_id_to_vec2(id) {
        id = Math.min(Math.max(id, 0), last_id) // start (-1) has no tree position: use tree_id_to_pos

        const x = Math.floor(id / cols) // the row: every row has cols trees
        const rest = id % cols // how far along that row
        const y = x % 2 === 0 ? rest : (cols - rest - 1) // odd rows run back
        return vec(x, y, 0)
    }

    function pos_to_id() {
        const player_pos = vec.player().floor()
        if (player_pos.same_block(start)) return -1
        return tree_vec2_to_id(pos_to_tree_vec2(player_pos))
    }

    function tree_id_to_pos(id) {
        if (id < 0) return start // -1: at start, like pos_to_id
        return tree_vec2_to_pos(
            tree_id_to_vec2(id)
        )
    }

    /** Whether the player is on the line (same x or same z block) through `pos`: on the walkway to it. */
    function lined_up(pos) {
        const a = vec.player().floor().sub(pos.floor())
        return a.x === 0 || a.z === 0
    }

    /**
     * Of the cells of the tree at `spot`, the one the bot comes to first: lined up with it (on
     * its walkway), the nearest. `spot` itself when none is.
     */
    function entry_cell(spot) {
        const player = vec.player()
        const on_way = cells(spot).filter(lined_up)
        if (on_way.length === 0) return spot
        return on_way.reduce((best, cell) => cell.distance(player) < best.distance(player) ? cell : best)
    }

    /**
     * The 2x2's directions (trunk, given from `spot`'s corner) as seen from its corner `entry`:
     * each one turned around when the entry lies that way from the spot.
     */
    function corner_trunk(spot, entry) {
        const offset = entry.floor().sub(spot.floor())
        return trunk.map(dir => offset.dot(direction.to_vec(dir)) > 0 ? direction.back(dir) : dir)
    }

    // walk into a tree while mining the second log: passing means it was mined,
    // getting stuck (move.To fails) means the first log is still there
    function test_tree(target_id) {
        const local_state = {}
        return new BehaviourNode({
                condition: () => {
                    local_state.target_id = resolve(target_id)
                    local_state.target = tree_id_to_pos(local_state.target_id)
                    return true
                },
                proceed: () => lined_up(local_state.target),
                goal: () => local_state.target.same_block(vec.player()),
                goal_always: true,
                retry: () => {
                    // not mined after all: everything from here on needs mining
                    if (local_state.target_id >= 0)
                        state.completed_tree = Math.min(state.completed_tree, local_state.target_id - 1)
                    return false
                },
            }, new NestNode(
                new look.Forward(),
                new inventory.Holding(null, 0),
                new input.Hold(ATTACK),
                new move.To(() => local_state.target),
            )
        )
    }

    // walk into a tree while mining between the first and second log, then mine the rest
    // (tasks.tree_basic, dropping at the end of a row or when the inventory is full), mark it done
    function mine_tree(target_id) {
        const local_state = {}
        const tree_node = tasks.tree_basic(axe, sapling, {
            log: drops[0],
            chop: chop?.() ?? null,
            plant: plant?.() ?? null,
            center: tree_bounds.center(),
            drop_dir: kind.drop_dir ?? null,
            area: kind.area ?? null,
            drop: () => local_state.target_id % cols === cols - 1 || inventory_full() ? drops : null,
        })
        return new BehaviourNode({
                condition: () => {
                    local_state.target_id = resolve(target_id)
                    local_state.target = tree_id_to_pos(local_state.target_id)
                    local_state.reached = false
                    return true
                },
                proceed: () => local_state.reached || lined_up(local_state.target),
                goal: () => state.completed_tree >= local_state.target_id,
            }, new SequenceNode(
                new progress.Set(0, 2, "Approaching"),
                // the bottom is mined even when the top isn't (tree_do_mine off): it would block the
                // way and the planting
                // into the tree's first cell on the way (a 2x2 has several: the one it comes to)
                new DynamicNode(() => {
                    local_state.entry = entry_cell(local_state.target)
                    if (trunk) state.trunk = corner_trunk(local_state.target, local_state.entry)
                    return new NestNode(
                        new look.At(() => local_state.entry.add(vec(0, 1, 0))),
                        new inventory.Holding(config.get("tree_do_mine") ? tree_axe : axe, 0),
                        new input.Hold(ATTACK),
                        new move.To(() => local_state.entry),
                    )
                }),
                new ActionNode(() => { local_state.reached = true }),
                new progress.Set(1, 2, "Chopping"),
                tree_node,
                // back onto the tree's spot (a 2x2 entered by another corner: through the sapling),
                // on the walkways for the next tree: on the way going back up a row, and where
                // the row walkways start
                new move.To(() => local_state.target),
                new ActionNode(() => { state.completed_tree = local_state.target_id }),            )
        )
    }

    /**
     * The tree to skip to from tree `id` (going `step`: 1 forward, -1 back), or null.
     * Only at the start or end of a row (col 0 or the last col, where the walkways between rows
     * are), straight across to the neighbouring row, when that saves snaking through a row, and
     * only to a tree that's done.
     */
    function skip_target(id, step) {
        if (id < 0) return null
        const cell = tree_id_to_vec2(id)
        if (cell.y !== 0 && cell.y !== cols - 1) return null
        const x = cell.x + step
        if (x < 0 || x >= rows) return null

        const skip_id = tree_vec2_to_id(vec(x, cell.y, 0))
        if (Math.abs(skip_id - id) <= 1) return null // that's the next tree anyway
        if (skip_id > state.completed_tree) return null // not done yet: snake there instead
        return skip_id
    }

    // walk the snake one tree at a time: forward until every tree is done, or back to start.
    // Trees presumed done are tested, the others mined. At the start or end of a row it skips
    // straight to the next row when it can.
    function traverse(forward) {
        const local_state = {}
        return new BehaviourNode({
                condition: () => {
                    local_state.forward = resolve(forward)
                    return true
                },
                goal: () => local_state.forward
                    ? state.completed_tree === last_id
                    : vec.player().same_block(start),
                goal_always: true,
                // each run of the child is one step: keep stepping while steps succeed; a failed
                // step (mining failed: most likely out of axes or saplings) ends the traverse
                repeat: true,
            }, new SequenceNode(
                // plan the step, once at its start (not per tick: while walking the position changes)
                new ActionNode(() => {
                    // pos_to_id rounds towards the next tree: between two trees it's the one ahead
                    const id = pos_to_id()
                    const in_tree = cells(tree_id_to_pos(id)).some(cell => vec.player().same_block(cell))
                    const step = local_state.forward ? 1 : -1

                    local_state.from_id = id
                    local_state.skip_id = in_tree ? skip_target(id, step) : null
                    if (local_state.forward) local_state.target_id = in_tree ? id + 1 : id
                    else local_state.target_id = id - 1
                }),
                new SelectorNode(
                    // skip to the next row; if that tree isn't mined after all (the test lowered
                    // completed_tree, so the next step snakes instead), walk back to the tree it
                    // came from rather than stand on the walkway's edge
                    new SequenceNode(
                        new ConditionNode(() => local_state.skip_id !== null),
                        new SelectorNode(
                            test_tree(() => local_state.skip_id),
                            new NestNode(
                                new look.Forward(),
                                new move.To(() => tree_id_to_pos(local_state.from_id)),
                            ),
                        ),
                    ),
                    new SequenceNode(
                        new ConditionNode(() => local_state.target_id <= state.completed_tree),
                        test_tree(() => local_state.target_id),
                    ),
                    new SequenceNode(
                        new ConditionNode(() => local_state.target_id > state.completed_tree),
                        mine_tree(() => local_state.target_id),
                    ),
                ),
            )
        )
    }

    // help.Needs: when this fails, asking for help says what the rest of the harvest is missing
    // after a pause it plans again from where the player is: you can move it anywhere in the farm
    // (at the start or not) while paused, and it carries on from there
    const node = new help.Needs(() => node.needs(), new FreshAfterPauseNode(new ReactiveSequenceNode(
        new move.Within(full_bounds),
        new progress.Set(() => state.completed_tree+1, last_id+1, "Tree"),
        new SequenceNode(
            // up a tree (a dark oak chop halted halfway by a pause): come down first, then plan
            new mining.Down(Math.floor(start.y), { axe }),
            new SelectorNode(
                new SequenceNode( // the layer, then back to start
                    traverse(true),
                    traverse(false),
                    new ActionNode(() => { state.completed_tree = -1 }), // next run is a new harvest
                ),
                new SequenceNode( // failed (out of items): back to start, and fail for whoever refills
                    traverse(false),
                    new ActionNode(() => Status.FAILURE),
                ),
            ),
        ),
    )))

    // for whoever restocks, outside: inventory.missing(farm.needs()) is the shortfall
    /** Trees still to do this harvest (all of them once a harvest is done). */
    node.remaining = () => last_id - state.completed_tree
    /** What the rest of the harvest needs: saplings, axe uses (about logs + 1) and hoe uses per tree. */
    // (by the settings: no saplings when not planting; when not mining the top, an axe use or
    // two per tree for the bottom, and no hoe)
    node.needs = () => {
        const mine = config.get("tree_do_mine")
        const plant = config.get("tree_do_plant")
        const axe_uses = mine ? per_tree.axe_uses ?? resolve(logs) + 1 : 2
        return item.list(
            ...(plant ? [sapling.times(node.remaining() * per_tree.saplings)] : []),
            item.of(axe).uses(node.remaining() * axe_uses),
            ...(mine && per_tree.hoe_uses > 0 ? [item.tools.hoe.uses(node.remaining() * per_tree.hoe_uses)] : []),
        )
    }
    return node
}


/** An item, uncompacted and unnamed. */
function plain(id) {
    return item(id).compacted(false).named(false)
}

/**
 * Woods that aren't chopped straight up, by name: given { wood, axe, sapling, trunk }, how to
 * chop and replant one tree (functions building the nodes), which way to throw the drops
 * (drop_dir; default: towards the middle of the farm), where the bot may go meanwhile (area,
 * given the tree's spot; default its column) and what a tree takes (per_tree:
 * saplings, axe_uses, hoe_uses; estimates, for farm.needs()).
 */
const WOODS = {
    acacia: ({ axe }) => ({
        chop: () => tasks.chop_acacia(axe, { log: plain("acacia_log") }),
        per_tree: { hoe_uses: 20 },
    }),
    // trunk: from the tree's spot; corner_trunk(): from the corner the bot came in by, this tree
    dark_oak: ({ axe, sapling, trunk, corner_trunk }) => {
        if (!trunk) throw new Error("A dark oak farm needs `trunk`: the two directions from the tree's spot to the rest of its 2x2")
        /** `pos` and the cells `dirs` lead to from it: the whole 2x2. */
        const square = (pos, [a, b]) => [pos, pos.add(direction.to_vec(a)), pos.add(direction.to_vec(b)),
            pos.add(direction.to_vec(a)).add(direction.to_vec(b))]
        return {
            chop: () => tasks.chop_dark_oak(axe, { trunk: corner_trunk, log: plain("dark_oak_log") }),
            cells: (spot) => square(spot, trunk),
            // the chop steps into the rest of the 2x2 (from the corner it's in: before any
            // approach, the spot's)
            area: (pos) => {
                const [a, b] = corner_trunk()
                return vec.box(pos, pos.add(direction.to_vec(a)).add(direction.to_vec(b)).add(vec(0, 16, 0)))
            },
            plant: () => tasks.plant_square(sapling, corner_trunk),
            // away from the rest of the 2x2 (from the NW cell of a 2x2 east and south: NORTHWEST):
            // towards the farm's middle the drops can land on the tree's own platform
            drop_dir: () => direction.back(direction.between(...corner_trunk())),
            per_tree: { saplings: 4, axe_uses: 50, hoe_uses: 80 },
        }
    },
}

/** Whether every main and hotbar slot holds something. */
function inventory_full() {
    const inv = Player.openInventory()
    return inventory.slots("main", "hotbar").every(slot => !inv.getSlot(slot).isEmpty())
}
