/*
 * /bot build crop_layer <row_dir> <col_dir> <rows> <depth> <seed> [chest]
 */
const args = require("../_args.js")

module.exports = {
    help: "Builds one layer of a crop farm: a plank walkway with strips of farmland two wide, walls around "
        + "each, tilled and planted, and a raised row of walls behind the walkway. Stand on the layer's start (its lodestone). "
        + "Prints what it needs, shows the outline and pauses first.",
    usage: [["<row_dir> <col_dir> <rows> <depth> <seed> [chest=true]",
        "the walkway runs <row_dir>, 3 blocks for each of <rows> strips, which run <depth> blocks <col_dir>; "
        + "chest: a supply chest one block back from the start (against <row_dir>), restocked from between steps"]],
    needs: "planks, dirt and wall blocks (any kind), the seeds and a hoe",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.dir("row_dir"), args.dir("col_dir"),
            args.int("rows", 1), args.int("depth", 1),
            args.word("seed", "wheat_seeds", "beetroot_seeds", "carrot", "potato"),
            args.bool("chest"),
        ], 5)
    },

    run(arg) {
        const [row_dir, col_dir] = args.parse_dirs(arg("row_dir"), arg("col_dir"))
        return tasks.build_crop_layer(row_dir, col_dir, {
            rows: arg("rows"),
            depth: arg("depth"),
            seed: String(arg("seed")),
            chest: Boolean(arg("chest", true)),
        })
    },
}
