/*
 * Tree farm for 1x1 trees that are mined from below (oak, birch, jungle, ...).
 * Called through utils/tree_farm.js; offset is {x: along a row, y: between rows}.
 */
module.exports = function ({ row_dir, col_dir, rows, cols, offset, mine_time, wood, do_mine, do_plant }) {
    const log = bot.item.of(wood+"_log")
    const leaves = bot.item.of(wood+"_leaves")
    const drops = [bot.item.of("stick"), bot.item.of("apple")]

    const reverse_row_dir = bot.dir.turn_back(row_dir)
    const reverse_col_dir = bot.dir.turn_back(col_dir)

    const do_tree = (dir, distance) => bot.action.complex.do_tree(dir, distance, {
        do_mine: do_mine,
        mine_time: mine_time,
        do_plant: do_plant,
        increment_progress: true,
        tool: bot.item.axe(),
        wood: wood
    })

    function do_row(initial_dir, initial_offset, dir, is_last=false) {
        do_tree(initial_dir, initial_offset)
        for (let i = 0; i < cols-1; i++) {
            do_tree(dir, offset.x)
        }

        // drop all
        bot.look.towards(bot.dir.turn_back(dir)-15, 0)
        drops.forEach(bot.item.drop_all_of)
        bot.item.drop_most_of(leaves)
        if (!is_last) {
            bot.item.drop_most_of(log)
        } else {
            bot.item.drop_all_of(log)
        }
    }

    bot.start(rows * cols, false)
    bot.check.hold_min_height(true)

    for (let i = 0; i < rows; i++) {
        const initial_dir = i === 0 ? row_dir : col_dir
        const initial_offset = i === 0 ? offset.x : offset.y
        const dir = i % 2 === 0 ? row_dir : reverse_row_dir

        do_row(initial_dir, initial_offset, dir, i === rows-1)
    }

    bot.action.move_mine(reverse_col_dir, offset.y*(rows-1), true, 0)
    bot.action.move_mine(reverse_row_dir, (rows % 2 === 0 ? 1 : cols) * offset.x, true, 0)

    bot.finish()
}
