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

/**
 * Runs its child towards a goal, with the usual checks around it in one place:
 *
 *   condition   checked once at the start: whether to run at all (FAILURE if not)
 *   goal        checked when the child finishes (either way): whether it worked. Without a goal,
 *               the child's own SUCCESS counts. Not checked at the start by default: the bot is
 *               blind, so a goal is often only known after acting.
 *   goal_first  also check the goal at the start (after condition): reached already, SUCCESS
 *               without running the child. Off by default.
 *   goal_always also check the goal every tick, with proceed: once reached, the child is halted
 *               and it's SUCCESS (for goals the bot can see while acting, like its position or
 *               inventory). Off by default.
 *   proceed    checked every tick: when it stops holding, the child is halted (FAILURE)
 *   retry       the child FAILED (and the goal isn't reached): may it run again?
 *   repeat      the child SUCCEEDED but the goal isn't reached (only with a goal): may it run
 *               again? For a child that does one step at a time.
 *               Both take a number (that many times), true (forever), false, or a function
 *               (times so far) => boolean; each counts on its own. Default: no. Each new run
 *               starts on the next tick.
 *
 * condition, proceed and goal are values or functions (see resolve).
 *
 *   new BehaviourNode({
 *       condition: () => inventory.has(axe),
 *       goal: () => tree_done(),
 *       proceed: () => runner.time() - started < 30000,
 *       retry: 2,
 *   }, mine_tree)
 *
 *   new BehaviourNode({ goal: () => at_end(), goal_always: true, repeat: true }, one_step)
 */
class BehaviourNode extends ActionNode {
    constructor({ condition = true, proceed = true, goal = null, retry = 0, repeat = 0, goal_first = false, goal_always = false } = {}, child = null) {
        super()
        this.condition = condition
        this.proceed = proceed
        this.goal = goal
        this.goal_first = goal_first
        this.goal_always = goal_always
        this.retry = retry
        this.repeat = repeat
        this.child = child
    }

    /** Whether the goal is reached; `otherwise` when there's no goal. */
    reached(otherwise) {
        return this.goal === null ? otherwise : Boolean(resolve(this.goal))
    }

    /** Whether `option` (retry or repeat) allows another run after `count` of them. */
    allowed(option, count) {
        if (typeof option === "function") return Boolean(option(count))
        if (typeof option === "number") return count < option
        return Boolean(option)
    }

    *run() {
        if (!resolve(this.condition)) return Status.FAILURE
        if (this.goal_first && this.reached(false)) return Status.SUCCESS

        let retries = 0
        let repeats = 0
        try {
            while (resolve(this.proceed)) {
                if (this.goal_always && this.reached(false)) return Status.SUCCESS // the child is halted below

                const status = tick_child(this)
                if (status !== Status.RUNNING) {
                    if (this.reached(status === Status.SUCCESS)) return Status.SUCCESS
                    const again = status === Status.FAILURE
                        ? this.allowed(this.retry, retries++)
                        : this.allowed(this.repeat, repeats++)
                    if (!again) return Status.FAILURE
                }
                yield
            }
            return Status.FAILURE
        } finally {
            this.child?.halt() // stopped by proceed, or this node was halted: the child too
        }
    }
}
