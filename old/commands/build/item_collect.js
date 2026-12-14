const args = require("./args.js")

module.exports = {
    help: "Builds an item collector (water stream with ice floor). " +
        "Usage: /bot build item_collect <long_dir> <short_dir> [length=3] [wood=oak]. " +
        "Needs planks/trapdoors/fence gates of the wood type, packed ice, a water bucket, a bucket and an Eff5 diamond axe.",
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
            args.int("length", 3),
            args.word("wood", "oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "mangrove", "cherry"),
        ], 2)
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

        require("../../utils/build_item_collect.js")({
            long_direction,
            short_direction,
            length: arg("length", 3),
            wood: String(arg("wood", "oak")),
        })
    },
}
