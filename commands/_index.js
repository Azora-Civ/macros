/*
 * The /bot commands. Each entry in COMMANDS is one command: its name (words separated by spaces,
 * "build box" is /bot build box) and its file, in a folder per group ("general" without one). Copy
 * template.js to add one.
 *
 * A command module:
 *   help                  what it does, shown by /bot help <name>; its first sentence is shown
 *                         in the lists of commands (/bot help, /bot help <group>)
 *   usage                 optional; the ways to call it, a line each: "<args>" or
 *                         ["<args>", "what that does"] ("" for /bot <name> alone)
 *   needs                 optional; what to carry, e.g. "dirt and glass panes"
 *   register(with_args)   optional; call with_args() for each way to call it:
 *                           with_args()                              /bot <name>
 *                           with_args(b => b.wordArg("farm"))         /bot <name> <farm>
 *   run(arg)              arg("farm", fallback) reads an argument. Return a node to run it as a
 *                         job (the service builds and runs it; one job at a time); return nothing
 *                         for a command that's done right away.
 *
 * Commands run on their own thread. A returned node runs as a job on that thread until it ends;
 * other commands keep working meanwhile. Keep run() itself quick: anything that takes time
 * belongs in the returned tree.
 */
const ROOT = "bot"

/** The groups: a command whose first word is one of these is listed under it in /bot help. */
const GROUPS = {
    farm: "Finds farms and runs several in one go.",
    dig: "Digs quarries and tunnels.",
    build: "Builds boxes and parts of farms.",
    xp: "Spends emeralds on XP and enchanting.",
    group: "NameLayer groups.",
}

/** Command name -> file (without .js). */
const COMMANDS = {
    "start": "general/start",
    "config": "general/config",

    "farm list": "farm/list",
    "farm layered": "farm/layered",

    "dig quarry": "dig/quarry",
    "dig debris": "dig/debris",
    "dig debris show": "dig/debris_show",

    "build box": "build/box",
    "build tree_layer": "build/tree_layer",
    "build crop_layer": "build/crop_layer",
    "build berry_layer": "build/berry_layer",
    "build melon_bed": "build/melon_bed",
    "build water_catchment": "build/water_catchment",

    "xp level": "xp/level",
    "xp enchant": "xp/enchant",

    "group export": "group/export",
}

const manager = Chat.getCommandManager()

function load() {
    return Object.entries(COMMANDS).map(([name, file]) => ({ name, ...require(`./${file}.js`) }))
}

/** The first sentence of a command's help, for the list of commands. */
function summary(cmd) {
    const match = /^.*?[.!?](?=\s|$)/.exec(cmd.help)
    return match ? match[0] : cmd.help
}

/** /bot help <name>: what it does, how to call it, what it needs; a line each. */
function describe(cmd) {
    Chat.log(`§6[bot] §e${cmd.name}§7: ${cmd.help}`)
    for (const way of cmd.usage ?? []) {
        const [args, what] = Array.isArray(way) ? way : [way, ""]
        Chat.log(`§f  /${ROOT} ${cmd.name}${args ? " " + args : ""}` + (what ? `§7: ${what}` : ""))
    }
    if (cmd.needs) Chat.log(`§8  Needs ${cmd.needs}.`)
}

/** The commands in a group. */
function in_group(cmds, group) {
    return cmds.filter(cmd => cmd.name.startsWith(group + " "))
}

/** /bot help: how to use the bot, then the commands without a group, then the groups; a line each. */
function overview(cmds) {
    Chat.log("§6[bot] Azora bot§7: press the script key at a farm to run it, press again to pause, "
        + "hold it for a second to stop.")
    for (const cmd of cmds)
        if (!(cmd.name.split(" ")[0] in GROUPS)) Chat.log(`§e  ${cmd.name}§7: ${summary(cmd)}`)
    for (const group in GROUPS) {
        const names = in_group(cmds, group).map(cmd => cmd.name.slice(group.length + 1))
        Chat.log(`§e  ${group}§7: §f${names.join(", ")}`)
    }
    Chat.log(`§8  More with /${ROOT} help <group> or /${ROOT} help <command>`)
}

/** /bot help <group>: its commands with what each does. */
function describe_group(cmds, group) {
    Chat.log(`§6[bot] §e${group}§7: ${GROUPS[group]}`)
    for (const cmd of in_group(cmds, group)) Chat.log(`§e  ${cmd.name}§7: ${summary(cmd)}`)
    Chat.log(`§8  More on one with /${ROOT} help ${group} <command>`)
}

function run(cmd, ctx) {
    const arg = (name, fallback = null) => {
        try {
            const value = ctx.getArg(name)
            return value == null ? fallback : value
        } catch {
            return fallback
        }
    }

    try {
        const tree = cmd.run(arg)
        if (tree instanceof BaseNode) service.start(cmd.name, tree)
    } catch (e) {
        Chat.log(`§c[bot] ${cmd.name}: ${e.message}`)
        report_error(`/bot ${cmd.name}`, e)
    }
}

module.exports = {
    register() {
        module.exports.unregister()
        const root = manager.createCommandBuilder(ROOT)

        /** The root builder, positioned at /bot <words>. */
        const at = words => {
            for (const word of words.split(" ")) root.literalArg(word)
            return root
        }

        const cmds = load()
        for (const cmd of cmds) {
            const with_args = (args = null) => {
                const builder = args ? args(at(cmd.name)) : at(cmd.name)
                builder.executes(JavaWrapper.methodToJavaAsync(ctx => run(cmd, ctx))).or(1)
            }
            if (cmd.register) cmd.register(with_args)
            else with_args()

            at("help " + cmd.name)
                .executes(JavaWrapper.methodToJava(() => describe(cmd)))
                .or(1)
        }

        for (const group in GROUPS) {
            at("help " + group)
                .executes(JavaWrapper.methodToJava(() => describe_group(cmds, group)))
                .or(1)
        }

        at("help")
            .executes(JavaWrapper.methodToJava(() => overview(cmds)))
            .or(1)

        root.register()
    },

    unregister() {
        try {
            manager.unregisterCommand(ROOT)
        } catch { /* wasn't registered */ }
    },
}
