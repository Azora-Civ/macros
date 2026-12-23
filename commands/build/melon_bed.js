/*
 * /bot build melon_bed <long_dir> <short_dir> [length] [seed] [chest]
 */
const args = require("../_args.js")

module.exports = {
    help: "Builds a melon bed: 4 strips, the outer two dirt with stems, the middle two planks. "
        + "Stand on its first block (dirt), a corner. Prints what it needs, shows the outline and pauses first.",
    usage: [["<long_dir> <short_dir> [length=20] [seed=melon_seeds] [chest=true]",
        "the bed runs <length> blocks <long_dir>, its strips follow each other <short_dir>; chest: a supply "
        + "chest one block back from the start, restocked from whenever it passes by"]],
    needs: "dirt (rooted, coarse or grass blocks too, mixed is fine), planks of any wood (or logs to craft them), the seeds and a hoe",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.dir("long_dir"), args.dir("short_dir"), args.int("length", 1),
            args.word("seed", "melon_seeds", "pumpkin_seeds"),
            args.bool("chest"),
        ], 2)
    },

    run(arg) {
        const [long_dir, short_dir] = args.parse_dirs(arg("long_dir"), arg("short_dir"))
        return tasks.build_melon_bed(long_dir, short_dir, {
            length: arg("length", 20),
            seed: String(arg("seed", "melon_seeds")),
            chest: Boolean(arg("chest", true)),
        })
    },
}
