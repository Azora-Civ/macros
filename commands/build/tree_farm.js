const args = require("./args.js")

module.exports = {
    help: "Builds a grid of tree bases (dirt with glass pane walkways). " +
        "Usage: /bot build tree_farm <row_dir> <col_dir> [rows=5] [cols=5] [offset=5] [big=false]. " +
        "Use big=true for 2x2 trees. Needs dirt and glass panes.",
    name: __filename
        .replace(/^.*[\\/]commands[\\/]/, "")
        .replace(/\.[^.]+$/, "")
        .replace(/[\\/]/g, " "), // defaults to filename w/o extension

    /**
     * @param {(callback: (builder: CommandBuilder) => CommandBuilder) => any} with_args
     */
    register(with_args) {
        args.chain(with_args, [
            args.dir("row_dir"),
            args.dir("col_dir"),
            args.int("rows", 1),
            args.int("cols", 1),
            args.int("offset", 2),
            args.bool("big"),
        ], 2)
    },

    run(arg) {
        let row_dir, col_dir
        try {
            row_dir = args.parse_dir(arg("row_dir"))
            col_dir = args.parse_dir(arg("col_dir"))
            args.assert_perpendicular(row_dir, col_dir)
        } catch (e) {
            bot.logger.info(e.message)
            return
        }

        require("../../utils/build_tree_farm.js")(
            arg("offset", 5),
            arg("rows", 5),
            arg("cols", 5),
            row_dir,
            col_dir,
            Boolean(arg("big", false)),
        )
    },
}
