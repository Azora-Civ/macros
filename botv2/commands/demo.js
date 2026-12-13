/*
 * /bot demo [size]: walks a square from where you stand, looking south and down.
 * A small example of a command that starts a job.
 */
module.exports = {
    help: "Walks a square (default 3 blocks) from where you stand. A demo of move and look.",

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        with_args()
        with_args(b => b.intArg("size", 1, 32))
    },

    run(arg) {
        const size = arg("size", 3)
        return new ReactiveSequenceNode(
            new world.StayJoined(world.current_world()), // rejoin this server when kicked
            new SequenceNode(
                new move.Here(),
                new look.Towards(direction.SOUTH, 90,
                    new SequenceNode(
                        new move.Dir(direction.NORTH, size),
                        new move.Dir(direction.EAST, size),
                        new move.Dir(direction.SOUTH, size),
                        new move.Dir(direction.WEST, size),
                    ),
                ),
            ),
        )
    },
}
