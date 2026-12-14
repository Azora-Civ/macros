/*
 * Bleeze spots: stand there sneaking (looking down) until a blaze named Bleeze shows up, then
 * chime, and if you don't react within 10 s (the player doesn't move), ping AzoraBleezeFarm.
 * Stays logged in, and isn't announced.
 */
const SPOTS = [
    vec(9426, 115, 1735),
    vec(9424, 54, 1737),
    vec(8950, 118, 2817),
]
const REACT_MS = 10_000

/** Pings `group` with `text` unless the player moved within `ms`: then you're there already. */
function alert_unless_moved(text, group, ms) {
    return new ActionNode(function* () {
        const start = vec.player()
        const until = runner.time() + ms
        while (runner.time() < until) {
            if (vec.player().distance(start) > 0.5) return logger.info("§6[bot] " + text)
            yield
        }
        logger.alert(text, group)
    })
}

module.exports = SPOTS.map((spot, i) => ({
    name: `Bleeze ${i + 1}`,
    area: vec.box(spot),
    announce: false,
    logout: false, // stays online waiting for the bleeze

    tree: () => new SequenceNode(
        new move.Here(),
        new NestNode(
            new move.Steer(() => move.origin()),
            new look.Towards(NORTH, 90),
            new input.Hold(SNEAK),
            tasks.watch_for("minecraft:blaze", { name: "Bleeze", radius: 128 }),
        ),
        new ActionNode(() => logger.info("§6⚠⚠⚠ Bleeze detected! ⚠⚠⚠")),
        new logger.Chime(8),
        alert_unless_moved("Bleeze detected!", "AzoraBleezeFarm", REACT_MS),
    ),
}))
