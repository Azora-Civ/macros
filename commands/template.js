/*
 * A command: copy this file into the folder for what it does (jobs, tools, build, ...), rename it,
 * and add it to COMMANDS in _index.js with its name. See there for the details.
 */
module.exports = {
    help: "What the command does. The first sentence is its summary in /bot help.",
    usage: [["", "what /bot template does"], ["<times>", "what giving <times> does"]], // optional
    needs: "what to carry", // optional

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        with_args() // /bot template
        with_args(b => b.intArg("times")) // /bot template <times>
    },

    run(arg) {
        const times = arg("times", 1)
        // done right away: return nothing
        // a job: return a node, e.g.
        return new SequenceNode(
            new ActionNode(() => logger.info(`[bot] template ran with times = ${times}`)),
        )
    },
}
