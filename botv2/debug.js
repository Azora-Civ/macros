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
        if (id < 0) return start
        if (id > last_id) id = last_id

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

    function test_tree(target_id) {
        const local_state = {}
        return new BehaviourNode({
                condition: () => {
                    local_state.target_id = resolve(target_id)
                    local_state.target = tree_id_to_pos(local_state.target_id)
                    return true
                },
                proceed: () => {
                    const a = vec.player().sub(local_state.target).floor()
                    return a.x === 0 || a.z === 0
                },
                goal: () => local_state.target.same_block(vec.player()),
                retry: () => {
                    state.completed_tree = Math.min(state.completed_tree, local_state.target_id)
                    return false
                },
                goal_always: true
            }, new NestNode(
                new look.Forward(),
                new inventory.Holding(axe, 0),
                new input.Hold(ATTACK),
                new move.To(() => tree_id_to_pos(local_state.target)),
            )
        )
    }

    function mine_tree(target_id) {
        const local_state = {}
        return new BehaviourNode({
                condition: () => {
                    local_state.target_id = resolve(target_id)
                    local_state.target = tree_id_to_pos(local_state.target_id)
                    local_state.reached = false
                    return true
                },
                proceed: () => {
                    const a = vec.player().sub(local_state.target).floor()
                    return a.x === 0 || a.z === 0 || local_state.reached
                },
                goal: () => state.completed_tree >= local_state.target_id
            }, new SequenceNode(
                new NestNode(
                    new look.At(() => local_state.target.add(vec(0,1,0))),
                    new inventory.Holding(axe, 0),
                    new input.Hold(ATTACK),
                    new move.To(() => local_state.target)
                ),
                new ActionNode(() => state.reached = true),
                tree_node,
                new ActionNode(() => state.completed_tree = local_state.target_id),
            )
        )
    }

    function traverse(forward) {
        const local_state = {}
        return new BehaviourNode({
                condition: () => {
                    local_state.forward = resolve(forward)
                    local_state.dir = local_state.forward ? 1 : -1
                },
                proceed: () => {
                    const id = pos_to_id()
                    const target = tree_id_to_pos(id + local_state.dir)

                    local_state.pos_id = id
                    local_state.target_id = target
                },
                goal: () => {
                    return vec.player().same_block(tree_id_to_pos(local_state.forward ? last_id : -1))
                }
            }, new SelectorNode(
                new SequenceNode(
                    new ConditionNode(() => local_state.target_id <= state.completed_tree),
                    test_tree(() => local_state.target_id)
                ),
                new SequenceNode(
                    new ConditionNode(() => local_state.target_id > state.completed_tree),
                    mine_tree(() => local_state.target_id)
                ),
            )
        )
    }

    return new ReactiveSequenceNode(
        new move.Within(full_bounds),
        new ActionNode(() => {
            state.local_tree_id = pos_to_id()
            state.local_tree_pos = tree_id_to_pos(state.local_tree_id)
            state.next_tree_id = state.local_tree_id + 1
            state.next_tree_pos = tree_id_to_pos(state.next_tree_id)
        }),
        new ReactiveSelectorNode(
            // move to start of next tree
            new ReactiveSequenceNode(
                new ConditionNode(() => state.local_tree_id === state.completed_tree && vec.player().same_block(state.local_tree_pos)),
                new DebugNode(() => "Walking to tree: " + state.next_tree_id, Status.SUCCESS),
                new NestNode(
                    new look.Forward(),
                    new input.Hold(ATTACK),
                    new move.To(() => state.next_tree_pos)
                ),

            ),
            // move to base of next tree
            new ReactiveSequenceNode(
                new ConditionNode(() => state.local_tree_id === state.completed_tree + 1 && !vec.player().same_block(state.local_tree_pos)),
                new DebugNode(() => "Starting tree: " + state.local_tree_id, Status.SUCCESS),
                new NestNode(
                    new look.At(() => state.local_tree_pos.add(vec(0,1,0))),
                    new inventory.Holding(item("axe"), 0),
                    new input.Hold(ATTACK),
                    new move.To(() => state.local_tree_pos)
                ),
            ),
            // mine rest of tree and mark complete
            new ReactiveSequenceNode(
                new ConditionNode(() => state.local_tree_id === state.completed_tree + 1 && vec.player().same_block(state.local_tree_pos)),
                new DebugNode(() => "Mining tree: " + state.local_tree_id, Status.SUCCESS),
                new SequenceNode(
                    tree_node,
                    new ActionNode(() => {
                        state.completed_tree = state.local_tree_id
                    })
                ),
            ),
            new DebugNode("Ran out of options!", Status.SUCCESS)
        ),
        new DebugNode(null, Status.RUNNING)
        //new ActionNode(() => (state.completed_tree === last_id && state.local_tree_id === -1) ? Status.SUCCESS : Status.RUNNING)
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
                    new move.Steer(() => state.pos),
                    new inventory.Holding(axe, 0),
                    new look.Towards(direction.of_player, -90),
                    new input.Hold(ATTACK),
                    new wait.Millis(mine_time)
                ),

                // replant
                new NestNode(
                    new move.Steer(() => state.pos),
                    new inventory.Holding(sapling, 1),
                    new look.Towards(direction.of_player, 90),
                    new input.Hold(USE),
                    new wait.Millis(200)
                ),
            )
        )
    )
}
