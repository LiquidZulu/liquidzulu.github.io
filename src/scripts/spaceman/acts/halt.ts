// "HALT!": he has his hand up, and a tin out in the other one.
import { ease, keys, limb, say, wave, wobble, type Act } from '../rig';

const LANDS = 3.9; // the coin

export const halt: Act = {
    length: 6,
    still: 0.9,
    pose: t => {
        const bob = wave(t, 3) * 3;
        // Out it goes, and then he means it
        const [reach, x, y] = keys(
            t,
            [0, 1, -80, -20],
            [0.3, 1.3, -88, -27],
            [1.9, 1.3, -88, -27],
            [2.4, 1, -80, -20]
        );
        const size = reach + wobble(t, 0.28, 3, 5) * 0.08;
        const no = ease((t - 0.7) / 0.2) * ease((1.9 - t) / 0.3);
        const rattle = ease((t - 2.4) / 0.15) * ease((3.2 - t) / 0.2);
        const [turn] = keys(
            t,
            [0, -4],
            [2, -4],
            [2.5, 13],
            [4.8, 13],
            [5.6, -4]
        );
        const hit = wobble(t, LANDS, 2.5, 5) * 7;
        const tin = [84, 26 + rattle * wave(t, 0.2) * 6 + hit];
        const drop = Math.max(t - LANDS + 0.75, 0);
        return {
            him: say`translate(0 ${bob})`,
            head: say`rotate(${turn + no * wave(t, 0.5) * 9} 0 -20)`,
            // Elbow down, forearm up
            ...limb('left', [-30, -2], [x, y], -1, 86),
            ...limb('right', [30, -2], [tin[0] - 8, tin[1] + 8], -1, 84),
            ...limb('left-leg', [-16, 56], [-24 + wave(t, 6) * 3, 110], 1, 58),
            ...limb('right-leg', [16, 56], [24 + wave(t, 3) * 3, 110], -1, 58),
            palm: say`translate(${x} ${y})rotate(-6)scale(${size})`,
            tin: say`translate(${tin[0]} ${tin[1]})rotate(${
                rattle * wave(t, 0.2, 0.2) * 9 + hit * 0.8
            })`,
            coin: say`translate(${tin[0]} ${Math.min(
                -230 + 430 * drop ** 2,
                0
            )})scale(${Math.cos(t * 9)} 1)`,
            'coin-seen': t < LANDS ? ease(drop * 5) : 0,
        };
    },
};
