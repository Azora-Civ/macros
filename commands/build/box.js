/*
 * /bot build box <forward> <up> <right> [mode] [relative]
 */
const args = require("../_args.js")

const MODES = ["shell", "solid", "walls", "open"]

module.exports = {
    help: "Builds a box of the block you hold: a floor, wall, bridge, pillar or room. "
        + "Stand on its first block, a corner of its lowest layer. "
        + "Shows what it needs and the outline, and pauses first.",
    usage: [
        ["<forward> <up> <right> [mode=shell]", "sizes in blocks, the one you stand on included, from the way you look; "
            + "negative for backward or left. A floor: 20 1 10, a wall: 20 5 1, a pillar: 1 8 1. "
            + "mode: shell (all sides), solid (filled), walls (no floor or roof) or open (no roof)"],
        ["<x> <up> <z> <mode> false", "the same whichever way you look, to share: x is east (negative: west), z is south (negative: north)"],
    ],
    needs: "the blocks (full ones, held when you start), and stone",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        args.chain(with_args, [
            args.int("forward", -256), args.int("up", 1), args.int("right", -256),
            args.word("mode", ...MODES), args.bool("relative"),
        ], 3)
    },

    run(arg) {
        const player = Player.getPlayer()
        if (!player) throw new Error("join a world first")
        const [forward, up, right] = [arg("forward"), arg("up"), arg("right")]
        if (forward === 0 || right === 0) throw new Error("a size can't be 0: 1 is only the block you stand on")
        const mode = String(arg("mode", "shell"))
        if (!MODES.includes(mode)) throw new Error(`mode must be ${MODES.join(", ")}, not ${mode}`)

        const held = player.getMainHand()
        if (held.isEmpty() || held.getMaxCount() === 1) throw new Error("hold the block to build with")
        const block = item(String(held.getItemId()).replace("minecraft:", "")).exact().plain()
        if (!block.matches(held)) throw new Error("hold a block that isn't compacted or named")

        const relative = Boolean(arg("relative", true))
        const ahead = relative ? direction.of_player() : EAST
        const aside = direction.right(ahead) // of east: south
        return tasks.build_box(forward < 0 ? direction.back(ahead) : ahead, right < 0 ? direction.back(aside) : aside, {
            forward: Math.abs(forward), up, right: Math.abs(right), mode, block,
        })
    },
}
