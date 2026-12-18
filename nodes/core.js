/*
 * The base of the behaviour tree: Status, BaseNode, ticking a node (with its depth), and helpers
 * every node uses (resolve, ref, reporting a failure). The nodes are in the other files of this
 * folder; core/runner.js load()s them all, in order, so everything here is a global.
 */

const Status = Object.freeze({
    SUCCESS: 0,
    FAILURE: 1,
    RUNNING: 2
})

class BaseNode {
    /** How deep in the tree this node was last ticked: 0 for the root, 1 for its children, ...; -1: never ticked. */
    depth = -1

    tick() {
        throw new Error("Not implemented")
    }

    halt() {}
}

/** The depth of the node being ticked right now (-1 between ticks). See node_depth(). */
let current_depth = -1

/**
 * Ticks `node` one level deeper than the node ticking it. Every node that ticks another
 * (composites, decorators, the runner for the root) goes through here, so each node knows its
 * depth (node.depth) and code running inside a tick can ask node_depth().
 */
function tick_node(node) {
    current_depth++
    node.depth = current_depth
    try {
        return node.tick()
    } finally {
        current_depth--
    }
}

/** The depth of the node being ticked: 0 inside the root's tick, 1 in its children's, ... */
function node_depth() {
    return current_depth
}

/**
 * Ticks a decorator's child. Every decorator's child is optional when it's built (so it can be
 * passed around and nested later, see NestNode), but it must have one by the time it runs.
 */
function tick_child(node) {
    if (!node.child) throw new Error(`${node.constructor.name} has no child (give it one, or use it in a NestNode)`)
    return tick_node(node.child)
}

/**
 * `value`, or what it returns if it's a function. Lets a node take a fixed value or one that's
 * worked out when it runs: `new wait.Millis(() => mine_time)`.
 */
function resolve(value) {
    return typeof value === "function" ? value() : value
}

/** The stack trace of `e`, or null: a JS error has .stack, a Java exception getStackTrace(). */
function stack_of(e) {
    return e?.stack
        ?? (typeof e?.getStackTrace === "function" ? Array.from(e.getStackTrace()).map(String).join("\n") : null)
}

/**
 * With the debug setting on: shows the stack trace of error `e` (in `name`) in chat, and copies
 * the message and the stack trace to the clipboard, ready to paste.
 */
function report_error(name, e) {
    if (!globalThis.config?.get("debug")) return
    const message = `${name} failed: ${e?.message ?? e}`
    const stack = stack_of(e)
    if (stack) Chat.log(`§7${stack}`)
    try {
        Client.setClipboard(stack ? `${message}\n${stack}` : message)
        Chat.log("§7[bot] (copied to the clipboard)")
    } catch (copy_error) {
        // no clipboard (e.g. headless): the chat has it
    }
}

/** Tell the player `name` (the run, a job) crashed with error `e`, not a node failing; see report_error. */
function log_crash(name, e) {
    Chat.log(`§4[bot] ${e?.name ?? "Error"}: ${e?.message ?? e}`)
    report_error(name, e)
}

/** Tell the player node `name` failed with error `e`; with the debug setting on, see report_error. */
function log_failure(name, e) {
    Chat.log(`§c[bot] ${name} failed: ${e?.message ?? e}`)
    globalThis.help?.failed(name, e) // remembered, to say what went wrong when asking for help
    report_error(name, e)
}

/**
 * Live references to the fields of `obj`: ref(obj).name is () => obj.name, read when it's
 * called. Anything that takes a function (whatever goes through resolve) then sees the current
 * value instead of the one at build time.
 *
 *   const local_state = {}
 *   const $ = ref(local_state)
 *   test_tree($.skip_id)                // the same as test_tree(() => local_state.skip_id)
 *
 * @template T
 * @param {T} obj
 * @returns {{ [K in keyof T]: () => T[K] }}
 */
function ref(obj) {
    return new Proxy({}, { get: (_, name) => () => obj[name] })
}
