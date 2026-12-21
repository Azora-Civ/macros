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
 *   choice_help - optional, with choices: what each choice does, shown by `/bot config <name>`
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
        name: "version",
        description: "Which versions the bot updates to (on the next start of the bot).",
        type: "string",
        choices: ["release", "beta", "debug"],
        choice_help: {
            release: "the latest release: tested",
            beta: "the latest beta: newer, with fixes and features sooner, but less tested",
            debug: "beta, plus developer mode (debug messages and drawing; a dev checkout runs its own files). HIGHLY DISRECOMMENDED",
        },
        default: "release", // keep in step with chosen_version() in run.js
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
        name: "prevent_logout",
        description: "Stay logged in when a script finishes or fails, so you don't have to queue again.",
        type: "string",
        choices: ["never", "when_queue", "when_safe", "always"],
        choice_help: {
            never: "always log out",
            when_queue: "when /listq shows anyone queued for main, unless it's an emergency (like low health)",
            when_safe: "unless it's an emergency",
            always: "even in an emergency",
        },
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
