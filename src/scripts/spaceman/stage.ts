// Runs the acts, but only the ones that can be seen
import type { Act } from './rig';
import * as acts from './acts';

const still = matchMedia('(prefers-reduced-motion: reduce)');

interface Running {
    act: Act;
    parts: { el: Element; name: string; now?: string }[];
    since: number;
    link: Element | null;
}

const running = new Map<Element, Running>();
const resting = new Map<Element, Running>();
let raf = 0;
let last = 0;

const frame = (now: number) => {
    raf = running.size ? requestAnimationFrame(frame) : 0;
    const passed = Math.min(now - last, 50) / 1000;
    last = now;
    for (const it of running.values()) {
        // Being about to click on it is something to get excited about
        it.since += passed * (it.link?.matches(':hover, :focus') ? 1.7 : 1);
        const pose = it.act.pose(it.since % it.act.length, it.since);
        for (const part of it.parts) {
            const value = pose[part.name];
            const opaque = typeof value === 'number';
            const to = opaque ? value.toFixed(2) : value;
            // Most of him is keeping still most of the time
            if (to === part.now) continue;
            part.now = to;
            part.el.setAttribute(
                opaque ? 'opacity' : to[0] === 'M' ? 'd' : 'transform',
                to
            );
        }
    }
};

const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
        const [from, to] = isIntersecting
            ? [resting, running]
            : [running, resting];
        const it = from.get(target);
        if (!it) continue;
        from.delete(target);
        to.set(target, it);
    }
    if (running.size && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
    }
});

if (!still.matches)
    for (const el of document.querySelectorAll<HTMLElement>('[data-act]')) {
        resting.set(el, {
            act: acts[el.dataset.act as keyof typeof acts],
            parts: [...el.querySelectorAll<HTMLElement>('[data-part]')].map(
                part => ({ el: part, name: part.dataset.part! })
            ),
            since: 0,
            link: el.closest('a'),
        });
        observer.observe(el);
    }

// The first time that the GPU has to draw one of these takes it a few frames, which is noticeable in the middle of scrolling. So have it do that beforehand, while nothing much is happening, where it cannot be seen.
const rehearse = async (el: HTMLElement) => {
    const { top } = el.getBoundingClientRect();
    if (top < innerHeight) return;
    el.style.translate = `0 ${-top}px`;
    el.style.opacity = '0.004';
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    el.style.translate = el.style.opacity = '';
};

setTimeout(async () => {
    if (scrollY > 0) return;
    for (const el of document.querySelectorAll<HTMLElement>('[data-act]'))
        await rehearse(el);
}, 2500);
