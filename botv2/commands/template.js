/*
 * A command: copy this file, rename it (the file name is the command name) and add it to
 * COMMANDS in _index.js. See there for the details.
 */
module.exports = {
    help: "What the command does.",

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
