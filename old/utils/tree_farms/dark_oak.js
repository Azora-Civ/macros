/*
 * Tree farm for 2x2 dark oak trees, mined with lib/actions/dark_oak_like.js.
 * Called through utils/tree_farm.js; offset is {x: along a row, y: between rows}.
 * Items are dropped every second row (and after the last), looking back and towards the start.
 */
module.exports = function ({ row_dir, col_dir, rows, cols, offset, do_mine, do_plant }) {
    const wood = bot.item.of("dark_oak_log")
    const sapling = bot.item.of("dark_oak_sapling")
    const leaves = bot.item.of("dark_oak_leaves")
    const drops = [bot.item.of("apple"), bot.item.of("stick")]

    const reverse_row_dir = bot.dir.turn_back(row_dir)
    const reverse_col_dir = bot.dir.turn_back(col_dir)

    const do_tree = bot.action.complex.do_dark_oak_like({ wood, sapling, do_mine, do_plant })

    bot.start(rows * cols, false)

    for (let i = 0; i < rows; i++) {
        const initial_dir = i === 0 ? row_dir : col_dir
        const initial_offset = i === 0 ? offset.x : offset.y
        const dir = i % 2 === 0 ? row_dir : reverse_row_dir

        do_tree(initial_dir, initial_offset)
        for (let j = 0; j < cols-1; j++) {
            do_tree(dir, offset.x)
        }

        if (i % 2 === 1 || i === rows-1) {
            bot.look.towards(bot.dir.between(bot.dir.turn_back(dir), reverse_col_dir, 40/90), 50)
            drops.forEach(bot.item.drop_all_of)
            bot.item.drop_most_of(wood)
            bot.item.drop_most_of(leaves)
        }
    }

    bot.look.forward()
    bot.action.move(reverse_col_dir, offset.y * (rows-1))
    bot.action.move(reverse_row_dir, (rows % 2 === 0 ? 1 : cols) * offset.x)

    bot.finish()
}
