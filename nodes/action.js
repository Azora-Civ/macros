/*
 * Leaves: ActionNode (a generator, one tick per yield), run_node, ConditionNode and DebugNode.
 */

/**
 * Runs a generator function: each yield is RUNNING for one tick.
 * Returning nothing counts as SUCCESS; return a Status to choose. A throw counts as FAILURE.
 * A plain (non-generator) function works too: it runs once and finishes in the same tick.
 *
 *   new ActionNode(function* () { while (!done()) yield })
 *   new ActionNode(() => move.here())
 *
 * Inside the function, `this` is the node. Subclasses can override *run() instead.
 */
class ActionNode extends BaseNode {
    error = null

    constructor(run = null) {
        super()
        if (run) this.run = run
    }

    *run() {
        throw new Error("Not implemented")
    }

    /** For messages: the function's name when one was passed in, otherwise the class (MoveTo, ...). */
    get name() {
        const passed = Object.prototype.hasOwnProperty.call(this, "run")
        return (passed && this.run.name) || this.constructor.name
    }

    tick() {
        let result
        try {
            if (!this.generator) {
                const started = this.run()

                // a plain function: finished in this tick
                if (typeof started?.next !== "function")
                    return started ?? Status.SUCCESS

                this.generator = started
            }

            result = this.generator.next()
        } catch (e) {
            this.generator = null
            this.error = e
            log_failure(this.name, e)
            return Status.FAILURE
        }

        if (!result.done)
            return Status.RUNNING

        this.generator = null
        return result.value ?? Status.SUCCESS
    }

    halt() {
        this.generator?.return()
        this.generator = null
    }
}

/**
 * Runs `node` to the end from inside an ActionNode's generator, one tick per yield, and gives
 * its status. For steps whose order is decided while running (loops, retries). When the
 * generator is stopped early (halted), the node is halted too.
 *
 *   const status = yield* run_node(new wait.Millis(500))
 */
function* run_node(node) {
    let status = Status.RUNNING
    try {
        while ((status = tick_node(node)) === Status.RUNNING) yield
        return status
    } finally {
        if (status === Status.RUNNING) node.halt()
    }
}

class ConditionNode extends BaseNode {
    constructor(predicate) {
        super()
        this.predicate = predicate
    }

    tick() {
        return this.predicate()
            ? Status.SUCCESS
            : Status.FAILURE
    }
}

/**
 * Shows `arg` (resolved each tick) while the debug setting is on: a vector as a small box at that
 * spot, a vec.box as that box, anything else in chat. Returns `return_value` (also resolved)
 * whether debug is on or not, so it can stay in the tree.
 *
 *   new DebugNode(() => tree_vec2_to_pos(next))       mark a position
 *   new DebugNode(full_bounds, Status.RUNNING)        keep showing a box
 */
class DebugNode extends ActionNode {
    constructor(arg, return_value = Status.SUCCESS) {
        super();
        this.arg = arg
        this.return_value = return_value
    }

    run() {
        if (config.get("debug")) {
            const resolved = resolve(this.arg)
            if (resolved instanceof vec.Vec) ui.mark_pos(resolved)
            else if (resolved instanceof vec.Box) ui.mark_area(resolved)
            else if (resolved !== null) logger.info(resolved)
        }
        return resolve(this.return_value)
    }
}
