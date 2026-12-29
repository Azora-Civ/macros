/*
 * /bot dig quarry <forward> <right> [bottom] [junk]
 */
const args = require("../_args.js")

const JUNK = ["drop", "keep"]
/** The lowest layer without bedrock. */
const BOTTOM = -59
const NETHER_BOTTOM = 5

module.exports = {
    help: "Digs out a rectangle, layer by layer, down to a height. "
        + "Stand in a corner of it, in a hole 2 deep: it starts with the layer you stand in, so you can also go on with "
        + "an old quarry. Hold a pickaxe or a shovel: it uses all of that kind you carry, "
        + "the ones with Fortune first if the one you hold has it, otherwise the ones with Silk Touch. "
        + "Shows the outline and what you carry, and pauses first.",
    usage: [
        ["<forward> <right> [bottom=-59] [junk=drop]", "sizes in blocks, the one you stand on included, from the way you look; "
            + "negative for backward or left. bottom: the y of the lowest blocks to dig (in the nether 5 by default). "
            + "junk: drop throws stone, dirt, gravel and such away, keep asks for help when the inventory is full"],
    ],
    needs: "pickaxes or shovels, food, some gravel or sand (to go down safely), some calcite, stone or cobblestone (to fill holes), and torches if you want light",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.int("forward", -256), args.int("right", -256), args.int("bottom", -64, 320), args.word("junk", ...JUNK),
        ], 2)
    },

    run(arg) {
        const player = Player.getPlayer()
        if (!player) throw new Error("join a world first")
        const [forward, right] = [arg("forward"), arg("right")]
        if (forward === 0 || right === 0) throw new Error("a size can't be 0: 1 is only the block you stand on")
        if (Math.abs(forward * right) < 2) throw new Error("it must be at least 2 blocks big")
        const bottom = arg("bottom", String(World.getDimension()).includes("nether") ? NETHER_BOTTOM : BOTTOM)
        if (bottom > vec.feet_y()) throw new Error(`you're below the bottom (y ${bottom}) already`)
        const junk = String(arg("junk", "drop"))
        if (!JUNK.includes(junk)) throw new Error(`junk must be ${JUNK.join(" or ")}, not ${junk}`)

        const held = player.getMainHand()
        const kind = /_(pickaxe|shovel)$/.exec(String(held.getItemId()))
        if (!kind) throw new Error("hold a pickaxe or a shovel")

        const ahead = direction.of_player()
        const aside = direction.right(ahead)
        return tasks.quarry(forward < 0 ? direction.back(ahead) : ahead, right < 0 ? direction.back(aside) : aside, {
            forward: Math.abs(forward), right: Math.abs(right), bottom, tool: kind[1],
            enchant: item.by.enchant("fortune")(held) > 0 ? "fortune" : "silk_touch", drop_junk: junk === "drop",
        })
    },
}
