const runner = require("./botv2/runner")

// check global
if (runner. .is_paused()) {

}
const tree = new ReactiveSequenceNode(
    // checked every tick: stop everything when not in a world
    new world.StayJoined(world.current_world()),

    new SequenceNode(
        // start from the block we stand on
        new move.Here(),

        // walk a square, looking where we walk
        new look.Towards( direction.SOUTH, 90,
            new SequenceNode(
                new move.Dir(direction.NORTH, 3),
                new move.Dir(direction.EAST, 3),
                new move.Dir(direction.SOUTH, 3),
                new move.Dir(direction.WEST, 3),
            ),
        ),
    ),
)


const status = runner.run(tree)
Time.sleep(10000)
Chat.log(status === Status.SUCCESS ? "§a[demo] done" : "§c[demo] stopped or failed")