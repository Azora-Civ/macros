const Runner = require("./runner")

globalThis.StepBase = require("./state_base")

/** StateStack keys the bot turns into held keys every loop (~1 ms), e.g. this.state.sneak = true. */
const INPUTS = {
    forward: "key.forward", back: "key.back", left: "key.left", right: "key.right",
    jump: "key.jump", sneak: "key.sneak", sprint: "key.sprint",
    attack: "key.attack", use: "key.use",
}

globalThis.bot = {
    instance: null, // the Runner currently running, if any

    /** Run `step` until it is done. */
    start(step) {
        bot.instance = new Runner(step)
        try {
            while (!bot.instance.done) {
                if (GlobalVars.getBoolean("bot_is_paused") ?? false) {
                    bot.instance.pause()
                    release_inputs()
                } else {
                    bot.instance.resume()
                    bot.instance.tick()
                    apply_inputs(bot.instance.state)
                }
                // todo: do look mode from state
                // todo: draw ui
                Time.sleep(1) // not waitTick: sleeping locks the camera better
            }
        } catch (e) {
            // todo: warn & logout
            Chat.log(`§4[bot] ${e.name ?? "Error"}: ${e.message}`)
        } finally {
            release_inputs()
            bot.instance = null
        }
    },
}

function apply_inputs(state) {
    for (const [name, bind] of Object.entries(INPUTS)) {
        KeyBind.keyBind(bind, state.get(name) === true)
    }
}

function release_inputs() {
    for (const bind of Object.values(INPUTS)) {
        KeyBind.keyBind(bind, false)
    }
}
