/*
 * /bot build crop_layer <row_dir> <col_dir> <width> <depth> <seed> [wall_kind] [chest]
 */
const args = require("../_args.js")

module.exports = {
    help: "Builds one layer of a crop farm: a full floor of farmland, tilled and planted, with skylights (a trapdoor with a "
        + "carpet on it) spread through it, a raised back wall, and a planks border on the other sides. Stand on the layer's start (its lodestone). "
        + "Shows what it needs and the outline, and pauses first.",
    usage: [["<row_dir> <col_dir> <width> <depth> <seed> [wall_kind=wall] [chest=true]",
        "the floor runs <width> blocks <row_dir> from the start and <depth> blocks <col_dir>, the start's row included; "
        + "wall_kind: wall or fence, for the back wall; "
        + "chest: a supply chest one block back from the start (against <row_dir>), restocked from between steps"]],
    needs: "dirt (rooted, coarse or grass blocks too, mixed is fine), trapdoors, carpets, planks and walls or fences (any kind), the seeds and a hoe",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.dir("row_dir"), args.dir("col_dir"),
            args.int("width", 1), args.int("depth", 2),
            args.word("seed", "wheat_seeds", "beetroot_seeds", "carrot", "potato"),
            args.word("wall_kind", "wall", "fence"),
            args.bool("chest"),
        ], 5)
    },

    run(arg) {
        const [row_dir, col_dir] = args.parse_dirs(arg("row_dir"), arg("col_dir"))
        const wall_kind = String(arg("wall_kind", "wall"))
        if (wall_kind !== "wall" && wall_kind !== "fence") throw new Error(`wall_kind must be wall or fence, not ${wall_kind}`)
        return tasks.build_crop_layer(row_dir, col_dir, {
            width: arg("width"),
            depth: arg("depth"),
            seed: String(arg("seed")),
            wall_kind,
            chest: Boolean(arg("chest", true)),
        })
    },
}
