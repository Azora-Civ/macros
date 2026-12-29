/*
 * Keys. A node asks each tick how each key should act; after the tick, this module's action works
 * out what that means for the next tick, and its fast action (every 1-2 ms) presses and releases.
 * A key no node asks for is released.
 *
 *   new input.Keys({ [FORWARD]: input.HOLD, [ATTACK]: input.ALTERNATE }, child)
 *   new input.Hold(FORWARD, SNEAK, child)     the same as Keys with every key on HOLD
 *   input.want(USE)                           for nodes deciding themselves: HOLD, this tick
 *   input.want_state(USE, input.ONCE)
 *   input.is_down(USE)                        whether the use key is really down
 *
 * The states:
 *   NONE       kept released; the release is sent every tick, to be sure
 *   ONCE       pressed and released (a click); only when the key wasn't on ONCE the tick before
 *   HOLD       pressed once and held while asked for (pressed again if the game lets go)
 *   TICK       pressed again every tick (a click each tick), held in between
 *   ALTERNATE  pressed for a tick, released for a tick, and so on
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

const NONE = "none"
const ONCE = "once"
const HOLD = "hold"
const TICK = "tick"
const ALTERNATE = "alternate"
/** Which state wins when two nodes ask for one key in a tick. */
const RANK = { [NONE]: 0, [ONCE]: 1, [ALTERNATE]: 2, [TICK]: 3, [HOLD]: 4 }

/** key -> state, asked for during this tick; emptied by the action. */
let wanted = new Map()
/** key -> state, of the tick before. */
let previous = new Map()
/** Keys on ALTERNATE that were down last tick. */
const alternate_down = new Set()
/** The keys to hold until the next tick. */
const held = new Set()
/** The keys currently pressed in the game (by us). */
const pressed = new Set()

/** Have `key` act as `state` after this tick. */
function want_state(key, state) {
    const now = wanted.get(key)
    if (now === undefined || RANK[state] > RANK[now]) wanted.set(key, state)
}

/** Hold `keys` after this tick. For nodes that decide their keys themselves (e.g. lib/move.js). */
function want(...keys) {
    for (const key of keys) want_state(key, HOLD)
}

/** Its keys act as their states while its child runs: new Keys({ [KEY]: input.HOLD, ... }, child). */
class Keys extends DecoratorNode {
    constructor(states, child) {
        const entries = Object.entries(states)
        super(() => {
            for (const [key, state] of entries) want_state(key, resolve(state))
        }, child)
    }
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
 * pressed again, at most this often: about once a game tick, as the fast action runs much faster.
 */
const REPRESS_MS = 50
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

/** A press shorter than this isn't released yet, so a click is down for at least one fast pass. */
const MIN_PRESS_MS = 5

function press(key, now) {
    KeyBind.keyBind(key, true)
    pressed_at.set(key, now)
    pressed.add(key)
}

function release(key) {
    KeyBind.keyBind(key, false)
    pressed.delete(key)
}

/** Whether we told the game it has the mouse (see keep_attacking). */
let mouse_kept = false
let mouse_warned = false

/**
 * The game only goes on with a held attack while it has the mouse. It gives that up when a menu opens, and with the
 * window in the background it doesn't take it back when the menu closes: only blocks that break at once would still
 * break. So while attack is held we tell it that it has the mouse, just as it thinks in the background before a menu
 * opened, and take that back after. The names are the game's intermediary ones; logs once when they don't exist.
 */
function keep_attacking(attacking) {
    if (!attacking && !mouse_kept) return
    try {
        const game = Client.getMinecraft()
        const mouse = game.field_1729
        const keep = attacking && game.field_1755 === null // no menu open
        if (keep ? mouse.method_1613() : !mouse_kept) return
        const has_mouse = mouse.getClass().getDeclaredField("field_1783")
        has_mouse.setAccessible(true)
        has_mouse.setBoolean(mouse, keep)
        mouse_kept = keep
    } catch (e) {
        if (!mouse_warned) logger.info(`Can't keep attacking in the background: ${e}`)
        mouse_warned = true
    }
}

/** The action, after each tick: what the tick asked for becomes what happens until the next one. */
function commit() {
    const now = Time.time()
    held.clear()
    for (const [key, state] of wanted) {
        const before = previous.get(key)
        if (state !== ALTERNATE) alternate_down.delete(key)
        switch (state) {
            case NONE:
                release(key)
                break
            case ONCE:
                if (before !== ONCE) press(key, now) // released by the fast action, as it isn't held
                break
            case HOLD:
                held.add(key)
                break
            case TICK:
                press(key, now)
                held.add(key)
                break
            case ALTERNATE:
                if (before === ALTERNATE && alternate_down.has(key)) {
                    alternate_down.delete(key)
                } else {
                    alternate_down.add(key)
                    held.add(key)
                }
                break
        }
    }
    for (const key of previous.keys()) {
        if (!wanted.has(key)) alternate_down.delete(key)
    }
    keep_attacking(held.has(ATTACK))
    const old = previous
    previous = wanted
    wanted = old
    wanted.clear()
}

/** The fast action: press what's held but not down, release what's down but not held. */
function apply() {
    const now = Time.time()
    const down = KeyBind.getPressedKeys()

    for (const key of [...pressed]) {
        if (!held.has(key) && now - (pressed_at.get(key) ?? 0) >= MIN_PRESS_MS) release(key)
    }
    for (const key of held) {
        const lost = !is_down(key, down) && now - (pressed_at.get(key) ?? 0) >= REPRESS_MS
        if (lost || !pressed.has(key)) press(key, now)
    }
}

runner.fast_actions.push(apply)
runner.cleanups.push(() => {
    for (const key of [...pressed]) release(key)
    previous.clear()
    alternate_down.clear()
})

module.exports = {
    NONE, ONCE, HOLD, TICK, ALTERNATE,
    Keys,
    Hold,
    want,
    want_state,
    commit,
    is_down,
}
