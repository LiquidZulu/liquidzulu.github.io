// What the spaceman can do with himself. An act is a loop, and its pose is where every part of the drawing is at a given time. The parts are the elements with that name as their `data-part`.
//
// Used both for the drawing that is in the page and for moving it, see Act.astro and stage.ts.

// Path data, a transform, or if it is a number how opaque it is
export type Pose = Record<string, string | number>;

export interface Act {
    length: number; // seconds until it starts over
    still: number; // the moment to show when it is not moving
    // `since` is how long he has been at it in total, for making an entrance
    pose: (t: number, since: number) => Pose;
}

const round = (n: number) => Math.round(n * 100) / 100;

// Fills in the numbers of a path or transform
export const say = (strings: TemplateStringsArray, ...values: number[]) =>
    strings.reduce((all, s, i) => `${all}${round(values[i - 1])}${s}`);

export const ease = (u: number) => {
    const v = Math.min(Math.max(u, 0), 1);
    return v * v * (3 - 2 * v);
};

export const wave = (t: number, period: number, phase = 0) =>
    Math.sin((t / period + phase) * Math.PI * 2);

// Keyframes, each one is `[time, ...values]`. Slows down into every one of them.
export const keys = (t: number, ...frames: number[][]) => {
    const next = frames.findIndex(([at]) => at > t);
    if (next === 0) return frames[0].slice(1);
    if (next < 0) return frames[frames.length - 1].slice(1);
    const [from, ...a] = frames[next - 1];
    const [to, ...b] = frames[next];
    const u = ease((t - from) / (to - from));
    return a.map((v, i) => v + (b[i] - v) * u);
};

// Something that has just been hit, and calms down again
export const wobble = (t: number, at: number, speed = 4, calm = 3) =>
    t < at
        ? 0
        : Math.sin((t - at) * speed * Math.PI * 2) * Math.exp((at - t) * calm);

// An arm or a leg between two points. It is always as long, so the closer they are the more it bends. `side` is which way: from 1 to -1, and straight at 0. The end is the glove or the boot.
export const limb = (
    name: string,
    [x0, y0]: number[],
    [x1, y1]: number[],
    side: number,
    length = 80,
    end = 7
): Pose => {
    const [dx, dy] = [x1 - x0, y1 - y0];
    const distance = Math.hypot(dx, dy) || 1;
    const bend =
        (side * 1.4 * Math.sqrt(Math.max(length ** 2 - distance ** 2, 0))) /
        2 /
        distance;
    const [cx, cy] = [x0 + dx / 2 - dy * bend, y0 + dy / 2 + dx * bend];
    const along = end / (Math.hypot(x1 - cx, y1 - cy) || 1);
    return {
        [name]: say`M${x0} ${y0}Q${cx} ${cy} ${x1} ${y1}`,
        [`${name}-end`]: say`M${x1} ${y1}l${(x1 - cx) * along} ${
            (y1 - cy) * along
        }`,
    };
};
