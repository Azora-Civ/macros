class LoggedIn extends ReactiveSequenceNode {
    constructor(server = "") {
        super(
            new ConditionNode(() => {
                return !World.isWorldLoaded()
            }),
            new ActionNode(() => {

            })
        );
    }
}



module.exports = {

}
