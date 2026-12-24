/*
 * Config variable definitions.
 *
 * Each entry is a variable or a category of them. A variable is settable in-game with
 * `/bot config <category...> <name> <value>` and readable from the bot with
 * `config.get("<category>.<name>")` (e.g. config.get("tree.do_mine")).
 *
 * A category: { name, description, entries: [...] } (entries may hold categories too).
 * `/bot config <category>` lists the values of the variables directly in it.
 *
 * Variable fields:
 *   name        - identifier, lowercase letters / digits / underscores (e.g. "home_group")
 *   description - shown by `/bot help config <name>`
 *   type        - "boolean" | "int" | "number" | "string"
 *   default     - value used when the user has not set one (must match `type`)
 *   choices     - optional: the only values allowed (e.g. ["never", "always"])
 *   choice_help - optional, with choices: what each choice does, shown by `/bot config <name>`
 *   old_name    - optional: the full name it was stored under before a rename, so the user's
 *                 value carries over (moved to the new name when next set)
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
        default: "release", // run.js takes anything but beta and debug as release
    },
    {
        name: "do_discord_pings",
        description: "Send Discord pings through the AzoraFarms group chat. Only works for registered Azorans.",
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
        name: "tree",
        description: "Tree farms.",
        entries: [
            {
                name: "do_mine",
                old_name: "tree_do_mine",
                description: "Mine the grown trees. Turn off to only plant saplings.",
                type: "boolean",
                default: true,
            },
            {
                name: "do_plant",
                old_name: "tree_do_plant",
                description: "Plant saplings after mining. Turn off to only mine.",
                type: "boolean",
                default: true,
            },
            {
                name: "sweep_leaves",
                old_name: "tree_sweep_leaves",
                description: "Basic tree farms: after mining a tree's top, sweep a hoe round to break the leaves above (only when a hoe is carried).",
                type: "boolean",
                default: false,
            },
            {
                name: "revisit_rows",
                description: "Walk harvested rows again after about 3 minutes, to pick up saplings that fell on the walkways.",
                type: "boolean",
                default: false,
            },
        ],
    },
]
