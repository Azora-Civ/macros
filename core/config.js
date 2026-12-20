/*
 * Config variable definitions.
 *
 * Each entry is settable in-game with `/bot config <name> <value>` and readable from
 * the bot with `config.get("<name>")`.
 *
 * Fields:
 *   name        - identifier, lowercase letters / digits / underscores (e.g. "home_group")
 *   description - shown by `/bot help config <name>`
 *   type        - "boolean" | "int" | "number" | "string"
 *   default     - value used when the user has not set one (must match `type`)
 *   choices     - optional: the only values allowed (e.g. ["never", "always"])
 *
 * Values the user sets are stored outside the bot folder, so they survive restarts and updates.
 * Changing a default here only affects users who never set that variable themselves.
 * Removing a variable keeps its stored value, so re-adding it later restores the user's value.
 */
module.exports = [
    // {
    //     name: "example_delay",
    //     description: "Ticks to wait between actions.",
    //     type: "int",
    //     default: 10,
    // },
    {
        name: "debug",
        description: "Turns on developer mode. HIGHLY DISRECOMMENDED.",
        type: "boolean",
        default: false,
    },
    {
        name: "do_discord_pings",
        description: "Send Discord pings through the AzoraFarms group chat. Only works for registered Azorans.",
        type: "boolean",
        default: true,
    },
    {
        name: "announce_jobs",
        description: "Post \"started: <farm>\" and \"finished: <farm>\" in the AzoraFarms group chat (no ping).",
        type: "boolean",
        default: true,
    },
    {
        name: "beta_updates",
        description: "Update to beta versions: newer, with fixes and features sooner, but less tested. Turn off to go back to the latest release (on the next start of the bot).",
        type: "boolean",
        default: false,
    },
    {
        name: "prevent_logout",
        description: "Stay logged in when a script finishes or fails, so you don't have to queue again: never (always log out), when_queue (when /listq shows anyone queued for main, unless it's an emergency like low health), when_safe (unless it's an emergency) or always (sends a Discord alert instead).",
        type: "string",
        choices: ["never", "when_queue", "when_safe", "always"],
        default: "when_queue",
    },
    {
        name: "reinforce_group",
        description: "Citadel group the bot reinforces placed blocks for (/ctf).",
        type: "string",
        default: "AzoraFarms",
    },
    {
        name: "tree_do_mine",
        description: "Tree farms: mine the grown trees. Turn off to only plant saplings.",
        type: "boolean",
        default: true,
    },
    {
        name: "tree_do_plant",
        description: "Tree farms: plant saplings after mining. Turn off to only mine.",
        type: "boolean",
        default: true,
    },
    {
        name: "tree_sweep_leaves",
        description: "Basic tree farms: after mining a tree's top, sweep a hoe round to break the leaves above (only when a hoe is carried).",
        type: "boolean",
        default: false,
    },
]
