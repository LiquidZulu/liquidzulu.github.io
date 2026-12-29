// "Theres a problem...": there are far too many books, and just when he thinks he is getting somewhere another one lands on the pile.
import { ease, keys, limb, say, wave, wobble, type Act } from '../rig';

const LANDS = 6.4;

export const options: Act = {
    length: 11,
    still: 5.6,
    pose: t => {
        const despair = ease((t - 4.7) / 0.2) * ease((6.5 - t) / 0.4);
        const [turn, x, y] = keys(
            t,
            [0, -6, -2, 0],
            [1.5, 7, 3, 1],
            [2, 7, 3, 1],
            [2.4, -17, -9, -5],
            [3.1, -17, -9, -5],
            [3.6, 17, 9, -5],
            [4.2, 17, 9, -5],
            [4.7, 0, 0, 3],
            [6.3, 0, 0, 3],
            [6.6, 20, 9, -4],
            [7.5, 20, 9, -4],
            [7.9, 6, 0, 48],
            [8.05, 6, 0, 42],
            [8.2, 6, 0, 48],
            [10, 10, 0, 48],
            [10.8, -6, -2, 0],
            [11, -6, -2, 0]
        );
        const shake = despair * Math.sin((t - 4.7) * 17) * 9;
        // both hands, and which way the elbows point
        const [ax, ay, bx, by, elbows] = keys(
            t,
            [0, -46, 40, 46, 40, 1],
            [1.2, -46, 40, 40, 42, 1],
            [1.5, -46, 40, -14, 30, 1],
            [1.9, -46, 40, 46, 40, 1],
            [2.4, -46, 40, 34, -22, 1],
            [4.2, -46, 40, 34, -22, 1],
            [4.7, -46, -66, 46, -66, -1],
            [6.3, -46, -66, 46, -66, -1],
            [6.6, -38, -74, 60, -60, -1],
            [7.5, -38, -74, 60, -60, -1],
            [7.9, -88, 44, 88, 44, 1],
            [10, -88, 44, 88, 44, 1],
            [10.8, -46, 40, 46, 40, 1]
        );
        const reach = elbows < 0 ? 80 - elbows * 16 : 80;
        const held = despair * Math.sin((t - 4.7) * 17) * 4;
        const [scribble, grown] = keys(
            t,
            [0, 0, 0.5],
            [4.7, 0, 0.5],
            [5.1, 1, 1],
            [7.5, 1, 1.15],
            [7.9, 0, 0.6]
        );
        const [fall, seen] =
            t < LANDS
                ? [-(((LANDS - t) * 14) ** 2), t < LANDS - 1 ? 0 : 1]
                : keys(t, [LANDS, 0, 1], [9.4, 0, 1], [10.9, -70, 0]);
        const thud = wobble(t, LANDS, 3, 2.4);
        return {
            head: say`translate(${x} ${y})rotate(${turn + shake} 0 -20)`,
            body: say`translate(0 ${Math.max(y, 0) * 0.3})`,
            ...limb(
                'left',
                [-31, -2 + y * 0.3],
                [ax + held, ay],
                elbows,
                reach
            ),
            ...limb(
                'right',
                [31, -2 + y * 0.3],
                [bx + held, by],
                -elbows,
                reach
            ),
            ...limb('left-leg', [-17, 60], [-20 + wave(t, 5) * 5, 118], 1, 62),
            ...limb('right-leg', [17, 60], [20 + wave(t, 4) * 6, 118], -1, 62),
            scribble: say`translate(0 ${-138 + y * 0.4})rotate(${
                Math.floor(t * 8) * 47
            })scale(${grown})`,
            'scribble-seen': scribble,
            'left-pile': say`skewX(${wave(t, 6) * 0.9})`,
            'right-pile': say`skewX(${wave(t, 7, 0.3) * 0.9 + thud * 5})`,
            another: say`translate(${thud * -3} ${fall})rotate(${
                Math.min(fall, 0) * 0.12 + 4
            })`,
            'another-seen': seen,
            'loose-1': say`translate(-66 ${-168 + wave(t, 5.5) * 6})rotate(${
                -18 + wave(t, 11) * 9
            })`,
            'loose-2': say`translate(26 ${-200 + wave(t, 5.5, 0.4) * 6})rotate(${
                14 + wave(t, 11, 0.2) * 9
            })`,
        };
    },
};
