/*
 * Composites: nodes with several children. SequenceNode / SelectorNode (remember where they are),
 * their reactive variants (start from the first child every tick), SuspendingSequenceNode.
 */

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
            const status = tick_node(child)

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
            const status = tick_node(this.children[this.index])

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

/**
 * Every tick: its children in order, like ReactiveSequenceNode, but while an earlier child runs,
 * a later one that was running is suspended, not halted: it isn't ticked, and carries on where
 * it was once the earlier ones succeed again. For interruptions the work should wait out (eating,
 * rejoining). An earlier child failing does halt the later ones.
 *
 *   new SuspendingSequenceNode(new inventory.Eat(food), work)   eats when hungry; the work waits
 */
class SuspendingSequenceNode extends BaseNode {
    constructor(...children) {
        super()
        this.children = children
    }

    tick() {
        for (let i = 0; i < this.children.length; i++) {
            const status = tick_node(this.children[i])
            if (status === Status.SUCCESS) continue
            if (status === Status.FAILURE) {
                for (const later of this.children.slice(i + 1)) later.halt()
            }
            return status
        }
        return Status.SUCCESS
    }

    halt() {
        for (const child of this.children) child.halt()
    }
}

/** Every tick: the first child that doesn't fail wins; it halts a lower-priority one that was running. */
class ReactiveSelectorNode extends ReactiveCompositeNode {
    constructor(...children) {
        super(children, Status.FAILURE)
    }
}
