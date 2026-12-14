/*
 * /bot build tree_farm <along> <across> [rows] [cols] [offset] [big]
 */
const args = require("../_args.js")

module.exports = {
    help: "Builds the tree bases of a tree farm: dirt with glass pane walkways. Stand on the first "
        + "tree's dirt. Usage: /bot build tree_farm <along> <across> [rows=5] [cols=5] [offset=5] [big=false]: "
        + "trees follow each other <along>, rows <across>. big=true for 2x2 trees. Needs dirt and glass panes.",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.dir("along"), args.dir("across"),
            args.int("rows", 1), args.int("cols", 1), args.int("offset", 2), args.bool("big"),
        ], 2)
    },

    run(arg) {
        const [along, across] = args.parse_dirs(arg("along"), arg("across"))
        return tasks.build_tree_farm(across, along, {
            rows: arg("rows", 5),
            cols: arg("cols", 5),
            offset: arg("offset", 5),
            big: Boolean(arg("big", false)),
        })
    },
}
