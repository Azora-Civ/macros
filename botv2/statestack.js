/*
 * A map with layers. push() starts a new layer; set() and delete() only change the top layer;
 * get() sees the newest value of a key across all layers; pop() throws the top layer away,
 * so its changes are no longer seen.
 *
 *   const s = new StateStack()
 *   s.set("sneak", false)
 *   s.push()
 *   s.set("sneak", true)
 *   s.get("sneak")   // true
 *   s.delete("sneak") // removes this layer's override
 *   s.get("sneak")   // false
 *   s.set("sneak", undefined)
 *   s.get("sneak")   // undefined: a stored undefined overrides like any other value
 *   s.pop()
 *   s.get("sneak")   // false
 *
 * Keys can also be used as properties: s.sneak = true, s["sneak"], delete s.sneak, "sneak" in s,
 * {...s}. Names the stack itself uses (push, pop, pop_to, get, set, delete, has, layers, to_object,
 * and Object built-ins like toString) can't be set this way; use set()/get() for those.
 */

/** The newest layer that holds `key` (even with the value undefined), or null. */
function find(layers, key) {
    for (let i = layers.length - 1; i >= 0; i--) {
        if (layers[i].has(key)) return layers[i]
    }
    return null
}

/** Every visible [key, value], newest layer first, each key once. */
function visible(layers) {
    const seen = new Set()
    const entries = []
    for (let i = layers.length - 1; i >= 0; i--) {
        for (const [key, value] of layers[i]) {
            if (seen.has(key)) continue
            seen.add(key)
            entries.push([key, value])
        }
    }
    return entries
}

/** Routes property access that isn't one of the stack's own members to the layers. */
const access = {
    get(target, key, receiver) {
        if (typeof key === "symbol" || key in target) return Reflect.get(target, key, receiver)
        return target.get(key)
    },
    set(target, key, value) {
        if (typeof key === "symbol" || key in target) {
            throw new Error(`StateStack: '${String(key)}' is reserved; use set("${String(key)}", value)`)
        }
        target.set(key, value)
        return true
    },
    deleteProperty(target, key) {
        target.delete(key)
        return true
    },
    has(target, key) {
        return key in target || target.has(key)
    },
    ownKeys(target) {
        return visible(target.layers).map(([key]) => key)
    },
    getOwnPropertyDescriptor(target, key) {
        const layer = find(target.layers, key)
        if (!layer) return undefined
        return { value: layer.get(key), writable: true, enumerable: true, configurable: true }
    },
}

module.exports = class StateStack {
    constructor() {
        /** @type {Map<any, any>[]} bottom first; the bottom layer is never popped */
        this.layers = [new Map()]
        return new Proxy(this, access)
    }

    /** Start a new layer, optionally with initial values. */
    push(changes = {}) {
        this.layers.push(new Map(Object.entries(changes)))
        return this
    }

    /** Throw the top layer away. */
    pop() {
        if (this.layers.length === 1) {
            throw new Error("StateStack: nothing to pop")
        }
        this.layers.pop()
        return this
    }

    /** Pop layers until `depth` are left (layers.length before a push() gives the depth to return to). */
    pop_to(depth) {
        if (depth < 1 || depth > this.layers.length) {
            throw new Error(`StateStack: can't pop to ${depth}, have ${this.layers.length} layers`)
        }
        this.layers.length = depth
        return this
    }

    set(key, value) {
        this.layers.at(-1).set(key, value)
        return this
    }

    /** Remove the top layer's override of `key`; the value from the layers below shows again. */
    delete(key) {
        this.layers.at(-1).delete(key)
        return this
    }

    /** The newest value of `key`; `fallback` only if no layer holds it (a stored undefined is returned). */
    get(key, fallback = undefined) {
        const layer = find(this.layers, key)
        return layer ? layer.get(key) : fallback
    }

    has(key) {
        return find(this.layers, key) !== null
    }

    /** The merged view: every visible key with its current value. */
    to_object() {
        return Object.fromEntries(visible(this.layers))
    }
}
