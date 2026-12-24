/*
 * /bot start          run the farm you stand in (or near); while running: pause / resume
 * /bot start <name>   run that farm from anywhere (it has to be able to get there itself)
 */
const farms = require("../../farms/_index.js")

module.exports = {
    help: "Runs the farm you stand in (or near); while running, pauses / resumes it. "
        + "Same as pressing the script key.",
    usage: [["", "runs the farm here, or pauses / resumes"], ["<name>", "runs that farm, wherever you are"]],

    /** @param {(args?: (builder: CommandBuilder) => CommandBuilder) => void} with_args */
    register(with_args) {
        with_args()
        with_args(b => b.greedyStringArg("name").suggestMatching(...farms.list.map(farm => farm.name)))
    },

    run(arg) {
        const name = arg("name")
        if (name === null) return void service.press()

        const farm = farms.named(String(name))
        if (!farm) throw new Error(`no farm called '${name}'`)
        service.start(farm.name, farms.build(farm))
    },
}
