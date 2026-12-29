import { lerp } from './path';

// The spectrum, from the edge that dissolves to the edge that cuts.
const PALETTE: [number, number, number, number][] = [
    [0, 6, 5, 10],
    [0.15, 92, 15, 33],
    [0.3, 249, 50, 63],
    [0.42, 255, 102, 43],
    [0.53, 255, 153, 15],
    [0.65, 242, 242, 60],
    [0.78, 74, 230, 159],
    [0.9, 13, 184, 209],
    [1, 15, 120, 230],
];

export const palette = () => {
    const pixels = new Uint8Array(256 * 4).fill(255);
    for (let i = 0, stop = 0; i < 256; i++) {
        const t = i / 255;
        while (t > PALETTE[stop + 1][0]) stop++;
        const [a, b] = [PALETTE[stop], PALETTE[stop + 1]];
        const u = (t - a[0]) / (b[0] - a[0]);
        const ease = u * u * (3 - 2 * u);
        for (let c = 0; c < 3; c++)
            pixels[i * 4 + c] = lerp(a[c + 1], b[c + 1], ease);
    }
    return pixels;
};
