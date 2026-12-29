/*
 * /bot dig quarry <forward> <right> [bottom] [keep] [full]
 */
const args = require("../_args.js")

const KEEP = ["ores", "all"]
const FULL = ["ask", "chests"]
/** The lowest layer without bedrock. */
const BOTTOM = -59
const NETHER_BOTTOM = 5

/**
 * The quarry that's shown and waits for your OK, or null. Running the command again then changes it: `values` are
 * the arguments it has now, `tree` its task, and `spot` where it starts (see tasks.quarry).
 */
let planned = null

/** The kind of tool to dig with, and the enchantment to prefer, from the one in hand. */
function held_tool(stack) {
    const kind = /_(pickaxe|shovel)$/.exec(String(stack.getItemId()))
    if (!kind) throw new Error("hold a pickaxe or a shovel")
    return { tool: kind[1], enchant: item.by.enchant("fortune")(stack) > 0 ? "fortune" : "silk_touch" }
}

/** Runs a planned quarry: `plan.tree`, or the one it's replaced with while it waits for your OK. */
const run_plan = (plan) => new ActionNode(function* quarry() {
    planned = plan
    try {
        for (;;) {
            const tree = plan.tree
            for (;;) {
                const status = tick_node(tree)
                if (status !== Status.RUNNING) return status
                yield
                if (plan.tree !== tree) break
            }
            tree.halt()
        }
    } finally {
        planned = null
        plan.tree.halt()
    }
})

module.exports = {
    help: "Digs out a rectangle, layer by layer, down to a height. "
        + "Stand in a corner of it, in a hole 2 deep: it starts with the layer you stand in, so you can also go on with "
        + "an old quarry. Hold a pickaxe or a shovel: it uses all of that kind you carry, "
        + "the ones with Fortune first if the one you hold has it, otherwise the ones with Silk Touch. "
        + "Shows the outline and what you carry, and pauses first. Not the right size? Walk around to check, and run it again: "
        + "it keeps the corner and the direction, and whatever you leave out.",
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
        // again, while the last one waits for your OK: only what you give changes
        const plan = planned ?? {
            ...held_tool(player.getMainHand()),
            values: {
                bottom: String(World.getDimension()).includes("nether") ? NETHER_BOTTOM : BOTTOM, keep: "ores", full: "ask",
            },
            spot: { start: vec.player().floor().with({ y: vec.feet_y() }), top: null },
            ahead: direction.of_player(),
            tree: null,
        }
        const forward = arg("forward")
        const right = arg("right")
        const bottom = arg("bottom", plan.values.bottom)
        const keep = String(arg("keep", plan.values.keep))
        const full = String(arg("full", plan.values.full))
        if (forward === 0 || right === 0) throw new Error("a size can't be 0: 1 is only the block you stand on")
        if (Math.abs(forward * right) < 2) throw new Error("it must be at least 2 blocks big")
        if (bottom > plan.spot.start.y) throw new Error(`the corner is below the bottom (y ${bottom}) already`)
        if (!KEEP.includes(keep)) throw new Error(`keep must be ${KEEP.join(" or ")}, not ${keep}`)
        if (!FULL.includes(full)) throw new Error(`full must be ${FULL.join(" or ")}, not ${full}`)

        const { ahead } = plan
        const aside = direction.right(ahead)
        const tree = tasks.quarry(forward < 0 ? direction.back(ahead) : ahead, right < 0 ? direction.back(aside) : aside, {
            forward: Math.abs(forward), right: Math.abs(right), bottom, tool: plan.tool, enchant: plan.enchant,
            drop_junk: keep === "ores",
            chests: full === "chests", spot: plan.spot, on_confirm: () => { planned = null },
        })
        const running = plan === planned
        plan.values = { bottom, keep, full }
        plan.tree = tree
        if (!running) return run_plan(plan)
        runner.pause(false) // it shows the new one, and pauses again
    },
}
