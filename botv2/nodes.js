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
 * Runs the generator run(): each yield is RUNNING for one tick.
 * Returning nothing counts as SUCCESS; return a Status to choose. A throw counts as FAILURE.
 */
class ActionNode extends BaseNode {
    error = null
    constructor() {
        super();
    }

    *run() {
        throw new Error("Not implemented")
    }

    tick() {
        this.generator ??= this.run()

        let result
        try {
            result = this.generator.next()
        } catch (e) {
            this.generator = null
            this.error = e
            Chat.log(`§c[bot] ${this.constructor.name} failed: ${e.message}`)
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

module.exports = {
    Status,
    BaseNode,
    ActionNode,
    ConditionNode,
    CompositeNode,
    ReactiveCompositeNode,
    SequenceNode,
    SelectorNode,
    ReactiveSequenceNode,
    ReactiveSelectorNode,
}
