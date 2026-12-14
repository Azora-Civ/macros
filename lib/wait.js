class Millis extends ActionNode {
    constructor(ms) {
        super();
        this.ms = ms
    }
    *run() {
        const now = runner.time()
        const deadline = now + resolve(this.ms)
        while (deadline > runner.time()) {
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
        try {
            while (state.ticks <= this.n){
                yield
            }
        } finally {
            JsMacros.off("Tick", listener)
        }
    }
}

module.exports = {
    Millis,
    Ticks
}
