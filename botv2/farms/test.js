/*
 * A farm: copy this file, fill it in, and add it to _index.js.
 *
 *   name   shown in chat and on the HUD, and used by /bot farm <name>
 *   area   where the farm is: pressing the key in (or near) it starts this farm
 *   tree   builds a fresh tree for each run (built in the service, when the run starts)
 */
const {tree} = require("./template");
module.exports = {
    name: "Template farm",

    area: vec.box(vec(358, -51, 399)),

    tree: () => {


        return new ReactiveSequenceNode(
            new world.StayJoined(world.current_world()), // rejoin when kicked
            new ui.Line("Template farm", new SequenceNode(
                new move.Here(),
                // ... the farm's steps

            )),
        )
    }
}

function do_tree(minetime, direction, distance) {
    const tree_base = () => direction.relative_to(move.origin(), direction, distance, 0, 1)
    const axe = item("diamond_axe").compacted(false).durability(10)

    const node_tree = SequenceNode(
        new move.Here(),
        walk_mine(tree_base, tree_base, axe, 0)


    )

    return node_tree
}

function walk_mine(pos, target, wanted, slot, {eps = EPS, diagonal = true, stuck_ms = 2000} = {}) {
    return new inventory.Holding(wanted, slot,
        new look.At(
            target,
            new input.Hold(
                ATTACK,
                new move.To(pos, {eps, diagonal, stuck_ms})
            )
        ),
    )
}
