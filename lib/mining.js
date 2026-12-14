/*
 * How long mining takes with the tool in hand, worked out with vanilla's formula: the tool's
 * material, Efficiency, Haste, Mining Fatigue and the block's hardness.
 *
 *   mining.log_time(5)                                  ms to chop 5 logs
 *   mining.time(5, { hardness: mining.hardness.STONE }) ms to mine 5 stone
 *   mining.time(5, { hardness: 2, correct_tool: false }) the held item isn't the right tool
 *   new wait.Millis(() => mining.log_time(5))           worked out when the wait starts
 *
 * result = (time per block + margin_each) * count + margin. The margins cover lag, and what the
 * bot can't see: off the ground or underwater, mining is 5x slower.
 */

const TICK_MS = 50

/** Ticks vanilla waits between breaking one block and starting the next while attack is held. */
const BREAK_DELAY = 5

/** Mining speed per tool material, for the right tool. Anything else mines at 1. */
const MATERIAL_SPEED = Object.freeze({
    wooden: 2,
    stone: 4,
    iron: 6,
    diamond: 8,
    netherite: 9,
    golden: 12,
})

/** Block hardness. */
const hardness = Object.freeze({
    LOG: 2,
    PLANKS: 2,
    STONE: 1.5,
    COBBLESTONE: 2,
    DEEPSLATE: 3,
    DIRT: 0.5,
    LEAVES: 0.2,
})

/** The tool material of a stack ("diamond" for a diamond axe), or null when it isn't a tool. */
function material_of(stack) {
    if (!stack || stack.isEmpty()) return null
    const match = /^(?:.*:)?(\w+?)_(?:axe|pickaxe|shovel|hoe)$/.exec(stack.getItemId())
    return match && match[1] in MATERIAL_SPEED ? match[1] : null
}

/** Amplifier (0 = level I) of a status effect on the player, or -1 when they don't have it. */
function effect_amplifier(player, id) {
    for (const effect of player.getStatusEffects()) {
        if (effect.getId() === id) return effect.getStrength()
    }
    return -1
}

/**
 * Ticks to break one block with `stack`, including the delay before the next one.
 * @param {number} block_hardness
 * @param {{ correct_tool?: boolean, haste?: number, fatigue?: number }} [options]
 *   correct_tool: whether `stack` is the right tool for the block (default true);
 *   haste / fatigue: effect amplifiers (0 = level I, -1 = none)
 */
function ticks(stack, block_hardness, { correct_tool = true, haste = -1, fatigue = -1 } = {}) {
    if (block_hardness <= 0) return 0

    const material = correct_tool ? material_of(stack) : null
    let speed = material ? MATERIAL_SPEED[material] : 1

    if (speed > 1) {
        const enchantment = stack.getEnchantment("minecraft:efficiency")
        const level = enchantment ? enchantment.getLevel() : 0
        if (level > 0) speed += level * level + 1
    }
    if (haste >= 0) speed *= 1 + 0.2 * (haste + 1)
    if (fatigue >= 0) speed *= [0.3, 0.09, 0.0027, 0.00081][Math.min(fatigue, 3)]

    const damage = speed / block_hardness / 30
    if (damage >= 1) return 0 // instant, and no delay after
    return Math.ceil(1 / damage) + BREAK_DELAY
}

/**
 * Milliseconds to break `count` blocks with the held tool and the player's current effects:
 * (time per block + margin_each) * count + margin.
 * @param {number} count
 * @param {{ hardness?: number, correct_tool?: boolean, margin_each?: number, margin?: number }} [options]
 */
function time(count, { hardness: block_hardness = hardness.LOG, correct_tool = true, margin_each = 50, margin = 250 } = {}) {
    const player = Player.getPlayer()
    const per_block = TICK_MS * ticks(player.getMainHand(), block_hardness, {
        correct_tool,
        haste: effect_amplifier(player, "minecraft:haste"),
        fatigue: effect_amplifier(player, "minecraft:mining_fatigue"),
    })
    return (per_block + margin_each) * count + margin
}

/**
 * Milliseconds to chop `logs` logs with the held tool (see time).
 * @param {number} logs
 * @param {{ correct_tool?: boolean, margin_each?: number, margin?: number }} [options]
 */
function log_time(logs, options = {}) {
    return time(logs, { ...options, hardness: hardness.LOG })
}

module.exports = {
    TICK_MS,
    BREAK_DELAY,
    MATERIAL_SPEED,
    hardness,
    material_of,
    ticks,
    time,
    log_time,
}
