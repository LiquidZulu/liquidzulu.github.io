// The renderer behind Spectrum.astro, see there for how the path is declared.
import { CELL, covers, MARGIN, plot, survey } from './path';
import { FRAGMENT, VERTEX } from './shader';
import { stargazer } from './stars';
import { palette } from './palette';

interface Scene {
    width: number;
    height: number;
    unit: number;
    length: number;
    enters: number; // how far along it is when it comes onto the page
    covers: number; // and when all that the first screen shows of it is there
    field: Float32Array;
    cols: number;
    rows: number;
    star?: { x: number; y: number; size: number };
    face?: { x: number; y: number; size: number; turn: number };
    arrow?: { x: number; y: number; scale: number };
}

// The canvas is taller than the screen by this much on either side, and only moves once you have scrolled through it. In between it scrolls natively with the page, so the ribbon can never lag behind the text.
const OVERSCAN = 192;
// Has to give a whole number of buffer pixels at every render scale, otherwise the grain shimmers when the canvas moves.
const SNAP = 32;

// How long the ribbon takes to draw itself across the first screen, and then the rest of the page, in ms.
const INTRO = 1400;
const REST = 1000;

// Buffer px per css px. It starts at the first that the screen can show, and moves down if the GPU cannot keep up.
const SCALES = [1.5, 1, 0.75, 0.5];

