/*
 * Decorators: nodes with one child (optional when built, see NestNode). DecoratorNode, NestNode,
 * FreshAfterPauseNode, InvertNode, DynamicNode, RepeatNode.
 */

/**
 * Calls `fn` every tick, then ticks its child and returns the child's status.
 *
 *   new DecoratorNode(() => input.sneak(), new ActionNode(...))
 */
class DecoratorNode extends BaseNode {
    constructor(fn, child) {
        super()
        this.fn = fn
        this.child = child
    }

    tick() {
        this.fn()
        return tick_child(this)
    }

    halt() {
        this.child?.halt()
    }
}

/**
 * Sugar for nesting decorators: each node becomes the child of the one before it, and the last
 * is the innermost child. Leave the child out of the decorators.
 *
 *   new NestNode(
 *       new inventory.Holding(axe, 0),
 *       new look.At(tree_base),
 *       new input.Hold(ATTACK),
 *       new move.To(tree_base),
 *   )
 *
 * is the same as
 *
 *   new inventory.Holding(axe, 0, new look.At(tree_base, new input.Hold(ATTACK, new move.To(tree_base))))
 *
 * A decorator with options after its child takes null there: new menu.Using(types, null, { ... }).
 *
 * Because decorators can be built without a child, a task can take them as parameters and
 * nest them itself: how to look, how to move, and a leaf that says when it's done.
 *
 *   function use_tool({ tool, key = ATTACK, look = null, move = null, until }) {
 *       return new NestNode(new inventory.Holding(tool, 0), look, new input.Hold(key), move, until)
 *   }
 *
 * null elements are skipped, so optional ones can be left out like that.
 */
class NestNode extends BaseNode {
    constructor(...nodes) {
        super()
        nodes = nodes.filter(node => node != null) // optional ones left out
        if (nodes.length === 0) throw new Error("NestNode: no nodes")

        for (let i = 0; i < nodes.length - 1; i++) {
            const node = nodes[i]
            const what = `NestNode: ${node.constructor.name} (element ${i})`
            if (!("child" in node)) throw new Error(`${what} takes no child`)
            if (node.child) throw new Error(`${what} already has a child`)
            node.child = nodes[i + 1]
        }

        this.root = nodes[0]
    }

    tick() {
        return tick_node(this.root)
    }

    halt() {
        this.root.halt()
    }
}

/**
 * Starts its child afresh after every pause: halts it, so this tick starts it again. For work
 * that plans from where the player is (like tasks.tree_farm): you can move the player while
 * paused, and it carries on from there instead of from where it was going.
 */
class FreshAfterPauseNode extends BaseNode {
    /** runner.pauses when last ticked; null before the first tick. */
    seen = null

    constructor(child) {
        super()
        this.child = child
    }

    tick() {
        if (this.seen !== null && this.seen !== runner.pauses) this.child?.halt()
        this.seen = runner.pauses
        return tick_child(this)
    }

    halt() {
        this.seen = null
        this.child?.halt()
    }
}

/** Swaps its child's SUCCESS and FAILURE; RUNNING stays RUNNING. */
class InvertNode extends BaseNode {
    constructor(child) {
        super()
        this.child = child
    }

    tick() {
        const status = tick_child(this)
        if (status === Status.SUCCESS) return Status.FAILURE
        if (status === Status.FAILURE) return Status.SUCCESS
        return status
    }

    halt() {
        this.child?.halt()
    }
}

/**
 * Builds its child when it starts, rather than when the tree is built, and runs it.
 * For things only known at that moment: which farm the bot stands in, which one to do next.
 * Each start builds a new child. Returning null (or throwing) from `make` counts as FAILURE.
 *
 *   new DynamicNode(() => farms.find(vec.player())?.tree())
 */
class DynamicNode extends BaseNode {
    child = null

    constructor(make) {
        super()
        this.make = make
    }

    tick() {
        if (!this.child) {
            try {
                this.child = this.make() ?? null
            } catch (e) {
                log_failure(this.make.name || "DynamicNode", e)
            }
            if (!this.child) return Status.FAILURE
        }

        const status = tick_node(this.child)
        if (status !== Status.RUNNING) this.child = null
        return status
    }

    halt() {
        this.child?.halt()
        this.child = null
    }
}

/**
 * Runs its child again each time it succeeds, `times` times in all (default: forever).
 * Fails as soon as the child fails. Each repeat starts on the next tick, so a child that
 * finishes at once can't hang the bot.
 *
 *   new RepeatNode(new DynamicNode(() => decider.next()))   // forever
 *   new RepeatNode(layer, 3)
 */
class RepeatNode extends BaseNode {
    count = 0

    constructor(child, times = Infinity) {
        super()
        this.child = child
        this.times = times
    }

    tick() {
        const status = tick_child(this)
        if (status === Status.RUNNING) return status

        if (status === Status.FAILURE) {
            this.count = 0
            return status
        }

        this.count++
        if (this.count < this.times) return Status.RUNNING

        this.count = 0
        return Status.SUCCESS
    }

    halt() {
        this.child?.halt()
        this.count = 0
    }
}
