/*
 * /bot build melon_bed <long_dir> <short_dir> <length> [seed] [hoe]
 */
const args = require("../_args.js")

module.exports = {
    help: "Builds a 4 wide dirt bed and plants seeds on both sides. Usage: /bot build melon_bed "
        + "<long_dir> <short_dir> <length> [seed=melon_seeds] [hoe=diamond_hoe]. Needs dirt, the seeds and the hoe.",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.dir("long_dir"), args.dir("short_dir"), args.int("length", 1),
            args.word("seed", "melon_seeds", "pumpkin_seeds"),
            args.word("hoe", "diamond_hoe", "netherite_hoe", "iron_hoe", "stone_hoe", "wooden_hoe"),
        ], 3)
    },

    run(arg) {
        const [long_dir, short_dir] = args.parse_dirs(arg("long_dir"), arg("short_dir"))
        return tasks.build_melon_bed(long_dir, short_dir, arg("length"),
            item(String(arg("seed", "melon_seeds"))), item(String(arg("hoe", "diamond_hoe"))))
    },
}
