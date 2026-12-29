// Where the ribbon goes: the knots that are declared on the page, the curve through them, and a grid to look it up from.

export interface Knot {
    x: number;
    y: number;
    width: number;
    split: number;
    dither: number;
}

export interface Point extends Knot {
    along: number;
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// The path is worked out once per layout, on a grid this many px apart.
export const CELL = 16;
export const MARGIN = 4;
const STEP = 24; // px between points on the path

// A Hermite spline through every knot. It leaves each one heading halfway between the way it came and the way it is going, and as fast as the gap is long, which keeps the bends round however unevenly the knots are spaced.
export const spline = (knots: Knot[]): Point[] => {
    const points: Point[] = [];
    const towards = (a: Knot, b: Knot) => {
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    };
    const heading = knots.map((knot, i) => {
        const next = knots[i + 1] && towards(knot, knots[i + 1]);
        const came = knots[i - 1] ? towards(knots[i - 1], knot) : next;
        const { x: bx, y: by } = next ?? came;
        const length = Math.hypot(came.x + bx, came.y + by) || 1;
        return { x: (came.x + bx) / length, y: (came.y + by) / length };
    });
    let along = 0;
    for (let i = 0; i < knots.length - 1; i++) {
        const [a, b] = [knots[i], knots[i + 1]];
        const speed = Math.hypot(b.x - a.x, b.y - a.y);
        const last = i === knots.length - 2 ? 1 : 0;
        const steps = Math.ceil(speed / STEP) || 1;
        for (let step = 0; step < steps + last; step++) {
            const u = step / steps;
            const ease = u * u * (3 - 2 * u);
            const leave = u * (1 - u) * (1 - u) * speed;
            const arrive = u * u * (u - 1) * speed;
            const axis = (k: 'x' | 'y') =>
                lerp(a[k], b[k], ease) +
                leave * heading[i][k] +
                arrive * heading[i + 1][k];
            const x = axis('x');
            const y = axis('y');
            const before = points[points.length - 1];
            if (before) along += Math.hypot(x - before.x, y - before.y);
            points.push({
                x,
                y,
                along,
                width: lerp(a.width, b.width, ease),
                split: lerp(a.split, b.split, ease),
                dither: lerp(a.dither, b.dither, ease),
            });
        }
    }
    return points;
};

// For every point on the grid near the ribbon: how far across it is, how far along, and what the ribbon is doing there. Points it never gets close to are put infinitely far along, where nothing is drawn.
export const plot = (points: Point[], cols: number, rows: number) => {
    const field = new Float32Array(cols * rows * 4);
    const nearest = new Float32Array(cols * rows).fill(Infinity);
    for (let i = 0; i < field.length; i += 4) field[i + 1] = 1e4;

    const grid = (v: number) => v / CELL + MARGIN;
    for (let n = 1; n < points.length; n++) {
        const a = points[n - 1];
        const b = points[n];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length2 = dx * dx + dy * dy || 1;
        const reach = Math.max(a.width, b.width) * 0.9 + CELL * 2;
        const top = Math.max(0, Math.ceil(grid(Math.min(a.y, b.y) - reach)));
        const bottom = Math.min(
            rows - 1,
            Math.floor(grid(Math.max(a.y, b.y) + reach))
        );
        const left = Math.max(0, Math.ceil(grid(Math.min(a.x, b.x) - reach)));
        const right = Math.min(
            cols - 1,
            Math.floor(grid(Math.max(a.x, b.x) + reach))
        );
        for (let row = top; row <= bottom; row++) {
            const py = (row - MARGIN) * CELL - a.y;
            for (let col = left; col <= right; col++) {
                const px = (col - MARGIN) * CELL - a.x;
                let u = (px * dx + py * dy) / length2;
                u = u < 0 ? 0 : u > 1 ? 1 : u;
                const ex = px - u * dx;
                const ey = py - u * dy;
                const distance = ex * ex + ey * ey;
                const at = row * cols + col;
                if (distance >= nearest[at]) continue;
                nearest[at] = distance;
                const side = dy * px - dx * py < 0 ? -1 : 1;
                field[at * 4] =
                    (side * Math.sqrt(distance)) / lerp(a.width, b.width, u) +
                    0.55;
                field[at * 4 + 1] = lerp(a.along, b.along, u) / 1000;
                field[at * 4 + 2] = lerp(a.split, b.split, u);
                field[at * 4 + 3] = lerp(a.dither, b.dither, u);
            }
        }
    }
    return field;
};

// How much of the ribbon has to be drawn before all of what can be seen of it is there, up to where it first goes out of view. Its middle can be long gone while the rest of its width is still in a corner, so this looks at all of that. The numbers are for how the shader fades it in.
export const covers = (
    points: Point[],
    width: number,
    height: number,
    unit: number
) => {
    let drawn = 0;
    for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        const length = b.along - a.along || 1;
        const across = {
            x: ((b.y - a.y) / length) * b.width,
            y: ((a.x - b.x) / length) * b.width,
        };
        let visible = false;
        for (let t = 0; t <= 1; t += 0.05) {
            const x = b.x + across.x * (t - 0.55);
            const y = b.y + across.y * (t - 0.55);
            if (x < 0 || x > width || y < 0 || y > height) continue;
            visible = true;
            drawn = Math.max(drawn, b.along + unit * 0.3 * (1.3 + t * 0.7));
        }
        if (drawn && !visible) break;
    }
    return drawn;
};

const NARROW = 1024;

// What the page has to say about the ribbon. Everything is in px from the top left of the page.
export const survey = (page: HTMLElement) => {
    const width = page.clientWidth;
    const origin = page.getBoundingClientRect();
    // Past 16:9 the page gets wider but there is no more room for the bends.
    const unit = Math.min(width, innerHeight * 1.8);

    const within = (el: Element) => {
        const box = el.getBoundingClientRect();
        const [x, y] = [box.left - origin.left, box.top - origin.top];
        return { x, y, w: box.width, h: box.height };
    };
    const declared = (el: Element, name: string) =>
        (width < NARROW && el.getAttribute(`${name}-sm`)) ||
        el.getAttribute(name)!;

    const knots: Knot[] = [...page.querySelectorAll('[data-ribbon]')].flatMap(
        el => {
            const box = within(el);
            return declared(el, 'data-ribbon')
                .split(',')
                .map(knot => {
                    const [x, y, size, split, dither] = knot
                        .trim()
                        .split(/\s+/)
                        .map(Number);
                    return {
                        x: x * width,
                        y: box.y + y * box.h,
                        width: size * unit,
                        split,
                        dither,
                    };
                });
        }
    );

    const button = page.querySelector('[data-ribbon-star]');
    let star: { x: number; y: number; size: number } | undefined;
    if (button) {
        const { x, y, w, h } = within(button);
        const size = Math.min(w * 0.54, width * 0.3);
        star = { x: x + w / 2, y: y + h / 2, size };
        knots.push({ ...star, width: 6, split: 0, dither: 0 });
    }

    return { width, unit, star, points: spline(knots), within, declared };
};
