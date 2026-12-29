/*
 * /bot build berry_layer <row_dir> <col_dir> <lanes> <depth> [chest]
 */
const args = require("../_args.js")

module.exports = {
    help: "Builds one layer of a sweet berry farm: two floors of moss with berry bushes, and fences between them to walk on "
        + "and pick both. Stand on the layer's start (its lodestone). "
        + "Shows what it needs and the outline, and pauses first.",
    usage: [["<row_dir> <col_dir> <lanes> <depth> [chest=true]",
        "the lanes (moss, fence, moss: 3 wide) follow each other <row_dir> from the start, and run <depth> blocks <col_dir>; "
        + "chest: a supply chest one block back from the start (against <row_dir>), restocked from between steps"]],
    needs: "moss (or dirt, rooted or coarse dirt, podzol or grass blocks, mixed is fine), fences, planks and sweet berries",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.dir("row_dir"), args.dir("col_dir"),
            args.int("lanes", 1), args.int("depth", 1),
            args.bool("chest"),
        ], 4)
    },

    run(arg) {
        const [row_dir, col_dir] = args.parse_dirs(arg("row_dir"), arg("col_dir"))
        return tasks.build_berry_layer(row_dir, col_dir, {
            lanes: arg("lanes"),
            depth: arg("depth"),
            chest: Boolean(arg("chest", true)),
        })
    },
}
