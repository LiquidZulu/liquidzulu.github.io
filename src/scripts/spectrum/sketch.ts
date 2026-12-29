// The same ribbon without the GPU. Getting anything out of WebGL takes a few hundred ms however fast the machine is, and this can be on the screen in the first frame, so it draws the ribbon in until the shader takes over. When there is no WebGL at all it stays.
import { CELL, MARGIN, lerp } from './path';
import { palette } from './palette';

export interface Scene {
    width: number;
    height: number;
    unit: number;
    length: number;
    firstScreen: number;
    field: Float32Array;
    cols: number;
    rows: number;
    star?: { x: number; y: number; size: number };
    face?: { x: number; y: number; size: number; turn: number };
    arrow?: { x: number; y: number; scale: number };
}

const VOID = [6, 5, 10];
const RESOLUTION = 1024; // colours per ribbon width

const smooth = (a: number, b: number, x: number) => {
    const u = Math.min(Math.max((x - a) / (b - a), 0), 1);
    return u * u * (3 - 2 * u);
};

const blend = (a: number[], b: number[], u: number) =>
    a.map((v, i) => lerp(v, b[i], u));

// Everything the shader works out from how far across the ribbon it is, for both of the ways that the ribbon can look.
const inks = () => {
    const spectrum = palette();
    const strands = [
        [250, 59, 31],
        [252, 194, 20],
        [255, 168, 148],
        [33, 168, 230],
    ];
    const whole = new Float32Array(RESOLUTION * 1.125 * 3);
    const split = new Float32Array(whole.length);
    for (let i = 0; i < whole.length / 3; i++) {
        const t = i / RESOLUTION;
        const at = Math.min(Math.floor(t * 255), 255) * 4;
        const edge = (t - 1) / 0.07;
        let colour = [...spectrum.subarray(at, at + 3)];
        colour = blend(colour, [242, 242, 60], smooth(-0.35, 0.15, edge));
        colour = blend(colour, [255, 133, 20], smooth(0.15, 0.4, edge));
        colour = blend(colour, [249, 41, 51], smooth(0.4, 0.68, edge));
        whole.set(blend(colour, VOID, smooth(0.68, 1.05, edge)), i * 3);

        const lane = Math.min(t, 0.9999) * 4;
        const lit =
            t < 1
                ? smooth(0.02, 0.34, lane % 1) * smooth(0.86, 0.7, lane % 1)
                : 0;
        split.set(blend(VOID, strands[Math.floor(lane)], lit), i * 3);
    }
    return { whole, split };
};

const FACE = 64;
const features = (image: HTMLImageElement) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = FACE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0, FACE, FACE);
    return ctx.getImageData(0, 0, FACE, FACE).data;
};

export const sketcher = (
    canvas: HTMLCanvasElement,
    image: HTMLImageElement
) => {
    const ctx = canvas.getContext('2d', {
        alpha: false,
        willReadFrequently: true,
    })!;
    const { whole, split } = inks();
    const grain = Float32Array.from(
        { length: 8192 },
        () => Math.random() - 0.5
    );
    let mask: Uint8ClampedArray | undefined;
    let pixels: ImageData | undefined;

    // `size` is how many css px each of its pixels covers
    return (
        scene: Scene,
        top: number,
        height: number,
        size: number,
        time: number,
        drawn: number
    ) => {
        const { width, unit, field, cols, length, face } = scene;
        const w = Math.ceil(width / size);
        const h = Math.ceil(height / size);
        if (pixels?.width !== w || pixels.height !== h) {
            canvas.width = w;
            canvas.height = h;
            canvas.style.width = `${w * size}px`;
            canvas.style.height = `${h * size}px`;
            pixels = ctx.createImageData(w, h);
        }
        canvas.style.transform = `translateY(${top}px)`;
        if (face && image.complete) mask ??= features(image);

        const { data } = pixels;
        new Uint32Array(data.buffer).fill(0xff0a0506);

        const wave = 1280 / Math.max(unit, 1280);
        const sway = unit * 0.013;
        const across = Float32Array.from({ length: w }, (_, i) => {
            const x = (i + 0.5) * size * wave;
            return (
                sway *
                (Math.sin(x * 0.0035 - time * 0.14) +
                    0.5 * Math.sin(x * 0.0083 + time * 0.1))
            );
        });
        const cos = face ? Math.cos(face.turn) : 0;
        const sin = face ? Math.sin(face.turn) : 0;

        for (let j = 0, o = 0; j < h; j++) {
            const y = top + (j + 0.5) * size;
            const q = y * wave;
            const drift =
                sway *
                (Math.sin(q * 0.0031 + time * 0.17) +
                    0.5 * Math.sin(q * 0.0071 - time * 0.12));
            for (let i = 0; i < w; i++, o += 4) {
                const x = (i + 0.5) * size;
                const gx = (x + drift) / CELL + MARGIN;
                const gy = (y + across[i]) / CELL + MARGIN;
                const cx = gx | 0;
                const cy = gy | 0;
                const a = (cy * cols + cx) * 4;
                const b = a + cols * 4;
                // Nothing is drawn unless all four corners are near the ribbon
                if (
                    !(field[a + 1] < 1e3) ||
                    !(field[a + 5] < 1e3) ||
                    !(field[b + 1] < 1e3) ||
                    !(field[b + 5] < 1e3)
                )
                    continue;
                const u = gx - cx;
                const v = gy - cy;
                const [p, r, s, z] = [
                    (1 - u) * (1 - v),
                    u * (1 - v),
                    (1 - u) * v,
                    u * v,
                ];
                let t =
                    field[a] * p +
                    field[a + 4] * r +
                    field[b] * s +
                    field[b + 4] * z;
                if (t < -0.08 || t > 1.12) continue;
                const along =
                    (field[a + 1] * p +
                        field[a + 5] * r +
                        field[b + 1] * s +
                        field[b + 5] * z) *
                    1000;
                if (along > length) continue;
                const arrived =
                    (drawn - along) / (unit * 0.3) -
                    (t < 0 ? 0 : t > 1 ? 1 : t) * 0.7;
                const g = grain[(j * 1031 + i) & 8191];
                const lit = smooth(0, 1, arrived + g * 0.6);
                if (!lit) continue;

                if (mask) {
                    const fx = (x - face!.x) / face!.size;
                    const fy = (y - face!.y) / face!.size;
                    if (fx * fx + fy * fy < 0.5) {
                        const mx = cos * fx + sin * fy + 0.5;
                        const my = -sin * fx + cos * fy + 0.5;
                        if (mx > 0 && mx < 1 && my > 0 && my < 1)
                            t -=
                                (mask[
                                    (((my * FACE) | 0) * FACE +
                                        ((mx * FACE) | 0)) *
                                        4
                                ] /
                                    255) *
                                0.26 *
                                smooth(0, 0.25, t) *
                                smooth(1.02, 0.9, t);
                    }
                }

                const scatter = 0.15 - 0.13 * smooth(0.55, 1, t);
                const ink = ((t + g * scatter) * RESOLUTION) | 0;
                const c = (ink < 0 ? 0 : ink) * 3;
                if (c >= whole.length) continue;
                const apart = field[a + 2];
                for (let k = 0; k < 3; k++) {
                    const colour = apart
                        ? lerp(whole[c + k], split[c + k], apart)
                        : whole[c + k];
                    data[o + k] = VOID[k] + (colour - VOID[k]) * lit;
                }
            }
        }
        ctx.putImageData(pixels, 0, 0);
    };
};
