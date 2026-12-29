// Flies the spaceship down through the gap between the first two bends of the ribbon as the page is scrolled, and back up again.
import { lerp, survey, type Point } from '../spectrum/path';

interface Spot {
    x: number;
    y: number;
    along: number;
}

// The side of the ribbon that the light is cut off at, which is the one that faces the gap both times
const edge = (points: Point[], i: number) => {
    const [a, b] = [points[Math.max(i - 1, 0)], points[i + 1] ?? points[i]];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const [nx, ny] = [(b.y - a.y) / length, (a.x - b.x) / length];
    const { x, y, width } = points[i];
    return { x: x + nx * width * 0.5, y: y + ny * width * 0.5, nx, ny };
};

// Halfway between the ribbon coming down and going back, but never far from the first
const route = (page: HTMLElement, size: number) => {
    const { points, width, unit } = survey(page);
    const out = points.findIndex(p => p.x < -size);
    if (out < 0) return;
    const down = points.slice(0, out + 1).map((_, i) => edge(points, i));
    const back = points
        .map((_, i) => i)
        .filter(i => i > out && points[i].y < points[out].y + innerHeight * 1.5)
        .map(i => edge(points, i));

    const middle = down
        .map(({ x, y, nx, ny }) => {
            const gap = Math.min(
                ...back.map(b => Math.hypot(b.x - x, b.y - y))
            );
            const clear = Math.min(gap / 2, unit * 0.125 + size * 0.2);
            return { x: x + nx * clear, y: y + ny * clear };
        })
        .filter(({ x }) => x < width + size * 1.5);

    // Whatever corners that has are not for flying around
    let along = 0;
    return middle.map((_, i): Spot => {
        const near = middle.slice(Math.max(i - 6, 0), i + 7);
        const mean = (k: 'x' | 'y') =>
            near.reduce((sum, p) => sum + p[k], 0) / near.length;
        const spot = { x: mean('x'), y: mean('y'), along: 0 };
        if (i) {
            const last = middle[i - 1];
            along += Math.hypot(middle[i].x - last.x, middle[i].y - last.y);
        }
        return { ...spot, along };
    });
};

export const fly = (ship: HTMLElement, page: HTMLElement) => {
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const [hull, flame] = ['hull', 'flame'].map(
        part => ship.querySelector(`[data-part="${part}"]`)!
    );
    let path: Spot[] = [];
    let at = 0; // px along it
    let speed = 0;
    let facing = 1; // -1 when he is on his way back up
    let turned = 1;
    let time = 0;
    let last = 0;
    let raf = 0;

    const target = () => {
        const end = path[path.length - 1];
        // Comes in once there is some of the gap to see, and has gone before the text that is after it
        const from = Math.max(
            path[0].y - innerHeight * 0.75,
            innerHeight * 0.08
        );
        const to = Math.max(
            end.y - innerHeight * 0.42,
            from + innerHeight * 0.5
        );
        const u = (scrollY - page.offsetTop - from) / (to - from);
        return Math.min(Math.max(u, 0), 1) * end.along;
    };

    const place = () => {
        let i = path.findIndex(p => p.along >= at);
        if (i < 1) i = i < 0 ? path.length - 1 : 1;
        const [a, b] = [path[i - 1], path[i]];
        const u = (at - a.along) / (b.along - a.along || 1);
        const { sin } = Math;
        const x = lerp(a.x, b.x, u);
        const y = lerp(a.y, b.y, u) + sin(time * 1.7) * 4;
        // Only as steep as it looks good
        const slope = Math.atan2(b.y - a.y, a.x - b.x) * 0.8;
        const tilt = -slope + sin(time * 1.1) * 0.03;
        ship.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${tilt}rad)`;
        hull.setAttribute('transform', `scale(${turned.toFixed(3)} 1)`);
        const thrust =
            0.45 +
            Math.min(Math.abs(speed) / 900, 1) * 0.9 +
            sin(time * 47) * 0.05 +
            sin(time * 31) * 0.05;
        flame.setAttribute('transform', `scale(${thrust.toFixed(3)} 1)`);
    };

    const frame = (now: number) => {
        const passed = Math.min(now - last, 50) / 1000;
        last = now;
        time += passed;
        const to = target();
        const { along: end } = path[path.length - 1];
        // Catches up with the scrolling, but he has a speed limit
        const wanted = Math.min(Math.max((to - at) * 3.2, -end), end);
        speed += (wanted - speed) * Math.min(passed * 6, 1);
        at = Math.min(Math.max(at + speed * passed, 0), end);
        if (Math.abs(speed) > 60) facing = Math.sign(speed);
        turned += (facing - turned) * Math.min(passed * 7, 1);
        place();
        // Out of the picture
        const gone = (at <= 1 && to <= 0) || (at >= end - 1 && to >= end);
        raf = gone ? 0 : requestAnimationFrame(frame);
        ship.classList.toggle('flying', !gone);
    };

    const go = () => {
        if (raf || still.matches || path.length < 2) return;
        const to = target();
        if (
            (at <= 1 && to <= 0) ||
            (at >= path[path.length - 1].along - 1 && to >= at)
        )
            return;
        last = performance.now();
        raf = requestAnimationFrame(frame);
    };

    const plan = () => {
        const done = at / (path[path.length - 1]?.along || 1);
        path = route(page, ship.offsetWidth) ?? [];
        if (path.length < 2) return;
        const { along: end } = path[path.length - 1];
        at = done * end;
        if (still.matches) {
            at = end * 0.4;
            place();
            ship.classList.add('flying');
        }
        go();
    };
    plan();
    // Nobody wants to watch him rush past what they have already scrolled by
    if (path.length > 1 && !still.matches) at = target();

    new ResizeObserver(plan).observe(page);
    addEventListener('scroll', go, { passive: true });
};
