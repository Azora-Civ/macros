const args = require("./args.js")

module.exports = {
    help: "Builds a 4 wide dirt bed and plants seeds on both sides. " +
        "Usage: /bot build melon_bed <long_dir> <short_dir> <length> [seed=melon_seeds] [hoe=diamond_hoe]. " +
        "Needs dirt, the seeds and the hoe.",
    name: __filename
        .replace(/^.*[\\/]commands[\\/]/, "")
        .replace(/\.[^.]+$/, "")
        .replace(/[\\/]/g, " "), // defaults to filename w/o extension

    /**
     * @param {(callback: (builder: CommandBuilder) => CommandBuilder) => any} with_args
     */
    register(with_args) {
        args.chain(with_args, [
            args.dir("long_dir"),
            args.dir("short_dir"),
            args.int("length", 1),
            args.word("seed", "melon_seeds", "pumpkin_seeds"),
            args.word("hoe", "diamond_hoe", "netherite_hoe", "iron_hoe", "stone_hoe", "wooden_hoe"),
        ], 3)
    },

    run(arg) {
        let long_direction, short_direction
        try {
            long_direction = args.parse_dir(arg("long_dir"))
            short_direction = args.parse_dir(arg("short_dir"))
            args.assert_perpendicular(long_direction, short_direction)
        } catch (e) {
            bot.logger.info(e.message)
            return
        }

        const seed = bot.item.of(String(arg("seed", "melon_seeds")))
        const hoe = bot.item.of(String(arg("hoe", "diamond_hoe")))

        require("../../utils/build_melon_bed.js")(long_direction, short_direction, arg("length"), seed, hoe)
    },
}
