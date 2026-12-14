/*
 * Holding keys. A Hold node asks for its keys every tick its child is ticked; after the tick,
 * this module's action presses the keys that are wanted and releases the ones that aren't.
 * A key is sent to the game when it changes, and also when a wanted key isn't really down
 * (KeyBind.getPressedKeys: the game or the player let go of it), and every RESEND_MS anyway.
 *
 *   input.is_down(USE)       whether the use key is really down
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
 * A wanted key that isn't really down (the game or the player let go of it behind our back) is
 * pressed again, at most this often: about once a game tick, as nodes tick much faster.
 */
const REPRESS_MS = 50
/** And every held key is pressed again this often anyway, in case the check below misses it. */
const RESEND_MS = 500
let last_resend = 0
/** When each key was last pressed by us. */
const pressed_at = new Map()

/** The game's key for each keybind ("key.use" → "key.mouse.right"); looked up again now and then (keys can be rebound). */
let bound = null
let bound_at = 0
function key_of(bind) {
    if (!bound || Time.time() - bound_at > 5000) {
        bound = KeyBind.getKeyBindings()
        bound_at = Time.time()
    }
    return bound.get(bind)
}

/** Whether keybind `bind` is really down, as far as jsMacros knows (not what we think we pressed). */
function is_down(bind, down = KeyBind.getPressedKeys()) {
    const key = key_of(bind)
    return key != null && down.contains(key)
}

/** The action: press what's newly wanted or not really down, release what isn't wanted anymore. */
function apply() {
    const now = Time.time()
    const resend = now - last_resend >= RESEND_MS
    if (resend) last_resend = now
    const down = KeyBind.getPressedKeys()

    for (const key of pressed) {
        if (!wanted.has(key)) KeyBind.keyBind(key, false)
    }
    for (const key of wanted) {
        const lost = !is_down(key, down) && now - (pressed_at.get(key) ?? 0) >= REPRESS_MS
        if (resend || lost || !pressed.has(key)) {
            KeyBind.keyBind(key, true)
            pressed_at.set(key, now)
        }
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
    is_down,
}
