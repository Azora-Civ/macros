/** How many containers high the wall is. */
const HEIGHT = 3
/** How long it tries to open a container before it counts as not there: a few presses, for lag. */
const OPEN_TICKS = 60
/** How long a press gets to open it, and how long use is held for one. */
const RETRY_TICKS = 15
const PRESS_TICKS = 2
/** How far from the middle of the block it stands on it aims: just inside the front of a chest. At its middle, it would look through the one above. */
const FRONT = 0.6
/** Ticks to give the server after moving a stack. */
const MOVE_TICKS = 3

/**
 * Stores stacks in a wall of containers (chests, double chests, barrels, mixed as you like), 3 high. It walks along
 * it on the floor in front, which is as high as the lowest ones.
 *
 * It fills them bottom to top, then the next column, and starts at the first one that wasn't full the last time. One
 * that doesn't open is taken for the end of the wall, so there can't be gaps. When what's left doesn't fit it fails,
 * and starts at the first one again the next time. It opens every block of the wall: a double chest twice when both
 * halves are in it, as it can't know where the other half is.
 *
 *   tasks.deposit_wall(() => ({ stand: vec(100, 65, -40), facing: NORTH, along: EAST, columns: 16 }), () => slots)
 *
 * Hold something that does nothing when used: it presses use where there may be no container.
 *
 * @param {() => { stand: InstanceType<typeof vec.Vec>, facing: number, along: number, columns: number }} wall worked
 *   out when it starts. stand: the middle of the block in front of the first column; facing: from there to the wall;
 *   along: to the next column; columns: how many at most
 * @param {() => number[]} what the slots to store, in the open inventory; asked again after each container
 */
module.exports = function deposit_wall(wall, what) {
    /** The first container that may have room: they're counted bottom to top, column by column. */
    let first = 0
    /** Where a container opened. */
    const found = new Set()

    /** Presses use on `pos` until a container opens; whether one did. */
    function* open(pos) {
        const start = runner.ticks()
        while (!menu.is_open(menu.CHESTS)) {
            const ticks = runner.ticks() - start
            if (ticks >= OPEN_TICKS) return false
            look.want(pos)
            const pressing = (ticks - look.AIM_TICKS) % RETRY_TICKS
            if (pressing >= 0 && pressing < PRESS_TICKS) input.want(USE)
            yield
        }
        return true
    }

    /** Whether the open container has room for some of the stack in `slot`. */
    function has_room(slot) {
        const inv = inventory.open()
        const stack = inv.getSlot(slot)
        return inventory.slots("container").some(i => {
            const other = inv.getSlot(i)
            return other.isEmpty() || (String(other.getItemId()) === String(stack.getItemId()) && other.getCount() < other.getMaxCount())
        })
    }

    /** With a container open: puts in it what fits. */
    function* store() {
        for (const slot of what()) {
            if (!has_room(slot)) continue
            inventory.open().quick(slot)
            yield* wait.ticks(MOVE_TICKS)
        }
    }

    return new ActionNode(function* deposit_wall() {
        if (what().length === 0) return
        const { stand, facing, along, columns } = wall()
        const ahead = direction.to_vec(facing)
        const next = direction.to_vec(along)

        for (let i = first; i < columns * HEIGHT; i++) {
            const front = stand.add(next.scale(Math.floor(i / HEIGHT)))
            // one opened late would stop it from walking
            if ((yield* run_node(new menu.Close())) === Status.FAILURE) return Status.FAILURE
            if ((yield* run_node(new look.Towards(facing, 0, new move.To(front)))) === Status.FAILURE) return Status.FAILURE
            if (!(yield* open(front.add(ahead.scale(FRONT)).add(vec(0, i % HEIGHT + 0.5, 0))))) break

            found.add(i)
            // (it's open already: this closes it again, also when stopped)
            if ((yield* run_node(new menu.Using(menu.CHESTS, new ActionNode(store)))) === Status.FAILURE) return Status.FAILURE
            first = i
            if (what().length === 0) return
        }

        const count = found.size
        first = 0
        found.clear()
        throw new Error(count === 0 ? `no chest at ${help.coordinates(stand.add(ahead).floor())}`
            : `the storage is full (${count} ${count === 1 ? "block" : "blocks"} of chests found): empty it, or add more`)
    })
}
