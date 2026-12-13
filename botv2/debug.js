/*
 * A scratchpad for trying things out. With the "debug" setting on (/bot config debug true),
 * pressing the script key where there's no farm runs this tree instead of saying so.
 * It runs like a farm: press again to pause, hold to stop.
 *
 * The service loads this once: after editing, hold the key while idle to reload.
 */
module.exports = {
    name: "Debug",



    tree: () => {
        return null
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
function tree_farm(start, rows, row_offset, row_direction, cols, col_offset, col_direction, tree_node, drop_node) {
    state = {
        completed_tree: -1
    }

    const bounds = vec.box(start, tree_vec2_to_pos(vec(rows-1, cols-1)))

    function test_tree(pos) {
        return
    }

    function mine_tree() {

    }

    function tree_vec2_to_pos(vector) {
        return start
            .add(direction.to_vec(row_direction).mul(vector.x))
            .add(direction.to_vec(col_direction).mul(vector.y))
    }

    function pos_to_tree_vec2(vector) {
        vector = vector.floor()
        const rel = vector.sub(start)
        const mapped = rel.mul()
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
        const x = id % cols
        const rest = id - (x * cols)
        const y = x % 2 === 0 ? rest : (cols - rest - 1)
        return vec(x, y, 0)
    }

    return
}




function do_tree_basic(axe, sapling, mine_time) {
    const state = {}

    return new ReactiveSequenceNode(
        new move.Within(() => {
            state.position ??= move.origin()
            state.box ??= vec.box(state.position)
            return state.box
        }),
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
}
