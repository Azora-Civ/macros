/**
 * Waits until an entity of `type` (and `name`, if given) is within `radius` blocks, checking every
 * `every_ms`; then succeeds. RUNNING until then.
 *
 *   tasks.watch_for("minecraft:blaze", { name: "Bleeze", radius: 128 })
 *
 * Reading entities is only allowed to alert you (the bot stays blind for anything it does), and
 * never with their height: the distance is measured flat, x and z only.
 *
 * @param {string} type an entity id, e.g. "minecraft:blaze"
 * @param {{ name?: string | null, radius?: number, every_ms?: number }} [options]
 */
module.exports = function watch_for(type, { name = null, radius = 128, every_ms = 1000 } = {}) {
    function seen() {
        const here = vec.player().flat()
        for (const entity of World.getEntities()) {
            if (String(entity.getType()) !== type) continue
            if (name !== null && String(entity.getName().getString()) !== name) continue
            const pos = entity.getPos()
            if (here.distance(vec(pos.x, 0, pos.z)) <= radius) return true
        }
        return false
    }

    return new ActionNode(function* () {
        let next = 0
        while (true) {
            if (runner.time() >= next) {
                next = runner.time() + every_ms
                if (World.isWorldLoaded() && seen()) return
            }
            yield
        }
    })
}
