/*
 * Holding keys. A Hold node asks for its keys every tick its child is ticked; after the tick,
 * this module's action presses the keys that are wanted and releases the ones that aren't.
 * It remembers what it pressed, so a key is only sent to the game when it changes, and held
 * keys again every RESEND_MS (in case the game let go of one).
 *
 *   new input.Hold(FORWARD, SNEAK, new ActionNode(function* () { ... }))
 *
 * The keys (FORWARD, BACKWARD, ...) are globals.
 */

globalThis.FORWARD = "key.forward"
globalThis.BACKWARD = "key.back"
globalThis.LEFT = "key.left"
globalThis.RIGHT = "key.right"
globalThis.JUMP = "key.jump"
globalThis.SNEAK = "key.sneak"
globalThis.SPRINT = "key.sprint"
globalThis.ATTACK = "key.attack"
globalThis.USE = "key.use"
globalThis.PICK = "key.pickItem"

/** The keys wanted during this tick; emptied by the action. */
let wanted = new Set()
/** The keys currently pressed in the game. */
let pressed = new Set()

/** Hold `keys` after this tick. For nodes that decide their keys themselves (e.g. lib/move.js). */
function want(...keys) {
    for (const key of keys) wanted.add(key)
}

/** Holds `keys` while its child runs: new Hold(KEY, KEY, ..., child). */
class Hold extends DecoratorNode {
    constructor(...keys_and_child) {
        // the child is optional (see NestNode): only a node at the end is one
        const child = keys_and_child[keys_and_child.length - 1] instanceof BaseNode ? keys_and_child.pop() : undefined
        const keys = keys_and_child
        super(() => want(...keys), child)
    }
}

/**
 * How often held keys are pressed again. The game can let go of a key behind our back (a menu,
 * the player clicking and releasing, ...) while we still think it's held; this puts it back.
 */
const RESEND_MS = 500
let last_resend = 0

/** The action: press what's newly wanted, release what isn't wanted anymore. */
function apply() {
    const resend = Time.time() - last_resend >= RESEND_MS
    if (resend) last_resend = Time.time()

    for (const key of pressed) {
        if (!wanted.has(key)) KeyBind.keyBind(key, false)
    }
    for (const key of wanted) {
        if (resend || !pressed.has(key)) KeyBind.keyBind(key, true)
    }
    // ping-pong: the wanted set becomes the pressed one, the old pressed set is reused as wanted
    const old = pressed
    pressed = wanted
    wanted = old
    wanted.clear()
}

runner.actions.push(apply)

module.exports = {
    Hold,
    want,
}
