require("./bot.js")

const runner = require("./botv2/runner")
runner.run(
    new SequenceNode(
        new ActionNode(() => {
            Chat.log("Hello world!")
        }),
        new input.Hold(FORWARD, new wait.Ticks(20)),
        new ActionNode(() => {
            Chat.log("I waited!")
        }),
    )
)