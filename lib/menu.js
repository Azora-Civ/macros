/*
 * Menus: chests, crafting tables, server GUIs. The bot is blind, so a menu is opened by looking
 * at where it is and pressing use (or by a command), and it only knows it worked by which menu
 * opened. Types are the names jsMacros gives, e.g. "3 Row Chest", "Crafting Table", "Hopper".
 *
 * Functions:
 *   menu.type()                    the open menu's type ("Survival Inventory" when none)
 *   menu.title()                   its title, for server GUIs
 *   menu.is_open()                 whether any menu is open
 *   menu.is_open(menu.CHESTS)      whether one of these is
 *
 * Nodes:
 *   new menu.Open(menu.CHESTS)                       press use until a chest opens (look at it first)
 *   new menu.Open("6 Row Chest", { command: "/gui" })   a server GUI opened by a command
 *   new menu.Close()
 *   new menu.IsOpen("Crafting Table")                condition
 *   new menu.Using(types, child)                     open, run child, close (also when stopped)
 *   new menu.AtChest(pos, child, { stand })          the same for the chest at pos: look at it (walk to stand first)
 *   new menu.Click(item("paper").named("Confirm"))   click a GUI item
 *
 *   new look.At(chest_pos, new menu.Using(menu.CHESTS, new SequenceNode(
 *       new inventory.Store(item("wheat")),
 *       new inventory.Take(item.list(["wheat_seeds", 64])),
 *   )))
 *   new menu.Using("Crafting Table", new inventory.Craft(item("bread"), { until: 64 }))
 */

/** Every type a chest-like container opens as. */
const CHESTS = ["1 Row Chest", "2 Row Chest", "3 Row Chest", "4 Row Chest", "5 Row Chest", "6 Row Chest",
    "Shulker Box", "3x3 Container", "Hopper"]
/** What type() says when no menu is open. */
const PLAYER_TYPES = ["Survival Inventory", "Creative Inventory"]

/** Ticks to hold use: long enough for the game to see it, short enough to use only once. */
const PRESS_TICKS = 2
/** Ticks to wait for a menu before pressing (or sending the command) again. */
const RETRY_TICKS = 10
/** Ticks to give the server after a click. */
const CLICK_TICKS = 3

function type() {
    return String(Player.openInventory().getType())
}

function title() {
    return String(Player.openInventory().getContainerTitle())
}

/** Whether a menu is open: any (other than the player's own inventory), or one of `types`. */
function is_open(types = null) {
    const current = type()
    if (types === null) return !PLAYER_TYPES.includes(current)
    return [].concat(types).includes(current)
}

/** Close the open menu right away, without waiting. */
function close_now() {
    if (is_open()) Player.openInventory().close()
}

/** Close the open menu and wait until it's gone. Use with yield*. */
function* close() {
    if (!is_open()) return
    Player.openInventory().close()
    if (!(yield* wait.until(() => !is_open(), 20))) throw new Error(`Couldn't close ${type()}`)
}

/**
 * Opens one of `types` (one type or a list): presses use, or sends `command`, until it's open.
 * Succeeds at once if it already is. Fails after `timeout_ticks`. Look at the block first.
 */
class Open extends ActionNode {
    constructor(types, { command = null, timeout_ticks = 40 } = {}) {
        super()
        this.types = [].concat(types)
        this.command = command
        this.timeout_ticks = timeout_ticks
    }

    *run() {
        if (is_open(this.types)) return
        if (is_open()) yield* close() // something else is open: it would be in the way

        const deadline = runner.ticks() + this.timeout_ticks
        while (!is_open(this.types)) {
            if (runner.ticks() > deadline) throw new Error(`Couldn't open ${this.types.join(" / ")}`)

            const retry_at = runner.ticks() + RETRY_TICKS
            if (this.command) Chat.say(this.command)
            const release_at = runner.ticks() + PRESS_TICKS
            while (runner.ticks() < retry_at && !is_open(this.types)) {
                if (!this.command && runner.ticks() < release_at) input.want(USE)
                yield
            }
        }
    }
}

/** Closes the open menu, if any. */
class Close extends ActionNode {
    *run() {
        yield* close()
    }
}

/** Condition: one of `types` is open (any menu, without types). */
class IsOpen extends ConditionNode {
    constructor(types = null) {
        super(() => is_open(types))
    }
}

/**
 * Opens one of `types`, runs `child` in it, and closes it again: also when the child fails or
 * the run is stopped. Returns the child's status. Options are Open's, plus close (default true).
 */
class Using extends ActionNode {
    constructor(types, child, { close = true, ...open_options } = {}) {
        super()
        this.opener = new Open(types, open_options)
        this.child = child
        this.close = close
    }

    *run() {
        let finished = false
        try {
            if ((yield* run_node(this.opener)) === Status.FAILURE) return Status.FAILURE

            let status
            while ((status = tick_child(this)) === Status.RUNNING) yield
            finished = true

            if (this.close) yield* close()
            return status
        } finally {
            if (!finished) this.child?.halt()
            if (this.close) close_now()
        }
    }
}

/**
 * Opens the chest (or other container) at block `chest` by looking at it, runs `child` in it and
 * closes it again (see Using). With `stand`, walks onto that block first; otherwise the bot
 * should be next to the chest already.
 *
 *   new menu.AtChest(vec(100, 65, -41), new inventory.Store(item("log")), { stand: vec(100, 65, -40) })
 */
class AtChest extends SequenceNode {
    constructor(chest, child, { stand = null } = {}) {
        const middle = vec.from(chest).center().add(vec(0, 0.5, 0)) // the middle of the block
        super(
            ...(stand ? [new move.To(vec.from(stand).center())] : []),
            new look.At(middle, new Using(CHESTS, child)),
        )
    }
}

/**
 * Clicks the first slot in `section` (the menu's own slots by default) holding an item matching
 * `wanted`. button: 0 left, 1 right. Fails when there's none.
 */
class Click extends ActionNode {
    constructor(wanted, { button = 0, section = "container" } = {}) {
        super()
        this.wanted = item.of(wanted)
        this.button = button
        this.section = section
    }

    *run() {
        const slot = inventory.find(this.wanted, [this.section])[0]
        if (slot === undefined) throw new Error(`No ${this.wanted} in ${title() || type()}`)

        Player.openInventory().click(slot, this.button)
        yield* wait.ticks(CLICK_TICKS)
    }
}

module.exports = {
    CHESTS,
    PLAYER_TYPES,
    type,
    title,
    is_open,
    Open,
    Close,
    IsOpen,
    Using,
    AtChest,
    Click,
}
