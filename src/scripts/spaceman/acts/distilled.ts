// "Theres a solution!": the same pile of books goes into a still, and what comes out at the other end drips into one thin book that he can read lying back.
import { ease, keys, limb, say, wave, type Act, type Pose } from '../rig';

const DROP = 3; // seconds from one to the next
const FALLS = 2.3; // into it when it comes off

// The corners of the curves that it is made of
const PIPE = [
    [-108, -22],
    [-70, -40],
    [-78, -138],
    [-24, -138],
    [30, -138],
    [26, -110],
    [26, -74],
];
export const pipe = `M${PIPE[0]}C${PIPE.slice(1).join(' ')}`;

const along = (path: number[][], u: number) => {
    const at = Math.min(Math.floor(u * 2), 1);
    const v = u * 2 - at;
    const [a, b, c, d] = path.slice(at * 3, at * 3 + 4);
    return [0, 1].map(
        k =>
            a[k] * (1 - v) ** 3 +
            3 * b[k] * v * (1 - v) ** 2 +
            3 * c[k] * v * v * (1 - v) +
            d[k] * v ** 3
    );
};

export const distilled: Act = {
    length: 9,
    still: 5.75,
    pose: t => {
        const drop = t % DROP;
        const fallen = Math.max(drop - FALLS, 0);
        const lands = 0.42;
        const lit = drop < FALLS + lands ? Math.max(0, 0.5 - drop) * 2 : 1;
        const bob = wave(t, 9) * 5;
        const pose: Pose = {
            him: say`translate(88 ${26 + bob})rotate(${8 + wave(t, 9, 0.2) * 3})`,
            head: say`rotate(${-9 + wave(t, 4.5) * 4 - lit * 5} 0 -20)`,
            ...limb('left', [-30, -2], [-46, 34], 1, 66),
            ...limb('right', [28, -2], [34, -66], 1, 104, 4),
            rays: lit,
            drop: say`translate(26 ${-52 + fallen ** 2 * 380})`,
            'drop-seen': drop < FALLS + lands ? ease(drop / FALLS) : 0,
            flame: say`scale(${1 + wave(t, 0.3) * 0.05} ${
                1 + wave(t, 0.45) * 0.12 + wave(t, 0.18) * 0.06
            })`,
            flask: say`translate(${wave(t, 0.15) * 0.7} 0)`,
        };
        for (let i = 0; i < 3; i++) {
            const at = (t + i * DROP) % 9;
            const [y, turn] = keys(
                at,
                [0, -235, -30 + i * 25],
                [1.5, -128, 12 - i * 14],
                [2, -52, 6]
            );
            pose[`book-${i}`] = say`translate(-125 ${y})rotate(${turn})`;
            pose[`book-${i}-seen`] = at < 2 ? ease(at / 0.6) : 0;
        }
        // What comes off goes up through the pipe, one lump at a time
        for (let i = 0; i < 3; i++) {
            const [x, y] = along(PIPE, ((t / DROP + i / 3) % 1) ** 0.9);
            pose[`lump-${i}`] = say`translate(${x} ${y})`;
        }
        for (let i = 0; i < 5; i++) {
            const at = (t / 1.8 + i / 5) % 1;
            pose[`bubble-${i}`] = say`translate(${
                [-20, 14, -4, 24, -30][i] + wave(at, 0.7) * 3
            } ${36 - at * 32})`;
            pose[`bubble-${i}-seen`] = Math.min(at * 5, (1 - at) * 5, 1);
        }
        return pose;
    },
};
