/*
 * BehaviourNode: a child run towards a goal, with condition / proceed / retry / repeat.
 */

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
