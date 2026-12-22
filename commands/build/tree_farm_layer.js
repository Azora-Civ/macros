/*
 * /bot build tree_farm_layer <row_dir> <col_dir> [rows] [cols] [row_offset] [col_offset] [big] [chest]
 */
const args = require("../_args.js")

module.exports = {
    help: "Builds one layer of a tree farm: dirt or moss for each tree, joined by glass pane walkways. "
        + "Stand on the layer's start (on a layered farm, its lodestone), one col_offset before the "
        + "first tree. Prints what it needs, shows the outline and pauses first.",
    usage: [["<row_dir> <col_dir> [rows=5] [cols=5] [row_offset=5] [col_offset=5] [big=false] [chest=true]",
        "as in the farm's tasks.tree_farm: rows follow each other <row_offset> apart <row_dir>, the trees "
        + "of a row <col_offset> apart <col_dir>; big=true for 2x2 trees; chest: a supply chest one block "
        + "back from the start, restocked from at the start of a row; short of panes, it crafts glass from "
        + "the chest at a crafting table beside it, if there is one"]],
    needs: "dirt or moss blocks (mixed is fine), and glass panes (or glass, with the crafting table)",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.dir("row_dir"), args.dir("col_dir"),
            args.int("rows", 1), args.int("cols", 1),
            args.int("row_offset", 2), args.int("col_offset", 2),
            args.bool("big"), args.bool("chest"),
        ], 2)
    },

    run(arg) {
        const [row_dir, col_dir] = args.parse_dirs(arg("row_dir"), arg("col_dir"))
        return tasks.build_tree_farm_layer(row_dir, col_dir, {
            rows: arg("rows", 5),
            cols: arg("cols", 5),
            row_offset: arg("row_offset", 5),
            col_offset: arg("col_offset", 5),
            big: Boolean(arg("big", false)),
            chest: Boolean(arg("chest", true)),
        })
    },
}
