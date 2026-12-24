/*
 * /bot dig debris
 */
module.exports = {
    help: "Digs a tunnel to find ancient debris, the way you look, until it's out of pickaxes. "
        + "It clears everything in reach along it, and saves where the server says debris is nearby: see dig debris show. "
        + "Then it walks back. On fire it drinks a fire resistance potion and logs out. "
        + "Shows what you carry and pauses first.",
    needs: "pickaxes without Silk Touch (Efficiency 2 or more on a diamond one is a lot faster), food, "
        + "some netherrack, and 2 fire resistance potions or full netherite armor",

    run() {
        if (!Player.getPlayer()) throw new Error("join a world first")
        return tasks.debris_tunnel(direction.of_player())
    },
}
