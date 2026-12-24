/*
 * /bot farm layered <mask>   one letter per elevator stop, from the one you stand on upwards:
 *                       x = run the farm at that stop, o = ride on (y/n too, x3 = xxx).
 *                       A stop without a farm is skipped with a warning. Afterwards it rides
 *                       back down to where you started.
 */
const farms = require("../../farms/_index.js")

/**
 * A mask as x (farm) and o (skip) per stop: case ignored, y is x, n is o, anything else is o,
 * and a number repeats the letter before it that many times in all (x3 is xxx).
 */
function parse_mask(text) {
    let mask = ""
    let last = "o"
    for (const [, letter, count] of text.toLowerCase().matchAll(/(\D)|(\d+)/g)) {
        if (letter !== undefined) {
            last = letter === "x" || letter === "y" ? "x" : "o"
            mask += last
        } else {
            mask = mask.slice(0, -1) + last.repeat(Number(count)) // the letter itself counts
        }
    }
    return mask
}

/** The work of the farm at the player's position, announced; a warning when there's none. */
function farm_here(stop, said) {
    const farm = farms.find(vec.player())
    if (!farm) {
        return new ActionNode(() => logger.info(`§e[bot] No farm at stop ${stop + 1}: skipped`))
    }
    const name = farm.job_name?.() ?? farm.name
    return new SequenceNode(
        new ActionNode(() => logger.announce_once(said, `started: ${name}`)),
        farm.tree(),
        new logger.Announce(`finished: ${name}`),
    )
}

/**
 * Each stop of `mask` in turn, riding the elevator up to it; then back down to the first. A stop
 * that's done is skipped when it runs again (a retry after asking for help), and the one that
 * failed runs its same farm again: the bot may be anywhere in the layer by then, and the farm
 * remembers how far it was.
 */
function stops_work(mask) {
    const done = new Set()
    const said = new Set()
    /** The farm's work at each stop reached so far: looked up once, standing on its lodestone. @type {Map<number, BaseNode>} */
    const works = new Map()
    const work_at = (stop) => {
        if (!works.has(stop)) works.set(stop, farm_here(stop, said))
        return works.get(stop)
    }
    let at = 0 // the stop the player is at, counted from where it started
    const ride_to = (stop) => new SequenceNode(
        new move.Elevator(() => stop - at),
        new ActionNode(() => { at = stop }),
    )
    const steps = [...mask].map((letter, stop) => new SelectorNode(
        new ConditionNode(() => done.has(stop)),
        new SequenceNode(
            new SelectorNode(
                new ConditionNode(() => works.has(stop)), // a retry: already on this layer
                ride_to(stop),
            ),
            ...(letter === "x" ? [new DynamicNode(() => work_at(stop))] : []),
            new ActionNode(() => { done.add(stop) }),
        ),
    ))
    return new ReactiveSequenceNode(
        new progress.Set(() => done.size, mask.length, "Stop"),
        new SequenceNode(...steps, ride_to(0)),
    )
}

module.exports = {
    help: "Runs the farms at elevator stops from here up, then rides back down.",
    usage: [["<mask>", "one letter per stop: x/y runs the farm there, o/n rides on; a number repeats "
        + "the letter before it (xooxx, x2o3x)"]],

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        with_args(b => b.wordArg("mask"))
    },

    run(arg) {
        const mask = parse_mask(String(arg("mask", "")))
        if (mask.length === 0) throw new Error("the mask is x (farm) and o (skip) per stop, e.g. xooxx or x2o3x")
        // the farms are announced one by one, not the whole run
        return tasks.job(`Layered ${mask}`, stops_work(mask), { announce: false })
    },
}
