// The stars, without the GPU. Getting anything out of WebGL takes a few hundred ms however fast the machine is, so until then these come out one by one. They are worked out the same way as in the shader, so every one of them is where it is going to be, and the ribbon can draw itself in over them.
const CELL = 74; // px, at most one star in each
const M = 1103515245;

const hash = (x: number, y: number) => {
    const a = Math.imul(M, (x >>> 1) ^ y) >>> 0;
    const b = Math.imul(M, (y >>> 1) ^ x) >>> 0;
    return (Math.imul(M, a ^ (b >>> 3)) >>> 0) / 4294967295;
};

// All of the ones in a number of cells, at rest
export const starsIn = (cols: number, rows: number) => {
    const stars = [];
    for (let row = 0; row < rows; row++)
        for (let col = 0; col < cols; col++) {
            const of = (n: number) => hash(col + 512 + n, row + 512 + n);
            if (of(0) <= 0.5) continue;
            stars.push({
                x: (col + 0.15 + 0.7 * of(91)) * CELL,
                y: (row + 0.15 + 0.7 * of(173)) * CELL,
                r: 0.7 + 1.1 * of(37) ** 5,
                light: 0.65 * (0.35 + 0.65 * of(11)),
            });
        }
    return { stars, cell: CELL };
};

export const stargazer = (canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d', { alpha: false })!;

    // `top` is how far down the page the canvas is, `age` how long the stars have been coming out for in ms
    return (
        width: number,
        top: number,
        height: number,
        time: number,
        age: number
    ) => {
        const scale = devicePixelRatio > 1 ? 1.5 : 1;
        const w = Math.round(width * scale);
        const h = Math.round(height * scale);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
        }
        canvas.style.transform = `translateY(${top}px)`;
        ctx.setTransform(scale, 0, 0, scale, 0, -top * scale);
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#06050a';
        ctx.fillRect(0, top, width, height);
        ctx.fillStyle = '#e6ebff';

        for (let row = Math.floor(top / CELL); row * CELL < top + height; row++)
            for (let col = 0; col * CELL < width; col++) {
                const of = (n: number) => hash(col + 512 + n, row + 512 + n);
                const seed = of(0);
                if (seed <= 0.5) continue;
                const out = (age - of(59) * 500) / 700;
                if (out <= 0) continue;
                const twinkle =
                    0.65 + 0.35 * Math.sin(time * (0.3 + seed) + seed * 40);
                // Flares up first, and then settles down to what it is in the shader
                const flare = out < 1 ? Math.sin(Math.sqrt(out) * Math.PI) : 0;
                ctx.globalAlpha = Math.min(
                    Math.min(out * 3, 1) * twinkle * (0.35 + 0.65 * of(11)) +
                        flare * 0.7,
                    1
                );
                ctx.beginPath();
                ctx.arc(
                    (col + 0.15 + 0.7 * of(91)) * CELL,
                    (row + 0.15 + 0.7 * of(173)) * CELL,
                    0.7 + 1.1 * of(37) ** 5 + flare * 1.1,
                    0,
                    7
                );
                ctx.fill();
            }
    };
};
