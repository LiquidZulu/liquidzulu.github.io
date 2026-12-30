// Starts WebGL. That and the shader are nearly all of the wait for the ribbon, and the GPU can get on with both while the rest of the page is still arriving, so Kindle.astro puts this in the middle of it. It goes in the page as text, which means that it cannot use anything from outside of the function.
export interface Fire {
    gl: WebGL2RenderingContext;
    program: WebGLProgram;
}

export type Hearth = HTMLCanvasElement & {
    kindle: () => Fire | null;
    fire: Promise<Fire | null>;
};

export const kindle = (canvas: Hearth, sources: string[]) => {
    canvas.kindle = () => {
        const gl = canvas.getContext('webgl2', {
            alpha: false,
            antialias: false,
            powerPreference: 'low-power',
            // Says no if there is no graphics card. Chrome does not always, so index.ts looks at that again.
            failIfMajorPerformanceCaveat: true,
        });
        if (!gl) return null;
        // Lets it be asked whether it is done yet. Some drivers take 200ms over this if there is a shader already.
        gl.getExtension('KHR_parallel_shader_compile');
        const program = gl.createProgram()!;
        sources.forEach((source, i) => {
            const shader = gl.createShader(
                i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER
            )!;
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            gl.attachShader(program, shader);
        });
        gl.linkProgram(program);
        gl.flush();
        return { gl, program };
    };

    const doc = document as Document & { prerendering?: boolean };
    const ready = async () => {
        // If this page is only being opened in the background then they are still looking at the one before it
        if (doc.prerendering)
            await new Promise(resolve =>
                doc.addEventListener('prerenderingchange', resolve)
            );
        // It holds up the whole browser for a moment, and what somebody came here for is the text, so that goes first
        await new Promise<void>(resolve => {
            const observer = new PerformanceObserver(() => {
                observer.disconnect();
                resolve();
            });
            observer.observe({ type: 'paint', buffered: true });
            setTimeout(resolve, 1500);
        });
        // And then the stars
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    };
    canvas.fire = ready().then(canvas.kindle);
};
