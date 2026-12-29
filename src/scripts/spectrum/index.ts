// The renderer behind Spectrum.astro, see there for how the path is declared.
import { CELL, MARGIN, plot, spline, type Knot, type Point } from './path';
import { FRAGMENT, VERTEX } from './shader';
import { sketcher, type Scene } from './sketch';
import { palette } from './palette';

const NARROW = 1024;

// The canvas is taller than the screen by this much on either side, and only moves once you have scrolled through it. In between it scrolls natively with the page, so the ribbon can never lag behind the text.
const OVERSCAN = 192;
// Has to give a whole number of buffer pixels at every render scale, otherwise the grain shimmers when the canvas moves.
const SNAP = 32;

// How long the ribbon takes to draw itself across the first screen, in ms.
const INTRO = 1300;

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
    rough: HTMLCanvasElement,
    frame: HTMLElement,
    face: HTMLImageElement
): (() => void) => {
    const page = frame.parentElement!;
    const arrow = page.querySelector<HTMLElement>('[data-ribbon-arrow]');
    const link = arrow?.closest('a');
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const sketch = sketcher(rough, face);

    let gl: WebGL2RenderingContext;
    let uniforms: Record<string, WebGLUniformLocation | null> = {};
    let scene: Scene;
    let points: Point[];

    let raf = 0;
    let ready = false;
    let stopped = false;
    let dirty = true;
    let last = -Infinity;
    let clock = 0;
    let top = -1;
    let height = 0; // of the canvas
    // How far into drawing itself in it is, in ms. Nobody wants to wait for a drawing they have already scrolled past.
    let intro = still.matches || scrollY > innerHeight / 2 ? Infinity : 0;
    let previous = NaN;

    let hovered = false;
    let hover = 0;
    let flow = 0;

    const declared = (el: Element, name: string) =>
        (page.clientWidth < NARROW && el.getAttribute(`${name}-sm`)) ||
        el.getAttribute(name)!;

    // Everything that depends on where things are on the page
    const measure = () => {
        const width = page.clientWidth;
        const origin = page.getBoundingClientRect();
        // Past 16:9 the page gets wider but there is no more room for the bends.
        const unit = Math.min(width, innerHeight * 1.8);
        const within = (el: Element) => {
            const box = el.getBoundingClientRect();
            const [x, y] = [box.left - origin.left, box.top - origin.top];
            return { x, y, w: box.width, h: box.height };
        };

        const knots: Knot[] = [
            ...page.querySelectorAll('[data-ribbon]'),
        ].flatMap(el => {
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
        });

        scene = { width, height: page.scrollHeight, unit } as Scene;

        const star = page.querySelector('[data-ribbon-star]');
        if (star) {
            const { x, y, w, h } = within(star);
            const size = Math.min(w * 0.54, width * 0.3);
            scene.star = { x: x + w / 2, y: y + h / 2, size };
            knots.push({ ...scene.star, width: 6, split: 0, dither: 0 });
        }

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

        points = spline(knots);
        scene.cols = Math.ceil(width / CELL) + MARGIN * 2 + 1;
        scene.rows = Math.ceil(scene.height / CELL) + MARGIN * 2 + 1;
        scene.field = plot(points, scene.cols, scene.rows);
        scene.length = points[points.length - 1].along;
        scene.firstScreen =
            points.find(p => p.x < 0 || p.y > innerHeight)?.along ??
            scene.length;
    };

    // How much of the ribbon there is by now. Eases to the edge of the first screen, then finishes the rest out of sight.
    const drawn = () => {
        const done = intro / INTRO;
        const { firstScreen, length } = scene;
        return done < 1
            ? firstScreen * 1.35 * (1 - (1 - done) ** 2.2)
            : firstScreen * 1.35 + (done - 1) * length * 1.5;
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

    const start = async () => {
        await painted();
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
            cancelAnimationFrame(raf);
            unassisted = true;
            sketch(scene, 0, scene.height, 4, 0, Infinity);
        }
    };
    let unassisted = false;

    // Swap the sketch for the real thing. They are in the same place, so it only looks like it is coming into focus.
    const reveal = () => {
        canvas.classList.add('ready');
        arrow?.classList.add('lit');
        setTimeout(() => (rough.hidden = true), 500);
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
        raf = requestAnimationFrame(draw);
        // No browser shows anything new while it is starting WebGL. Waiting for it looks better than jumping ahead.
        intro += Math.min(now - previous, 40) || 0;
        previous = now;
        const seconds = still.matches
            ? 0
            : Math.min(now - last, 100) / 1000 || 0;

        if (!ready) {
            if (still.matches && last > 0) return;
            clock += seconds;
            last = now;
            const from = Math.max(0, scrollY);
            sketch(scene, from, innerHeight * 1.15, 3, clock, drawn());
            return;
        }

        if (busy(now)) return;
        anchor();
        const drawing = intro < INTRO * 2;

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
        if (unassisted) sketch(scene, 0, scene.height, 4, 0, Infinity);
    };

    measure();
    raf = requestAnimationFrame(draw);
    start();

    let measured = page.clientWidth + page.scrollHeight;
    const observer = new ResizeObserver(() => {
        const now = page.clientWidth + page.scrollHeight;
        if (now !== measured) layout();
        measured = now;
    });
    observer.observe(page);

    const lost = (e: Event) => {
        e.preventDefault();
        ready = false;
        pending = null;
        cancelAnimationFrame(raf);
        arrow?.classList.remove('lit');
    };
    const restored = async () => {
        await setup();
        raf = requestAnimationFrame(draw);
        arrow?.classList.add('lit');
    };
    const point = (e: Event) => {
        hovered = e.type === 'pointerenter' || e.type === 'focus';
    };
    addEventListener('resize', layout);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    for (const type of ['pointerenter', 'pointerleave', 'focus', 'blur'])
        link?.addEventListener(type, point);

    return () => {
        stopped = true;
        cancelAnimationFrame(raf);
        observer.disconnect();
        removeEventListener('resize', layout);
        canvas.removeEventListener('webglcontextlost', lost);
        canvas.removeEventListener('webglcontextrestored', restored);
        for (const type of ['pointerenter', 'pointerleave', 'focus', 'blur'])
            link?.removeEventListener(type, point);
    };
};
