class Millis extends ActionNode {
    constructor(ms) {
        super();
        this.ms = ms
    }
    *run() {
        const now = Time.time()
        const deadline = now + this.ms
        while (deadline > Time.time()) {
            yield
        }
    }
}

class Ticks extends ActionNode {
    constructor(n= 1) {
        super();
        this.n = n;
    }

    *run() {
        let state = {
            ticks: 0
        }
        const listener = JsMacros.on("Tick", JavaWrapper.methodToJava(() => {
            state.ticks++
        }))
        while (state.ticks <= this.n){
            yield
        }
        JsMacros.off("Tick", listener)
    }
}

module.exports = {
    Millis,
    Ticks
}
