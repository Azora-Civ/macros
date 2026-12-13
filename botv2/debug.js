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
        return new ReactiveSequenceNode(
            new world.StayJoined(world.current_world()), // rejoin when kicked
            new ui.Line("Template farm", new SequenceNode(
                do_tree(2000, EAST, 5)
            )),
        )
    }
}

// S
// |         cols
// T - T - T ^
// |   |   | |  S -> start
// T   T   T |  T -> tree
// |   |   | |  - -> walkway with row_offset distance
// T - T - T |  | -> walkway with col_offset distance
// -----> rows


function do_tree(minetime, facing, distance) {
    const start_pos = vec.player()
    const up_to_tree = direction.relative_to(start_pos, facing, distance-1, 0, 0)
    const on_tree = direction.relative_to(start_pos, facing, distance, 0, 0)
    const tree_base = direction.relative_to(start_pos, facing, distance, 0, 1)

    const axe = item("diamond_axe").compacted(false).durability(10)
    const sapling = item("oak_sapling").compacted(false)

    return new ReactiveSelectorNode(
        new ReactiveSequenceNode(
            new move.Within(vec.box(start_pos, up_to_tree)),
            new inventory.Holding(axe, 0,
                new look.At(
                    tree_base,
                    new input.Hold(
                        ATTACK,
                        new move.To(tree_base)
                    )
                ),
            )
        ),
        new ReactiveSequenceNode(
            new move.Within(vec.box(on_tree)),
            new SequenceNode(
                new inventory.Holding(axe, 0,
                    new look.Towards(facing, -90,
                        new input.Hold(
                            ATTACK,
                            new move.Steer(tree_base,
                                new wait.Millis(minetime)
                            )
                        )
                    ),
                ),
                new inventory.Holding(sapling, 1,
                    new look.Towards(facing, 90,
                        new input.Hold(
                            USE,
                            new move.Steer(tree_base,
                                new wait.Millis(200)
                            )
                        )
                    ),
                )
            )
        ),
        new world.AskForHelp("Failed to do the tree.")
    )
}
