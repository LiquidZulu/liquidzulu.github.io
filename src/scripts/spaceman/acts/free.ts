// "How much will this cost?": he pays for a book, and gets the book and his money back.
import { ease, keys, limb, say, wave, wobble, type Act } from '../rig';

const SLOT = [52, -14];
const PAYS = 1.7;
const RETURNS = 4;
const BONK = 5;

export const free: Act = {
    length: 11,
    still: 1.2,
    pose: t => {
        // hops for joy when he gets it
        const joy = t > 7.8 && t < 9.6 ? Math.abs(wave(t - 7.8, 0.9)) : 0;
        const bob = wave(t, 5.5) * 3 - joy * 13;
        const [x, lean] = keys(
            t,
            [0, -98, 0],
            [0.5, -98, 0],
            [1.2, -74, 9],
            [2, -74, 9],
            [2.7, -96, 0],
            [11, -98, 0]
        );
        const [turn] = keys(
            t,
            [0, 4],
            [1.2, 8],
            [2.7, 6],
            [3.2, 12],
            [4, 6],
            [4.4, -8],
            [BONK, -4],
            [5.5, 8],
            [6.5, 14],
            [7.4, 14],
            [7.8, -12],
            [9.6, -12],
            [10.4, 4]
        );
        // his right hand, and the coin that is in it most of the time
        const [hx, hy, elbow] = keys(
            t,
            [0, 60, 34, -1],
            [0.4, 58, 38, -1],
            [1.2, 88, -12, -1],
            [PAYS, 98, -14, -1],
            [2.7, 62, 30, -1],
            [4.8, 62, 26, -1],
            [5.6, 56, 22, -1],
            [6.4, 58, 0, -1],
            [7.4, 58, 0, -1],
            [7.9, 66, -62, 1],
            [9.6, 66, -62, 1],
            [10.6, 60, 34, -1]
        );
        const hand = [x + hx, 6 + bob + hy];
        const held = [hand[0] + 12, hand[1] - 13];
        let coin = held;
        let spin = 1;
        if (t > PAYS && t < RETURNS) {
            coin = [SLOT[0] + 4, SLOT[1]];
            spin = 0.1;
        } else if (t >= RETURNS && t < BONK) {
            const u = (t - RETURNS) / (BONK - RETURNS);
            coin = [
                SLOT[0] + (x + 4 - SLOT[0]) * u,
                SLOT[1] + (-106 - SLOT[1]) * u - 260 * u * (1 - u),
            ];
            spin = Math.cos(u * 14);
        } else if (t >= BONK && t < 5.7) {
            const u = (t - BONK) / 0.7;
            coin = [
                x + 4 + (held[0] - x - 4) * u,
                -106 + (held[1] + 106) * u - 150 * u * (1 - u),
            ];
            spin = Math.cos((1 - u) * 9);
        } else if (t > 1.35 && t < PAYS) {
            const u = ease((t - 1.35) / (PAYS - 1.35));
            coin = [
                held[0] + (SLOT[0] - held[0]) * u,
                held[1] + (SLOT[1] - held[1]) * u,
            ];
            spin = 1 - u * 0.9;
        }
        const working = t > 1.9 && t < 3.9 ? 1 : 0;
        // the book drops into the tray, jumps out of it, and ends up in his other hand
        const [ox, oy, crook] = keys(
            t,
            [0, -58, 34, 1],
            [5.9, -58, 34, 1],
            [7.2, -62, -26, 1],
            [7.4, -62, -22, 1],
            [7.9, -66, -58, -1],
            [9.6, -66, -58, -1],
            [10.4, -40, 34, 1],
            [11, -58, 34, 1]
        );
        const other = [x + ox, 6 + bob + oy];
        const [flight] = keys(t, [6.2, 0], [7.2, 1]);
        const up = [
            128 + (other[0] - 6 - 128) * flight,
            84 + (other[1] - 20 - 84) * flight - 330 * flight * (1 - flight),
        ];
        const [gone] = keys(t, [9.8, 1], [10.4, 0]);
        // Once it is in his hands there is a new one on the shelf, waiting for the next time around
        const RESTOCKS = 8;
        const drops = t < RESTOCKS ? Math.max(t - 2.9, 0) : 0;
        return {
            him: say`translate(${x} ${6 + bob})rotate(${lean})`,
            head: say`translate(0 ${wobble(t, BONK, 3, 5) * 6})rotate(${turn} 0 -20)`,
            ...limb('left', [-30, -2], [ox, oy], crook),
            ...limb('right', [30, -2], [hx, hy], elbow),
            ...limb(
                'left-leg',
                [-16, 56],
                [-22 + wave(t, 5.5) * 4, 108],
                1,
                58
            ),
            ...limb(
                'right-leg',
                [16, 56],
                [22 + wave(t, 11 / 3) * 5, 110],
                -1,
                58
            ),
            coin: `translate(${coin
                .map(n => n.toFixed(1))
                .join(' ')})scale(${spin.toFixed(2)} 1)`,
            'coin-seen': t > PAYS && t < RETURNS ? 0 : 1,
            machine: say`translate(${
                working * wave(t, 0.09) * 1.6 + wobble(t, RETURNS, 5, 6) * 4
            } 0)`,
            'light-a': working && t % 0.4 < 0.2 ? 0.25 : 1,
            'light-b': working && t % 0.4 > 0.2 ? 0.25 : 1,
            falling: say`translate(128 ${Math.min(
                12 + drops ** 2 * 240,
                84
            )})rotate(${Math.min(drops * 60, 0) + (drops > 0.54 ? 6 : 0)})`,
            'falling-seen': t < 6.2 ? 1 : ease((t - 10.2) / 0.6),
            flying: say`translate(${up[0]} ${up[1]})rotate(${
                6 - flight * 366
            })`,
            'flying-seen': t < 6.2 ? 0 : gone,
        };
    },
};
