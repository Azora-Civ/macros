/*
 * Runs a tree of steps. Each step's run() is a generator:
 *
 *   yield              wait for the next loop (~1 ms; not a game tick)
 *   yield some_step    run a child step; continues here with the child's return value
 *   yield* helper()    inline a generator helper, e.g. yield* wait_until(() => arrived())
 *
 * Child steps are kept on `frames` instead of the JS call stack, so call depth stays flat and the
 * runner can pause, time out and retry any of them.
 *
 * On an error, the frames are asked top-down via step.on_error(e):
 *   undefined  -> not handled, ask the parent
 *   true       -> retry this step (its reset() runs first)
 *   a step     -> run it as a side-quest, then retry this step
 * Frames above the one that handled it are closed. Unhandled errors are thrown out of tick().
 */
const StateStack = require("./statestack")
const { Fatal, Timeout } = require("./errors")

module.exports = class Runner {
    constructor(root) {
        this.state = new StateStack()
        this.frames = []
        this.paused_at = null
        this.push(root)
    }

    get done() {
        return this.frames.length === 0
    }

    /** Run steps until the top one waits for the next loop, or everything is done. */
    tick() {
        if (this.paused_at !== null) return
        this.check_timeouts()

        while (!this.done) {
            const top = this.frames.at(-1)

            let result
            try {
                result = top.gen.next(top.input)
            } catch (e) {
                this.handle(e)
                continue
            }
            top.input = undefined

            if (result.done) {
                this.pop()
                if (!this.done) this.frames.at(-1).input = result.value
            } else if (result.value === undefined) {
                return // plain yield: wait for the next loop
            } else {
                this.push(result.value)
            }
        }
    }

    pause() {
        if (this.paused_at === null) this.paused_at = Time.time()
    }

    resume() {
        if (this.paused_at === null) return
        // time spent paused doesn't count towards timeouts
        const paused_for = Time.time() - this.paused_at
        for (const frame of this.frames) {
            if (frame.deadline !== null) frame.deadline += paused_for
        }
        this.paused_at = null
    }

    push(step) {
        step.state = this.state
        this.state.push()
        this.frames.push({ step, gen: attempt(step, false), attempt: 1, deadline: deadline(step), input: undefined })
    }

    pop() {
        this.frames.pop()
        this.state.pop()
    }

    check_timeouts() {
        for (const frame of this.frames) {
            if (frame.deadline !== null && Time.time() > frame.deadline) {
                this.handle(new Timeout(`${frame.step.name} timed out`, { step: frame.step }))
                return
            }
        }
    }

    handle(e) {
        for (let i = this.frames.length - 1; i >= 0 && !(e instanceof Fatal); i--) {
            const frame = this.frames[i]
            if (e instanceof Timeout && e.step !== frame.step) continue
            if (frame.attempt >= frame.step.max_attempts) continue

            const answer = frame.step.on_error(e)
            if (answer === undefined) continue

            Chat.log(`§7[runner] ${frame.step.name}: ${e.message} -> ${answer === true ? "retry" : answer.name} (attempt ${frame.attempt})`)

            // close everything above the handler, and the handler's own attempt
            while (this.frames.length - 1 > i) {
                this.frames.at(-1).gen.return()
                this.pop()
            }
            frame.gen.return()
            this.state.pop()
            this.state.push()

            frame.attempt++
            frame.gen = attempt(frame.step, true)
            frame.deadline = deadline(frame.step)
            frame.input = undefined

            if (answer !== true) this.push(answer)
            return
        }
        throw e
    }
}

function* attempt(step, with_reset) {
    if (with_reset) yield* step.reset()
    return yield* step.run()
}

function deadline(step) {
    return step.timeout ? Time.time() + step.timeout * 1000 : null
}
