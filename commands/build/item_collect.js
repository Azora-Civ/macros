/*
 * /bot build item_collect <long_dir> <short_dir> [length] [wood]
 */
const args = require("../_args.js")

module.exports = {
    help: "Builds an item collector (water stream on an ice floor). Usage: /bot build item_collect "
        + "<long_dir> <short_dir> [length=3] [wood=oak]. Needs planks, trapdoors and fence gates of the "
        + "wood, packed ice, a water bucket, a bucket and an axe.",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.dir("long_dir"), args.dir("short_dir"), args.int("length", 3),
            args.word("wood", "oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "mangrove", "cherry"),
        ], 2)
    },

    run(arg) {
        const [long_dir, short_dir] = args.parse_dirs(arg("long_dir"), arg("short_dir"))
        return tasks.build_item_collect(long_dir, short_dir, {
            length: arg("length", 3),
            wood: String(arg("wood", "oak")),
        })
    },
}
