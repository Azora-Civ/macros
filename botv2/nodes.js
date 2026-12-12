const Status = Object.freeze({
    SUCCESS: 0,
    FAILURE: 1,
    RUNNING: 2
})

class BaseNode {
    tick() {
        throw new Error("Not implemented")
    }

    halt() {}
}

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

    get name() {
        return this.run.name || this.constructor.name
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
            Chat.log(`§c[bot] ${this.name} failed: ${e.message}`)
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
        return this.child.tick()
    }

    halt() {
        this.child.halt()
    }
}

/** Swaps its child's SUCCESS and FAILURE; RUNNING stays RUNNING. */
class InvertNode extends BaseNode {
    constructor(child) {
        super()
        this.child = child
    }

    tick() {
        const status = this.child.tick()
        if (status === Status.SUCCESS) return Status.FAILURE
        if (status === Status.FAILURE) return Status.SUCCESS
        return status
    }

    halt() {
        this.child.halt()
    }
}

/**
 * Re-ticks its children from the first one every tick. When an earlier child stops
 * continuing, the child that was running is halted. Use it to keep checking conditions.
 */
class ReactiveCompositeNode extends BaseNode {
    activeChild = null

    constructor(children, continueOn) {
        super()
        this.children = children
        this.continueOn = continueOn
    }

    tick() {
        for (const child of this.children) {
            const status = child.tick()

            if (status === this.continueOn)
                continue

            if (this.activeChild !== child)
                this.activeChild?.halt()

            this.activeChild = status === Status.RUNNING
                ? child : null

            return status
        }

        this.halt()
        return this.continueOn
    }

    halt() {
        this.activeChild?.halt()
        this.activeChild = null
    }
}

/**
 * Remembers which child it is on: children that finished aren't ticked again until this
 * node starts over. Use it for steps that follow each other.
 */
class CompositeNode extends BaseNode {
    index = 0

    constructor(children, continueOn) {
        super()
        this.children = children
        this.continueOn = continueOn
    }

    tick() {
        while (this.index < this.children.length) {
            const status = this.children[this.index].tick()

            if (status === Status.RUNNING)
                return status

            if (status !== this.continueOn) {
                this.index = 0
                return status
            }

            this.index++
        }

        this.index = 0
        return this.continueOn
    }

    halt() {
        this.children[this.index]?.halt()
        this.index = 0
    }
}

/** Runs children in order until one fails. */
class SequenceNode extends CompositeNode {
    constructor(...children) {
        super(children, Status.SUCCESS)
    }
}

/** Tries children in order until one succeeds. */
class SelectorNode extends CompositeNode {
    constructor(...children) {
        super(children, Status.FAILURE)
    }
}

/** Every tick: all children must succeed, from the first; a failing earlier one halts the running one. */
class ReactiveSequenceNode extends ReactiveCompositeNode {
    constructor(...children) {
        super(children, Status.SUCCESS)
    }
}

/** Every tick: the first child that doesn't fail wins; it halts a lower-priority one that was running. */
class ReactiveSelectorNode extends ReactiveCompositeNode {
    constructor(...children) {
        super(children, Status.FAILURE)
    }
}

const nodes = {
    Status,
    BaseNode,
    ActionNode,
    ConditionNode,
    DecoratorNode,
    InvertNode,
    CompositeNode,
    ReactiveCompositeNode,
    SequenceNode,
    SelectorNode,
    ReactiveSequenceNode,
    ReactiveSelectorNode,
}

Object.assign(globalThis, nodes)
module.exports = nodes  // only for the editor: botv2/globals.d.ts reads the types from here
