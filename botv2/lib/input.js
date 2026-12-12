/*
 * Key presses and looking, kept in the bot's state. Each setter writes to the current layer, so
 * whatever a task holds is let go when that task ends. An action applies the state after every step.
 *
 *   input.forward()            hold forward (until this task ends, or input.forward(false))
 *   input.sneak()
 *   input.look(90, 50)         keep looking at yaw 90, pitch 50
 *   input.stop()               let go of the movement keys
 *   yield* input.press("use", 100)   hold a key for 100 ms
 *
 * Only call these while a task is running (inside run(), on_error() or a check).
 */

/** Name -> Minecraft keybind; the keybind is also the key used in the state. */
const KEYS = {
    forward: "key.forward",
    back: "key.back",
    left: "key.left",
    right: "key.right",
    jump: "key.jump",
    sneak: "key.sneak",
    sprint: "key.sprint",
    attack: "key.attack",
    use: "key.use",
}
const MOVEMENT = ["forward", "back", "left", "right"]

const state = () => bot.context.state

const input = {
    /** Hold (or let go of) a key by name, e.g. input.hold("use"). */
    hold(name, on = true) {
        state().set(KEYS[name], on)
    },

    forward(on = true) { input.hold("forward", on) },
    back(on = true) { input.hold("back", on) },
    left(on = true) { input.hold("left", on) },
    right(on = true) { input.hold("right", on) },
    jump(on = true) { input.hold("jump", on) },
    sneak(on = true) { input.hold("sneak", on) },
    sprint(on = true) { input.hold("sprint", on) },
    attack(on = true) { input.hold("attack", on) },
    use(on = true) { input.hold("use", on) },

    /** Let go of the movement keys. */
    stop() {
        for (const name of MOVEMENT) input.hold(name, false)
    },

    /** Keep looking at yaw/pitch; input.look(null) stops controlling the camera. */
    look(yaw, pitch) {
        state().look = yaw === null ? null : { yaw, pitch }
    },

    /** Hold a key for `ms`, then return it to what it was. Use with yield*. */
    *press(name, ms) {
        state().push({ [KEYS[name]]: true })
        yield* Task.wait(ms)
        state().pop()
    },
}

/** The action: make the game match the state. Every key not held in the state is released. */
function apply() {
    const s = bot.context.state
    for (const key of Object.values(KEYS)) KeyBind.keyBind(key, s.get(key) === true)

    const look = s.get("look")
    const player = Player.getPlayer()
    if (look && player) player.lookAt(look.yaw, look.pitch)
}

bot.actions.push(apply)

module.exports = input