const compile = (gl: WebGL2RenderingContext) => {
    const program = gl.createProgram()!;
    for (const [type, source] of [
        [gl.VERTEX_SHADER, VERTEX],
        [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return program;
};

// Asking the GPU anything while it is still busy freezes the page until it answers. A fence can be checked without asking, so wait for that first.
const compiled = async (gl: WebGL2RenderingContext, program: WebGLProgram) => {
    const frame = () => new Promise(requestAnimationFrame);
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    while (
        fence &&
        !gl.isContextLost() &&
        gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED
    )
        await frame();
    while (
        parallel &&
        !gl.isContextLost() &&
        !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)
    )
        await frame();
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) return true;
    if (!gl.isContextLost()) console.error(gl.getProgramInfoLog(program));
    return false;
};

// Starting WebGL can hold up the browser, and what somebody came here for is the text, so that goes first.
const painted = () =>
    new Promise<void>(resolve => {
        const observer = new PerformanceObserver(() => {
            observer.disconnect();
            resolve();
        });
        observer.observe({ type: 'paint', buffered: true });
        setTimeout(resolve, 1500);
    });

export const startSpectrum = (
    canvas: HTMLCanvasElement,
    sky: HTMLCanvasElement,
    frame: HTMLElement,
    face: HTMLImageElement
): (() => void) => {
    const page = frame.parentElement!;
    const arrow = page.querySelector<HTMLElement>('[data-ribbon-arrow]');
    const link = arrow?.closest('a');
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const stars = stargazer(sky);

    let gl: WebGL2RenderingContext;
    let uniforms: Record<string, WebGLUniformLocation | null> = {};
    let scene: Scene;

    let raf = 0;
    let seen = false; // whether any of it is on the screen
    let ready = false;
    let stopped = false;
    let lost = false; // there is no ribbon to draw until the browser gives it back
    let dirty = true;
    let last = -Infinity;
    let clock = 0;
    let top = -1;
    let height = 0; // of the canvas
    // How far into drawing itself in it is, in ms. Nobody wants to wait for a drawing they have already scrolled past.
    let intro = still.matches || scrollY > innerHeight / 2 ? Infinity : 0;
    let previous = NaN;
    let age = 300; // of the stars, in ms. Some of them are out from the start.

    let hovered = false;
    let hover = 0;
    let flow = 0;

    // Everything that depends on where things are on the page
    const measure = () => {
        const { width, unit, star, points, within, declared } = survey(page);
        const height = page.scrollHeight;
        const cols = Math.ceil(width / CELL) + MARGIN * 2 + 1;
        const rows = Math.ceil(height / CELL) + MARGIN * 2 + 1;
        const { along: length } = points[points.length - 1];
        const field = plot(points, cols, rows);
        const enters =
            points.find(p => p.x < width + p.width * 0.2)?.along ?? 0;
        scene = {
            width,
            height,
            unit,
            length,
            enters,
            covers: covers(points, width, innerHeight, unit),
            field,
            cols,
            rows,
            star,
        };

        const faced = page.querySelector('[data-ribbon-face]');
        if (faced) {
            const box = within(faced);
            const [x, y, size, turn] = declared(faced, 'data-ribbon-face')
                .split(/\s+/)
                .map(Number);
            scene.face = {
                x: x * width,
                y: box.y + y * box.h,
                size: size * width,
                turn: (turn * Math.PI) / 180,
            };
        }

        if (arrow) {
            const { x, y, w, h } = within(arrow);
            scene.arrow = { x: x + w / 2, y: y + h / 2, scale: h / 176 };
        }
    };

    // How much of the ribbon there is by now. It slows down a little on its way across the first screen, and then speeds up from there to finish the rest out of sight. There can be no sudden change of speed in between, that would show.
    const drawn = () => {
        if (intro === Infinity) return intro;
        const { enters, covers, length } = scene;
        const first = covers - enters;
        const rest = Math.max(length - covers, 0);
        const done = Math.min(intro / INTRO, 1);
        const after = Math.max(intro - INTRO, 0);
        return (
            enters +
            first * done * (1.3 - 0.3 * done) +
            ((first * 0.7) / INTRO) * after +
            rest * (after / REST) ** 2
        );
    };

    const texture = (unit: number, wrapped = false) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
            gl.texParameteri(
                gl.TEXTURE_2D,
                wrap,
                wrapped ? gl.REPEAT : gl.CLAMP_TO_EDGE
            );
        for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
            gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
    };

    const uploadFace = () => {
        const { TEXTURE_2D, RGBA, UNSIGNED_BYTE } = gl;
        gl.activeTexture(gl.TEXTURE0);
        gl.texImage2D(TEXTURE_2D, 0, RGBA, RGBA, UNSIGNED_BYTE, face);
        dirty = true;
    };

    let quality = SCALES.indexOf(devicePixelRatio > 1 ? 1.5 : 1);

    const resize = () => {
        const scale = SCALES[quality];
        height = Math.min(
            Math.ceil((innerHeight + OVERSCAN * 2) / SNAP) * SNAP,
            scene.height
        );
        canvas.width = Math.round(scene.width * scale);
        canvas.height = Math.round(height * scale);
        canvas.style.width = `${scene.width}px`;
        canvas.style.height = `${height}px`;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(uniforms.uSize, scene.width, height);
        gl.uniform1f(uniforms.uScale, scale);
        top = -1;
        dirty = true;
    };

    const upload = () => {
        const { star, face, field, cols, rows } = scene;
        const { TEXTURE_2D, RGBA16F, RGBA, FLOAT } = gl;
        gl.activeTexture(gl.TEXTURE1);
        gl.texImage2D(
            TEXTURE_2D,
            0,
            RGBA16F,
            cols,
            rows,
            0,
            RGBA,
            FLOAT,
            field
        );
        gl.uniform1f(uniforms.uLength, scene.length);
        gl.uniform1f(uniforms.uUnit, scene.unit);
        gl.uniform3f(
            uniforms.uStar,
            star?.x ?? 0,
            star?.y ?? 0,
            star?.size ?? 0
        );
        gl.uniform4f(
            uniforms.uFace,
            face?.x ?? 0,
            face?.y ?? 0,
            face?.size ?? 1e-6,
            face?.turn ?? 0
        );
        resize();
    };

    const setup = async () => {
        ready = false;
        const program = compile(gl);
        if (!(await compiled(gl, program)) || stopped) return;
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([-1, -1, 3, -1, -1, 3]),
            gl.STATIC_DRAW
        );
        const corner = gl.getAttribLocation(program, 'corner');
        gl.enableVertexAttribArray(corner);
        gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
        uniforms = {};
        const { ACTIVE_UNIFORMS } = gl;
        const active = gl.getProgramParameter(program, ACTIVE_UNIFORMS);
        for (let i = 0; i < active; i++) {
            const { name } = gl.getActiveUniform(program, i)!;
            uniforms[name.replace('[0]', '')] = gl.getUniformLocation(
                program,
                name
            );
        }
        for (const unit of [0, 1, 2]) texture(unit);
        const { TEXTURE_2D, RGBA, R8, RED, UNSIGNED_BYTE } = gl;
        gl.texImage2D(
            TEXTURE_2D,
            0,
            RGBA,
            256,
            1,
            0,
            RGBA,
            UNSIGNED_BYTE,
            palette()
        );
        texture(3, true);
        gl.texImage2D(
            TEXTURE_2D,
            0,
            R8,
            256,
            256,
            0,
            RED,
            UNSIGNED_BYTE,
            crypto.getRandomValues(new Uint8Array(65536))
        );
        gl.uniform1i(uniforms.uFaceMap, 0);
        gl.uniform1i(uniforms.uPath, 1);
        gl.uniform1i(uniforms.uPalette, 2);
        gl.uniform1i(uniforms.uNoise, 3);
        if (face.complete) uploadFace();
        else face.addEventListener('load', uploadFace, { once: true });
        upload();
        ready = true;
    };

    let scrolled = -Infinity; // when that last happened
    const scrolling = () => (scrolled = performance.now());
    addEventListener('scroll', scrolling, { passive: true });

    let started = false;
    const start = async () => {
        started = true;
        await painted();
        // Same for anybody who is on their way down to it, that waits until they stop to read
        while (performance.now() - scrolled < 200)
            await new Promise(requestAnimationFrame);
        removeEventListener('scroll', scrolling);
        // No browser shows anything new while it is starting WebGL, so the stars have to be on the screen before that
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        if (stopped) return;
        const context = canvas.getContext('webgl2', {
            alpha: false,
            antialias: false,
            powerPreference: 'low-power',
        });
        if (context) {
            gl = context;
            await setup();
        } else {
            // There is not going to be a ribbon, but the stars can go all the way down
            lost = true;
            cancelAnimationFrame(raf);
            stars(scene.width, 0, innerHeight, 0, Infinity);
            frame.style.background = `url(${sky.toDataURL()})`;
            sky.hidden = true;
        }
    };

    const reveal = () => {
        canvas.classList.add('ready');
        arrow?.classList.add('lit');
        setTimeout(() => (sky.hidden = true), 500);
    };

    // Frames that the GPU has not got to yet pile up and take the rest of the page down with them, so there is only ever one on the way. If they keep taking longer than a frame then there is less to draw from then on.
    let pending: WebGLSync | null = null;
    let sent = 0;
    let turns = 0;
    let late = 0;
    let settled = 0;
    const busy = (now: number) => {
        if (!pending) return false;
        turns++;
        if (gl.getSyncParameter(pending, gl.SYNC_STATUS) !== gl.SIGNALED)
            return now - sent < 1000;
        gl.deleteSync(pending);
        pending = null;
        const slow = turns > 1 && now - sent > 24 ? 1 : 0;
        late += (slow - late) * 0.08;
        if (++settled > 20 && late > 0.5 && quality < SCALES.length - 1) {
            quality++;
            settled = late = 0;
            resize();
        }
        return false;
    };

    const anchor = () => {
        const scroll = -page.getBoundingClientRect().top;
        const limit = scene.height - height;
        const covered =
            top >= 0 &&
            (scroll >= top + SNAP || top === 0) &&
            (scroll + innerHeight <= top + height - SNAP || top >= limit);
        if (covered) return;
        const next = Math.max(
            0,
            Math.min(
                Math.floor((scroll - OVERSCAN) / SNAP) * SNAP,
                Math.floor(limit / SNAP) * SNAP
            )
        );
        if (next !== top) {
            top = next;
            canvas.style.transform = `translateY(${top}px)`;
            gl.uniform1f(uniforms.uTop, top);
            dirty = true;
        }
    };

    const draw = (now: number) => {
        raf = seen ? requestAnimationFrame(draw) : 0;
        const passed = Math.min(now - previous, 40) || 0;
        previous = now;
        const seconds = still.matches
            ? 0
            : Math.min(now - last, 100) / 1000 || 0;

        if (!ready) {
            if (still.matches && last > 0) return;
            clock += seconds;
            last = now;
            age += still.matches ? Infinity : passed;
            const from = Math.round(-page.getBoundingClientRect().top);
            stars(scene.width, Math.max(0, from), innerHeight, clock, age);
            return;
        }

        // Dropped frames make it take longer, that looks better than jumping ahead
        intro += passed;
        if (busy(now)) return;
        anchor();
        const drawing = intro < INTRO + REST;

        // After that it moves slowly enough that 30fps looks the same as 60.
        const wait = drawing ? 12 : 32;
        if (!dirty && (now - last < wait || (still.matches && !drawing)))
            return;
        clock += seconds;
        last = now;
        dirty = false;

        gl.uniform1f(uniforms.uTime, clock);
        gl.uniform1f(uniforms.uDrawn, Math.min(drawn(), 1e6));
        if (scene.arrow) {
            const { x, y, scale } = scene.arrow;
            hover += ((hovered ? 1 : 0) - hover) * Math.min(seconds * 9, 1);
            flow += seconds * (0.8 + hover * 2.4);
            gl.uniform4f(uniforms.uArrow, x, y, scale, flow);
            gl.uniform1f(uniforms.uHover, hover);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        pending = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        sent = now;
        turns = 0;
        if (!canvas.classList.contains('ready')) reveal();
    };

    const layout = () => {
        measure();
        if (ready) upload();
    };

    measure();

    // Costs nothing while everything it is on has been scrolled past, and is not even started if it never comes close to the screen
    const watcher = new IntersectionObserver(entries => {
        seen = entries[entries.length - 1].isIntersecting;
        if (seen && !raf && !lost) raf = requestAnimationFrame(draw);
    });
    watcher.observe(frame);
    const ahead = new IntersectionObserver(
        entries => {
            if (entries.some(e => e.isIntersecting) && !started) start();
        },
        { rootMargin: '-1px 0px 200%' }
    );
    ahead.observe(frame);

    let measured = page.clientWidth + page.scrollHeight;
    const observer = new ResizeObserver(() => {
        const now = page.clientWidth + page.scrollHeight;
        if (now !== measured) layout();
        measured = now;
    });
    observer.observe(page);

    const lose = (e: Event) => {
        e.preventDefault();
        lost = true;
        ready = false;
        pending = null;
        cancelAnimationFrame(raf);
        arrow?.classList.remove('lit');
    };
    const restore = async () => {
        await setup();
        lost = false;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(draw);
        arrow?.classList.add('lit');
    };
    const point = (e: Event) => {
        hovered = e.type === 'pointerenter' || e.type === 'focus';
    };
    addEventListener('resize', layout);
    canvas.addEventListener('webglcontextlost', lose);
    canvas.addEventListener('webglcontextrestored', restore);
    for (const type of ['pointerenter', 'pointerleave', 'focus', 'blur'])
        link?.addEventListener(type, point);

    return () => {
        stopped = true;
        cancelAnimationFrame(raf);
        observer.disconnect();
        watcher.disconnect();
        ahead.disconnect();
        removeEventListener('scroll', scrolling);
        removeEventListener('resize', layout);
        canvas.removeEventListener('webglcontextlost', lose);
        canvas.removeEventListener('webglcontextrestored', restore);
        for (const type of ['pointerenter', 'pointerleave', 'focus', 'blur'])
            link?.removeEventListener(type, point);
    };
};
