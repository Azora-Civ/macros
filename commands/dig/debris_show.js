/*
 * /bot dig debris show
 */
module.exports = {
    help: "Shows where dig debris found debris, or hides it again. "
        + "A box on the path for each place: yellow for 1 found there, orange for 2, red for 3 or more. The debris is within "
        + "a few blocks of it. Standing in a box makes it visited (gray), and the progress goes up.",

    run() {
        logger.info(debris.toggle() ? "§6[bot] Showing the debris found§7: /bot dig debris show again to hide it" : "§6[bot] Debris hidden")
    },
}
