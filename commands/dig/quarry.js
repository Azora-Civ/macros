/*
 * /bot dig quarry <forward> <right> [bottom] [keep] [full]
 */
const args = require("../_args.js")

const KEEP = ["ores", "all"]
const FULL = ["ask", "chests"]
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
        ["<forward> <right> [bottom=-59] [keep=ores] [full=ask]", "sizes in blocks, the one you stand on included, from the way you look; "
            + "negative for backward or left. bottom: the y of the lowest blocks to dig (in the nether 5 by default). "
            + "keep: ores throws stone, dirt, gravel and such away, all throws nothing away. "
            + "full: what it does when the inventory is full of what it keeps. ask asks for help, chests takes it up to "
            + "a wall of chests with a lodestone elevator"],
        ["chests", "put a lodestone straight above the corner you start in, with 3 or more free blocks between it and the "
            + "floor of the hole, and carry another one. Behind the quarry, level with that lodestone: a floor 1 wide, as "
            + "long as the quarry, and behind that the chests or barrels, on the same level. They start behind the "
            + "lodestone, 3 high, without gaps"],
    ],
    needs: "pickaxes or shovels, food, some gravel or sand (to go down safely), some calcite, stone or cobblestone (to fill holes), and torches if you want light",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.int("forward", -256), args.int("right", -256), args.int("bottom", -64, 320), args.word("keep", ...KEEP),
            args.word("full", ...FULL),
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
        const keep = String(arg("keep", "ores"))
        if (!KEEP.includes(keep)) throw new Error(`keep must be ${KEEP.join(" or ")}, not ${keep}`)
        const full = String(arg("full", "ask"))
        if (!FULL.includes(full)) throw new Error(`full must be ${FULL.join(" or ")}, not ${full}`)

        const held = player.getMainHand()
        const kind = /_(pickaxe|shovel)$/.exec(String(held.getItemId()))
        if (!kind) throw new Error("hold a pickaxe or a shovel")

        const ahead = direction.of_player()
        const aside = direction.right(ahead)
        return tasks.quarry(forward < 0 ? direction.back(ahead) : ahead, right < 0 ? direction.back(aside) : aside, {
            forward: Math.abs(forward), right: Math.abs(right), bottom, tool: kind[1],
            enchant: item.by.enchant("fortune")(held) > 0 ? "fortune" : "silk_touch", drop_junk: keep === "ores",
            chests: full === "chests",
        })
    },
}
