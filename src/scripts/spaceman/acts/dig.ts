// The courses that are under construction: he is on it.
import { ease, keys, limb, say, wave, wobble, type Act } from '../rig';

const STOPS = 5;

export const dig: Act = {
    length: 9,
    still: 7.4,
    pose: t => {
        const digging = ease((t - 0.3) / 0.35) * ease((STOPS - t) / 0.3);
        const shake = digging * wave(t, 0.09);
        const lean = 7 * digging;
        const [x, y] = [
            -26,
            2 + shake * 1.2 + wave(t, 3) * (1 - digging) * 1.5,
        ];
        const hammer = 6 + shake * 3.5 - digging * 2;
        // Lets go of it to wipe the dust off his visor
        const [hx, hy, elbow] = keys(
            t,
            [0, 38, 8, 1],
            [5.4, 38, 8, 1],
            [5.9, -18, -46, -1],
            [6.15, 16, -54, -1],
            [6.4, -18, -50, -1],
            [6.65, 16, -56, -1],
            [6.9, -18, -50, -1],
            [7.7, 38, 8, 1]
        );
        const [turn] = keys(
            t,
            [0, 12],
            [5, 12],
            [5.6, 0],
            [7, -6],
            [8, -6],
            [8.7, 12]
        );
        const chip = (i: number) => {
            const u = (t / 0.62 + i * 0.27) % 1;
            const side = i % 2 ? 1 : -1;
            const out = 34 + ((i * 37) % 30);
            return {
                [`chip-${i}`]: say`translate(${66 + side * (8 + out * u)} ${
                    100 - 190 * u * (1 - u) * (1 + (i % 3) * 0.3) + u * 14
                })rotate(${u * 300 * side})`,
                [`chip-${i}-seen`]: digging * ease(u * 8) * ease((1 - u) * 5),
            };
        };
        return {
            him: say`translate(${x} ${y})rotate(${lean} 0 60)`,
            head: say`translate(0 ${wobble(t, STOPS, 2, 4) * 3})rotate(${
                turn + shake * 1.5
            } 0 -20)`,
            ...limb(
                'left',
                [-30, -2],
                [hx + 32, hy - 2 + shake * 1.5],
                elbow,
                100
            ),
            ...limb('right', [30, -2], [108, 6 + shake * 1.5], 1, 92),
            ...limb('left-leg', [-16, 56], [-26, 104], 1, 58),
            ...limb('right-leg', [16, 56], [20, 104], -1, 58),
            hammer: say`translate(66 ${hammer})`,
            cone: say`translate(-140 ${104 - Math.abs(shake) * 3})rotate(${shake * 2})`,
            ...chip(0),
            ...chip(1),
            ...chip(2),
            ...chip(3),
        };
    },
};
