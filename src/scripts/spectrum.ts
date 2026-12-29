// The renderer behind Spectrum.astro, see there for how the path is declared.

const NARROW = 1024;

// The path is worked out once per layout, on a grid this many px apart, and the shader looks it up from there.
const CELL = 16;
const MARGIN = 4;
const STEP = 24; // px between points on the path

// The canvas is taller than the screen by this much on either side, and only moves once you have scrolled through it. In between it scrolls natively with the page, so the ribbon can never lag behind the text.
const OVERSCAN = 192;
// Has to give a whole number of buffer pixels at every render scale, otherwise the grain shimmers when the canvas moves.
const SNAP = 32;

const VERTEX = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;

out vec4 colour;

uniform vec2 uSize;               // canvas, in css px
uniform float uTop;               // where the canvas sits on the page
uniform float uScale;             // buffer px per css px
uniform float uTime;
uniform sampler2D uPath;          // across, along, split, dither
uniform float uLength;
uniform vec3 uStar;               // x, y, size
uniform vec4 uFace;               // x, y, size, rotation
uniform sampler2D uFaceMap;
uniform sampler2D uPalette;
uniform float uUnit;               // what the ribbon's width is measured against
uniform float uDrawn;              // how much of the path has been drawn so far

const vec3 VOID = vec3(.0235, .0196, .0392);

float hash(uvec2 p) {
    p = 1103515245u * ((p >> 1u) ^ p.yx);
    uint h = 1103515245u * (p.x ^ (p.y >> 3u));
    return float(h) / 4294967295.;
}

float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    uvec2 u = uvec2(ivec2(i) + 32768);
    return mix(
        mix(hash(u), hash(u + uvec2(1, 0)), f.x),
        mix(hash(u + uvec2(0, 1)), hash(u + uvec2(1, 1)), f.x),
        f.y
    );
}

vec3 spectrum(float t) {
    return texture(uPalette, vec2(t * 255. / 256. + .5 / 256., .5)).rgb;
}

// Where the light is cut off it runs through the whole spectrum again, backwards and in a hurry.
vec3 fringe(vec3 col, float t, float w) {
    float f = (t - 1.) / w;
    col = mix(col, vec3(.949, .949, .235), smoothstep(-.35, .15, f));
    col = mix(col, vec3(1., .52, .08), smoothstep(.15, .4, f));
    col = mix(col, vec3(.976, .16, .2), smoothstep(.4, .68, f));
    return mix(col, VOID, smoothstep(.68, 1.05, f));
}

const vec3 STRANDS[4] = vec3[4](
    vec3(.98, .23, .12),
    vec3(.99, .76, .08),
    vec3(1., .66, .58),
    vec3(.13, .66, .90)
);

vec4 path(vec2 p, float wave) {
    // the slow sway
    vec2 q = p * wave;
    p += uUnit * .013 * vec2(
        sin(q.y * .0031 + uTime * .17) + .5 * sin(q.y * .0071 - uTime * .12),
        sin(q.x * .0035 - uTime * .14) + .5 * sin(q.x * .0083 + uTime * .1)
    );
    vec2 grid = vec2(textureSize(uPath, 0));
    return texture(uPath, (p / ${CELL}. + ${MARGIN}. + .5) / grid);
}

