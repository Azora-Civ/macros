module.exports = {
    help: "Stops what the bot is running (same as holding the script key).",

    run() {
        if (!service.stop()) Chat.log("[bot] Nothing is running.")
    },
}
