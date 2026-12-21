/*
 * The /bot commands. Each entry in COMMANDS is one command: its name (words separated by spaces,
 * "build tree_farm" is /bot build tree_farm) and its file, in a folder by what it does. Copy
 * template.js to add one.
 *
 * A command module:
 *   help                  shown by /bot help <name>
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

/** Command name -> file (without .js). */
const COMMANDS = {
    // running and watching jobs
    "start": "jobs/start",
    "farms": "jobs/farms",
    "status": "jobs/status",
    "layered": "jobs/layered",
    // settings
    "config": "settings/config",
    // tools: XP and enchanting
    "level_up": "tools/level_up",
    "enchant": "tools/enchant",
    // building farms
    "build tree_farm": "build/tree_farm",
    "build melon_bed": "build/melon_bed",
    "build water_catchment": "build/water_catchment",
    // NameLayer groups
    "membership_check": "groups/membership_check",
}

const manager = Chat.getCommandManager()

function load() {
    return Object.entries(COMMANDS).map(([name, file]) => ({ name, ...require(`./${file}.js`) }))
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
                .executes(JavaWrapper.methodToJava(() => Chat.log(`/${ROOT} ${cmd.name}: ${cmd.help}`)))
                .or(1)
        }

        at("help")
            .executes(JavaWrapper.methodToJava(() => {
                Chat.log("Azora bot. Press the script key at a farm to run it, press again to pause, "
                    + "hold it for a second to stop.")
                Chat.log(`Commands: ${cmds.map(cmd => cmd.name).join(", ")}. `
                    + `Use /${ROOT} help <command> for details.`)
            }))
            .or(1)

        root.register()
    },

    unregister() {
        try {
            manager.unregisterCommand(ROOT)
        } catch { /* wasn't registered */ }
    },
}
