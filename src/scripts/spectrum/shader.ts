import { CELL, MARGIN } from './path';

export const VERTEX = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0., 1.); }`;

export const FRAGMENT = `#version 300 es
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
uniform sampler2D uNoise;
uniform float uUnit;              // what the ribbon's width is measured against
uniform float uDrawn;             // how much of the path has been drawn so far
uniform vec4 uArrow;              // x, y, scale, how far the strands have flowed
uniform float uHover;

const vec3 VOID = vec3(.0235, .0196, .0392);
const vec3 LIGHT = vec3(.969, .953, .933);
const vec3 YELLOW = vec3(.949, .949, .235);

float hash(uvec2 p) {
    p = 1103515245u * ((p >> 1u) ^ p.yx);
    uint h = 1103515245u * (p.x ^ (p.y >> 3u));
    return float(h) / 4294967295.;
}

float noise(vec2 p) {
    vec2 i = floor(p), f = p - i;
    f = f * f * (3. - 2. * f);
    return texture(uNoise, (i + f + .5) / 256.).r;
}

vec3 spectrum(float t) {
    return texture(uPalette, vec2(t * 255. / 256. + .5 / 256., .5)).rgb;
}

// Where the light is cut off it runs through the whole spectrum again, backwards and in a hurry.
vec3 fringe(vec3 col, float t, float w) {
    float f = (t - 1.) / w;
    if (f < -.35) return col;
    col = mix(col, YELLOW, smoothstep(-.35, .15, f));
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

// One of the strands, where lf is how far across it.
vec3 fibre(int i, float lf) {
    float lit = smoothstep(.02, .34, lf) * smoothstep(.86, .70, lf);
    return STRANDS[i] * lit + vec3(1., .9, .75) * lit * .35 * smoothstep(.45, .7, lf);
}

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

float segment(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    return distance(p, a + ab * clamp(dot(p - a, ab) / dot(ab, ab), 0., 1.));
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
    vec3 col = VOID;

    if (along < uLength) {
        // Colour drifts along the ribbon, so it is moving even where it is straight.
        float drift = noise(vec2(flow * .0026 - uTime * .09, uTime * .05)) - .5;
        t += drift * .16 * smoothstep(1.05, .3, t);

        // The face from the logo bends the light as it goes past.
        vec2 fp = (p - uFace.xy) / uFace.z;
        if (dot(fp, fp) < .5) {
            float cr = cos(uFace.w), sr = sin(uFace.w);
            fp = mat2(cr, -sr, sr, cr) * fp + .5;
            if (fp == clamp(fp, 0., 1.))
                t -= texture(uFaceMap, fp).r * .26 * smoothstep(.0, .25, t) * smoothstep(1.02, .9, t);
        }

        // Grain scatters the colour rather than sitting on top of it.
        float scatter = mix(.15, .02, smoothstep(.55, 1., t));
        float tg = t + grain * scatter;

        float rim = .045 + .05 * noise(vec2(flow * .006, 7.));
        col = fringe(spectrum(tg), tg, rim);

        // Halftone: flat inks, and dots that swell from one into the next.
        if (dither > .004) {
            vec2 dots = p * 6.28318 / 11.;
            float screen = .5 + .25 * (cos(dots.x + dots.y) + cos(dots.x - dots.y));
            float inks = 7.;
            float td = floor(t * inks + screen) / inks;
            col = mix(col, fringe(spectrum(td), t, rim), dither);
        }

        // Fractions: the spectrum comes apart into strands.
        if (split > .004) {
            float lane = clamp(t, 0., .9999) * 4.;
            vec3 fraction = fibre(int(lane), fract(lane) + grain * .16);
            col = mix(col, VOID + fraction * step(0., t) * step(t, 1.), split);
        }

        // Hairline scratches that follow the ribbon.
        float body = smoothstep(.12, .4, t) * smoothstep(1.02, .92, t);
        if (body > 0.) {
            float hair = noise(vec2(t * 90., flow * .0045));
            hair *= noise(vec2(t * 23., flow * .011));
            col += vec3(1., .93, .8) * smoothstep(.62, .95, hair) * body * .55;
        }

        // The path stops at the star.
        col = mix(VOID, col, smoothstep(uLength - 2., uLength - 50., along));

        // Drawing itself in: red arrives first and blue last, scattered like the grain. If this changes then covers() in path.ts has to as well.
        float arrived = (uDrawn - along) / (uUnit * .3) - clamp(t, 0., 1.) * .7;
        col = mix(VOID, col, smoothstep(0., 1., arrived + grain * .6));
    }

    // The star.
    if (uStar.z > 0. && abs(p.y - uStar.y) < uStar.z * 4.) {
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
    if (seed > .5) {
        vec2 spot = .15 + .7 * vec2(hash(sc + 91u), hash(sc + 173u));
        float d = length((fract(sky) - spot) * 74.);
        if (d < 2.6) {
            float twinkle = .65 + .35 * sin(uTime * (.3 + seed) + seed * 40.);
            float lum = dot(col, vec3(.3, .6, .1));
            float size = mix(.6, 1.7, pow(hash(sc + 37u), 5.));
            col += vec3(.9, .92, 1.) * smoothstep(size + .6, size - .4, d)
                * twinkle * mix(.35, 1., hash(sc + 11u)) * smoothstep(.2, .04, lum);
        }
    }

    // The arrow is cut out of whatever is behind it, and the strands run outwards from it. The same shape is in ScrollArrow.astro.
    vec2 a = (p - uArrow.xy) / uArrow.z;
    if (uArrow.z > 0. && abs(a.x) < 110. && abs(a.y) < 130.) {
        a.y -= 4. * sin(uTime * 2.2);
        a.x = abs(a.x);
        float d = min(
            segment(a, vec2(0., -44.), vec2(0., 44.)),
            segment(a, vec2(27., 17.), vec2(0., 44.))
        );
        col = mix(VOID, col, smoothstep(34., 72., d));
        float lane = (43. - d) / 9.;
        if (lane > 0. && lane < 4.) {
            float moved = lane + uArrow.w;
            col += fibre(int(mod(moved, 4.)), fract(moved) + grain * .2)
                * smoothstep(0., .7, lane) * smoothstep(4., 3.75, lane);
        }
        vec3 core = mix(LIGHT, YELLOW, uHover);
        col = mix(core, col, smoothstep(6.2, 7.6, d + grain * 1.2));
    }

    // Keeps the black from banding.
    col += grain * .016;
    colour = vec4(col, 1.);
}`;

// Without the comments and the spaces
export const compact = (shader: string) => {
    const [version, ...lines] = shader.split('\n');
    const code = lines
        .map(line => line.replace(/\/\/.*/, '').trim())
        .join(' ')
        .replace(/\s+/g, ' ')
        .replace(/ ?([=+*/<>,;:?(){}&|^-]) ?/g, '$1');
    return `${version}\n${code}`;
};