void main() {
    vec2 frag = vec2(gl_FragCoord.x, uSize.y * uScale - gl_FragCoord.y);
    vec2 p = frag / uScale;
    p.y += uTop;
    uvec2 cell = uvec2(frag.x, floor(frag.y + uTop * uScale));
    float grain = hash(cell) - .5;

    // Bigger screens get longer waves rather than more of them.
    float wave = 1280. / max(uUnit, 1280.);
    vec4 at = path(p, wave);
    float t = at.x, along = at.y * 1000., split = at.z, dither = at.w;
    float flow = along * wave;

    // Colour drifts along the ribbon, so it is moving even where it is straight.
    float drift = noise(vec2(flow * .0026 - uTime * .09, uTime * .05)) - .5;
    t += drift * .16 * smoothstep(1.05, .3, t);

    // The face from the logo bends the light as it goes past.
    vec2 fp = (p - uFace.xy) / uFace.z;
    float cr = cos(uFace.w), sr = sin(uFace.w);
    fp = mat2(cr, -sr, sr, cr) * fp + .5;
    float face = 0.;
    if (fp == clamp(fp, 0., 1.)) face = texture(uFaceMap, fp).r;
    float inside = smoothstep(.0, .25, t) * smoothstep(1.02, .9, t);
    t -= face * .26 * inside;

    // Grain scatters the colour rather than sitting on top of it.
    float scatter = mix(.15, .02, smoothstep(.55, 1., t));
    float tg = t + grain * scatter;

    float rim = .045 + .05 * noise(vec2(flow * .006, 7.));
    vec3 col = fringe(spectrum(tg), tg, rim);

    // Halftone: flat inks, and dots that swell from one into the next.
    vec2 dots = p * 6.28318 / 11.;
    float screen = .5 + .25 * (cos(dots.x + dots.y) + cos(dots.x - dots.y));
    float inks = 7.;
    float td = floor(t * inks + screen) / inks;
    vec3 printed = fringe(spectrum(td), t, rim);
    col = mix(col, printed, dither);

    // Fractions: the spectrum comes apart into strands.
    float lane = clamp(t, 0., .9999) * 4.;
    int li = int(lane);
    float lf = fract(lane) + grain * .16;
    float strand = smoothstep(.02, .34, lf) * smoothstep(.86, .70, lf);
    strand *= step(0., t) * step(t, 1.);
    vec3 fraction = STRANDS[li] * strand;
    fraction += vec3(1., .9, .75) * strand * .35 * smoothstep(.45, .7, lf);
    col = mix(col, VOID + fraction, split);

    // Hairline scratches that follow the ribbon.
    float body = smoothstep(.12, .4, t) * smoothstep(1.02, .92, t);
    float hair = noise(vec2(t * 90., flow * .0045));
    hair *= noise(vec2(t * 23., flow * .011));
    col += vec3(1., .93, .8) * smoothstep(.62, .95, hair) * body * .55;

    // The path stops at the star.
    col = mix(VOID, col, smoothstep(uLength - 2., uLength - 50., along));

    // Drawing itself in: red arrives first and blue last, scattered like the grain.
    float arrived = (uDrawn - along) / (uUnit * .3) - clamp(t, 0., 1.) * .7;
    col = mix(VOID, col, smoothstep(0., 1., arrived + grain * .6));

    // The star.
    if (uStar.z > 0.) {
        vec2 s = abs(p - uStar.xy) / uStar.z;
        float pulse = 1. + .06 * sin(uTime * .8);
        float glow = exp(-3.4 * (s.x + s.y) / pulse) * 1.5;
        glow += .55 * exp(-14. * dot(s, s));
        vec2 h = vec2(s.x - 1.5, s.y) * vec2(3.4, 17.);
        vec2 v = vec2(s.x, s.y - .88) * vec2(17., 5.4);
        float arms = exp(-dot(h, h)) + exp(-dot(v, v));
        float heat = max(glow + arms * .5 + grain * .11, 0.);
        vec3 fire = vec3(.93, .11, .03) * smoothstep(.02, .6, heat);
        fire = mix(fire, vec3(1., .45, .03), smoothstep(.5, .95, heat));
        fire = mix(fire, vec3(1., .93, .25), smoothstep(.95, 1.5, heat));
        col = max(col, VOID + fire);
    }

    // Dust, only where it is dark enough to see it.
    vec2 sky = p / 74.;
    uvec2 sc = uvec2(ivec2(floor(sky)) + 512);
    float seed = hash(sc);
    if (seed > .62) {
        vec2 spot = .15 + .7 * vec2(hash(sc + 91u), hash(sc + 173u));
        float d = length((fract(sky) - spot) * 74.);
        float twinkle = .65 + .35 * sin(uTime * (.3 + seed) + seed * 40.);
        float lum = dot(col, vec3(.3, .6, .1));
        float size = mix(.55, 1.25, pow(hash(sc + 37u), 4.));
        col += vec3(.9, .92, 1.) * smoothstep(size + .6, size - .4, d)
            * twinkle * mix(.25, .85, hash(sc + 11u)) * smoothstep(.2, .04, lum);
    }

    // Keeps the black from banding.
    col += grain * .016;
    colour = vec4(col, 1.);
}`;

interface Knot {
    x: number;
    y: number;
    width: number;
    split: number;
    dither: number;
}

interface Point extends Knot {
    along: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// A Hermite spline through every knot. It leaves each one heading halfway between the way it came and the way it is going, and as fast as the gap is long, which keeps the bends round however unevenly the knots are spaced.
const spline = (knots: Knot[]): Point[] => {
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
const plot = (points: Point[], cols: number, rows: number) => {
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

const palette = () => {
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

// Starting WebGL can hold up the browser for a few hundred ms, and what somebody came here for is the text, so that goes first.
const painted = () =>
    new Promise<void>(resolve => {
        const observer = new PerformanceObserver(() => {
            observer.disconnect();
            resolve();
        });
        observer.observe({ type: 'paint', buffered: true });
        setTimeout(resolve, 1500);
    });

// How long the ribbon takes to draw itself across the first screen, in ms.
const INTRO = 1300;

export const startSpectrum = (
    canvas: HTMLCanvasElement,
    frame: HTMLElement,
    face: HTMLImageElement
): (() => void) => {
    const page = frame.parentElement!;
    let gl: WebGL2RenderingContext;

    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let uniforms: Record<string, WebGLUniformLocation | null> = {};

    let raf = 0;
    let ready = false;
    let stopped = false;
    let dirty = true;
    let last = -Infinity;
    let clock = 0;
    let top = -1;
    let width = 0;
    let height = 0;
    let scale = 1;
    let length = 0;
    let firstScreen = 0;
    // Nobody wants to wait for a drawing they have already scrolled past.
    let began = still.matches || scrollY > innerHeight / 2 ? -Infinity : NaN;

    const texture = (unit: number) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
            gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
        for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
            gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
    };

    const uploadFace = () => {
        const { TEXTURE_2D, RGBA, UNSIGNED_BYTE } = gl;
        gl.activeTexture(gl.TEXTURE0);
        gl.texImage2D(TEXTURE_2D, 0, RGBA, RGBA, UNSIGNED_BYTE, face);
        dirty = true;
    };

    const uploadPath = (knots: Knot[]) => {
        const points = spline(knots);
        const cols = Math.ceil(width / CELL) + MARGIN * 2 + 1;
        const rows = Math.ceil(page.scrollHeight / CELL) + MARGIN * 2 + 1;
        gl.activeTexture(gl.TEXTURE1);
        gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA16F,
            cols,
            rows,
            0,
            gl.RGBA,
            gl.FLOAT,
            plot(points, cols, rows)
        );
        length = points[points.length - 1].along;
        firstScreen =
            points.find(p => p.x < 0 || p.y > innerHeight)?.along ?? length;
        gl.uniform1f(uniforms.uLength, length);
    };

    const start = async () => {
        await painted();
        if (stopped) return;
        const context = canvas.getContext('webgl2', {
            alpha: false,
            antialias: false,
            powerPreference: 'low-power',
        });
        if (!context) {
            frame.classList.add('fallback');
            return;
        }
        gl = context;
        await setup();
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
        uniforms = Object.fromEntries(
            [
                'uSize',
                'uTop',
                'uScale',
                'uTime',
                'uPath',
                'uLength',
                'uStar',
                'uFace',
                'uFaceMap',
                'uPalette',
                'uUnit',
                'uDrawn',
            ].map(name => [name, gl.getUniformLocation(program, name)])
        );
        for (const unit of [0, 1, 2]) texture(unit);
        gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            256,
            1,
            0,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            palette()
        );
        gl.uniform1i(uniforms.uFaceMap, 0);
        gl.uniform1i(uniforms.uPath, 1);
        gl.uniform1i(uniforms.uPalette, 2);
        if (face.complete) uploadFace();
        else face.addEventListener('load', uploadFace, { once: true });
        ready = true;
        layout();
        raf = requestAnimationFrame(draw);
    };

    const declared = (el: Element, name: string) =>
        (width < NARROW && el.getAttribute(`${name}-sm`)) ||
        el.getAttribute(name)!;

    const readKnots = (origin: DOMRect, unit: number): Knot[] =>
        [...page.querySelectorAll('[data-ribbon]')].flatMap(el => {
            const box = el.getBoundingClientRect();
            return declared(el, 'data-ribbon')
                .split(',')
                .map(knot => {
                    const [x, y, size, split, dither] = knot
                        .trim()
                        .split(/\s+/)
                        .map(Number);
                    return {
                        x: x * width,
                        y: box.top - origin.top + y * box.height,
                        width: size * unit,
                        split,
                        dither,
                    };
                });
        });

    const layout = () => {
        if (!ready) return;
        width = page.clientWidth;
        height = Math.min(
            Math.ceil((innerHeight + OVERSCAN * 2) / SNAP) * SNAP,
            page.scrollHeight
        );
        scale = devicePixelRatio > 1 ? 1.5 : 1;
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(uniforms.uSize, width, height);
        gl.uniform1f(uniforms.uScale, scale);

        const origin = page.getBoundingClientRect();
        // Past 16:9 the page gets wider but there is no more room for the bends.
        const unit = Math.min(width, innerHeight * 1.8);
        gl.uniform1f(uniforms.uUnit, unit);
        const knots = readKnots(origin, unit);

        const star = page.querySelector('[data-ribbon-star]');
        if (star) {
            const box = star.getBoundingClientRect();
            const x = box.left + box.width / 2 - origin.left;
            const y = box.top + box.height / 2 - origin.top;
            knots.push({ x, y, width: 6, split: 0, dither: 0 });
            gl.uniform3f(
                uniforms.uStar,
                x,
                y,
                Math.min(box.width * 0.54, width * 0.3)
            );
        } else {
            gl.uniform3f(uniforms.uStar, 0, 0, 0);
        }

        uploadPath(knots);

        const faced = page.querySelector('[data-ribbon-face]');
        if (faced) {
            const box = faced.getBoundingClientRect();
            const [x, y, size, turn] = declared(faced, 'data-ribbon-face')
                .split(/\s+/)
                .map(Number);
            gl.uniform4f(
                uniforms.uFace,
                x * width,
                box.top - origin.top + y * box.height,
                size * width,
                (turn * Math.PI) / 180
            );
        } else {
            gl.uniform4f(uniforms.uFace, 0, 0, 1e-6, 0);
        }
        top = -1;
        dirty = true;
    };

    const draw = (now: number) => {
        raf = requestAnimationFrame(draw);

        const scroll = -page.getBoundingClientRect().top;
        const limit = page.scrollHeight - height;
        if (
            top < 0 ||
            (scroll < top + SNAP && top > 0) ||
            (scroll + innerHeight > top + height - SNAP && top < limit)
        ) {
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
        }

        if (Number.isNaN(began)) began = now;
        const intro = (now - began) / INTRO;
        const drawing = intro < 2;

        // The movement is slow enough that 30fps looks the same as 60.
        if (!dirty && !drawing && (still.matches || now - last < 32)) return;
        if (!still.matches) clock += Math.min(now - last, 100) / 1000 || 0;
        last = now;
        dirty = false;
        gl.uniform1f(uniforms.uTime, clock);
        // Eases to the edge of the first screen, then finishes the rest out of sight.
        gl.uniform1f(
            uniforms.uDrawn,
            intro < 1
                ? firstScreen * 1.35 * (1 - (1 - intro) ** 2.2)
                : firstScreen * 1.35 + (intro - 1) * length * 1.5
        );
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    start();

    const observer = new ResizeObserver(layout);
    observer.observe(page);
    const lost = (e: Event) => {
        e.preventDefault();
        cancelAnimationFrame(raf);
    };
    const restored = () => setup();
    addEventListener('resize', layout);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);

    return () => {
        stopped = true;
        cancelAnimationFrame(raf);
        observer.disconnect();
        removeEventListener('resize', layout);
        canvas.removeEventListener('webglcontextlost', lost);
        canvas.removeEventListener('webglcontextrestored', restored);
    };
};
