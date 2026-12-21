/*
 * /bot build item_catcher <along> <push> [length] [wood]
 */
const args = require("../_args.js")

module.exports = {
    help: "Builds an item catcher: a 9 wide floor that catches falling items, with water pushing them "
        + "over one edge. Stand on its first block, the corner on the edge items leave from. Usage: "
        + "/bot build item_catcher <along> <push> [length=3] [wood=oak]: the floor runs <length> blocks "
        + "<along>, the water pushes items <push>. Shows the outline and pauses first. Needs planks, "
        + "trapdoors and fence gates of the wood, packed ice, a water bucket, a bucket and an axe.",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.dir("along"), args.dir("push"), args.int("length", 3),
            args.word("wood", "oak", "spruce", "birch", "jungle", "acacia", "dark_oak", "mangrove", "cherry"),
        ], 2)
    },

    run(arg) {
        const [along, push] = args.parse_dirs(arg("along"), arg("push"))
        return tasks.build_item_catcher(along, push, {
            length: arg("length", 3),
            wood: String(arg("wood", "oak")),
        })
    },
}
