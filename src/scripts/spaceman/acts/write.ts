// The list of scripts: he is working on another one. Types it, has a look at it, and puts it on the pile with the others.
import { ease, keys, limb, say, wave, wobble, type Act } from '../rig';

const LINES = 5;
const LINE = 0.95; // seconds to type one
const PULLS = LINES * LINE + 0.1; // when he starts pulling it out
const OUT = PULLS + 0.18; // and when he has it
const LANDS = OUT + 3.2;

export const write: Act = {
    length: 10,
    still: 6.6,
    pose: t => {
        const typing = ease(t / 0.2) * ease((PULLS - 0.05 - t) / 0.15);
        const line = Math.min(Math.floor(t / LINE), LINES - 1);
        const along = Math.min(t - line * LINE, LINE);
        // Moves along with every letter, and at the end of the line back to where it started
        const back = ease((along - LINE * 0.78) / (LINE * 0.2));
        const carriage =
            typing *
            (15 - 30 * Math.min(along / (LINE * 0.78), 1) * (1 - back));
        const tap = (phase: number) =>
            typing * (1 - back) * Math.max(wave(t, 0.21, phase), 0) * 9;
        const up = 14 + (line + back) * 11 + 24 * ease((t - PULLS) / 0.18);

        // Where the page is once he has it: up, over to the side, and then down onto the pile
        const [px, py, turn, flat] = keys(
            t,
            [OUT, 0, -17, 0, 1],
            [OUT + 0.35, -20, -62, -6, 1],
            [OUT + 0.8, -96, -42, -7, 1],
            [OUT + 2.3, -96, -42, -4, 1],
            [OUT + 2.6, -112, -74, 8, 0.8],
            [LANDS, -134, 77, 0, 0.07]
        );
        // He turns it around on the way, so that it can be read
        const around = Math.cos(Math.PI * ease((t - OUT - 0.25) / 0.5));
        // In front of everything for as long as he is doing something with it
        const front = t >= PULLS && t < OUT + 3 ? 1 : 0;
        const [hx, hy, elbow] = keys(
            t,
            [0, -40, 30, 1],
            [PULLS - 0.3, -40, 30, 1],
            [PULLS, -4, -36, -0.6],
            [OUT, -4, -60, -0.5],
            [OUT + 0.35, -30, -56, -0.4],
            [OUT + 0.8, -84, -4, -1],
            [OUT + 2.3, -84, -4, -1],
            [OUT + 2.6, -100, -34, -1],
            [OUT + 3.4, -58, 12, -0.7],
            [9.7, -40, 30, 1]
        );
        // Puts a new one in with the other hand
        const [rx, ry] = keys(
            t,
            [OUT + 2.7, 40, 30],
            [OUT + 3.3, 72, 40],
            [OUT + 3.7, 72, 34],
            [OUT + 4, 72, 42],
            [OUT + 4.3, 72, 34],
            [9.8, 40, 30]
        );
        const loaded = ease((t - OUT - 3.3) / 1);
        const nod = wobble(t, OUT + 1.3, 1.6, 2.2) * 7;
        const [look, tilt] = keys(
            t,
            [0, 0, 5],
            [OUT - 0.1, 0, 5],
            [OUT + 0.7, -4, -13],
            [OUT + 2.2, -4, -13],
            [LANDS, -2, -8],
            [9.4, 0, 5]
        );
        const written = Array.from({ length: LINES }, (_, i) => [
            `line-${i}-seen`,
            around < 0 ? 1 : 0,
        ]);
        return {
            him: say`translate(0 ${wave(t, 3.333) * 1.4})`,
            head: say`translate(${look} ${typing * 2 + nod * 0.4})rotate(${
                tilt + nod + typing * wave(t, 0.42) * 1.5
            } 0 -20)`,
            ...limb('left', [-30, -2], [hx, hy + tap(0)], elbow, 82),
            ...limb('right', [30, -2], [rx, ry + tap(0.5)], -1, 82),
            carriage: say`translate(${carriage} 0)`,
            sheet: say`translate(0 ${t < OUT ? 34 - up : 34 - 14 * loaded})`,
            'sheet-seen': t < OUT || loaded > 0 ? 1 : 0,
            page: say`translate(${px} ${py})rotate(${turn})scale(${around} ${flat})`,
            'page-seen': t >= OUT && t < LANDS ? 1 : 0,
            'front-seen': front,
            'behind-seen': 1 - front,
            typewriter: say`translate(0 ${typing * wave(t, 0.105) * 0.7 + wobble(t, OUT, 6, 9) * 2})`,
            pile: say`translate(-134 ${84 + wobble(t, LANDS, 3, 7) * 2.5})`,
            ...Object.fromEntries(written),
        };
    },
};
