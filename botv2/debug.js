/*
 * A scratchpad for trying things out. With the "debug" setting on (/bot config debug true),
 * pressing the script key where there's no farm runs this tree instead of saying so.
 * It runs like a farm: press again to pause, hold to stop.
 *
 * The service loads this once: after editing, hold the key while idle to reload.
 */
const {tree} = require("./farms/template");
module.exports = {
    name: "Debug",



    tree: () => {
        return new ReactiveSequenceNode(
            new world.StayJoined(world.current_world()),

            tree_farm(vec.player(),
                4, 5, SOUTH,
                4, 5, EAST,
                do_tree_basic(item("axe"), item("sapling"), 2000),
                new ActionNode(() => {}),
                item("axe"), item("sapling")
            ),
        )
    }
}

// current goal: A tree farm script.
// A tree farm is build up in layers and this script needs to mine single layer
// it is given:
// - start: beginning position. Can be used as a root
// - row/col specs: direction, number, and offset between rows/cols. NOTE: row_direction specifies what direction to go to increase the row number
// - tree_node: a node that is used to actually mine the tree. It can be assumed that it only really fails because it lacks items (no axe or no sapling to replant)
// - drop_node: a node that should run when completing a row. It throws away excess items to prevent the inventory from filling up. (mined logs and leaves for example)
// it tracks the id of up to which tree it has farmed
// To check a tree: walk into the tree while mining the second log (enough to use direction and pitch=0 rather than block position)
// if check tree times out because it cannot pass the first log, its not mined. Otherwise assume it is mined
// To mine a tree: walk into the tree while mining between the first and second log, then start the tree_node, then mark this tree as complete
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
function tree_farm(start, rows, row_offset, row_direction, cols, col_offset, col_direction, tree_node, drop_node, axe, sapling) {
    start = start.center()

    const state = {
        completed_tree: -1,
    }

    const row_vec = direction.to_vec(row_direction).scale(row_offset)
    const col_vec = direction.to_vec(col_direction).scale(col_offset)

    const first_tree_pos = tree_vec2_to_pos(vec.ZERO)
    const far_tree_pos = tree_vec2_to_pos(vec(rows-1, cols-1, 0))

    const full_bounds = vec.box(start, far_tree_pos)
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
                new inventory.Holding(axe, 0),
                new input.Hold(ATTACK),
                new move.To(() => local_state.target),
            )
        )
    }

    // walk into a tree while mining between the first and second log, then mine the rest
    // (tree_node), mark it done, and drop at the end of a row
    function mine_tree(target_id) {
        const local_state = {}
        return new BehaviourNode({
                condition: () => {
                    local_state.target_id = resolve(target_id)
                    local_state.target = tree_id_to_pos(local_state.target_id)
                    local_state.reached = false
                    state.mine_failed = false
                    return true
                },
                proceed: () => local_state.reached || lined_up(local_state.target),
                goal: () => state.completed_tree >= local_state.target_id,
                retry: () => {
                    state.mine_failed = true // most likely out of axes or saplings: traverse stops
                    return false
                },
            }, new SequenceNode(
                new progress.Set(0, 2, "Approaching"),
                new NestNode(
                    new look.At(() => local_state.target.add(vec(0, 1, 0))),
                    new inventory.Holding(axe, 0),
                    new input.Hold(ATTACK),
                    new move.To(() => local_state.target),
                ),
                new ActionNode(() => { local_state.reached = true }),
                new progress.Set(1, 2, "Chopping"),
                tree_node,
                new ActionNode(() => { state.completed_tree = local_state.target_id }),
                new SelectorNode( // drop at the end of a row
                    new ConditionNode(() => local_state.target_id % cols !== cols - 1),
                    drop_node,
                ),
            )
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
                // each run of the child is one step; keep stepping, unless mining failed
                retry: () => !state.mine_failed,
            }, new SequenceNode(
                // plan the step, once at its start (not per tick: while walking the position changes)
                new ActionNode(() => {
                    // pos_to_id rounds towards the next tree: between two trees it's the one ahead
                    const id = pos_to_id()
                    const in_tree = vec.player().same_block(tree_id_to_pos(id))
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

    return new ReactiveSequenceNode(
        new move.Within(full_bounds),
        new progress.Set(() => state.completed_tree+1, last_id+1, "Tree"),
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
    )
}


function do_tree_basic(axe, sapling, mine_time) {
    const state = {}

    return new SequenceNode(
        // clean state
        new ActionNode(() => {
            state.position = move.origin()
            state.box = vec.box(state.position)
        }),
        // run
        new ReactiveSequenceNode(
            new move.Within(() => state.box),
            new SequenceNode(
                // mine top
                new NestNode(
                    new move.Steer(() => state.position),
                    new inventory.Holding(axe, 0),
                    new look.Towards(direction.of_player, -90),
                    new input.Hold(ATTACK),
                    new wait.Millis(mine_time)
                ),

                // replant
                new NestNode(
                    new move.Steer(() => state.position),
                    new inventory.Holding(sapling, 1),
                    new look.Towards(direction.of_player, 90),
                    new input.Hold(USE),
                    new wait.Millis(200)
                ),
            )
        )
    )
}
