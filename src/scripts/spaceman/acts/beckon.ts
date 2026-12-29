// "Start now!": he comes up from behind the button and waves whoever is reading this in.
import { ease, keys, limb, say, wave, wobble, type Act } from '../rig';

export const beckon: Act = {
    length: 6,
    still: 0.55,
    pose: (t, since) => {
        const up = ease(since / 0.7);
        const hidden = (1 - up) * 190 - wobble(since, 0.6, 1.4, 4) * 12;
        // come here, come here, come here. in there!
        const [x, y, elbow] = keys(
            t,
            [0, 90, -70, 1],
            [0.3, 90, -70, 1],
            [0.6, 52, -36, 1],
            [0.8, 90, -70, 1],
            [1.1, 52, -36, 1],
            [1.3, 90, -70, 1],
            [1.6, 52, -36, 1],
            [1.9, 90, -70, 1],
            [2.3, 88, -10, 0],
            [2.7, 66, 30, -1],
            [2.9, 68, 14, -1],
            [3.1, 66, 32, -1],
            [3.3, 68, 14, -1],
            [3.5, 66, 32, -1],
            [4.3, 66, 32, -1],
            [4.7, 88, -10, 0],
            [5.1, 90, -70, 1]
        );
        const [turn, lean] = keys(
            t,
            [0, 8, 4],
            [1.9, 8, 4],
            [2.6, 14, 7],
            [4.2, 14, 7],
            [5, 8, 4]
        );
        return {
            him: say`translate(0 ${hidden + wave(t, 3) * 2})rotate(${lean} 0 60)`,
            head: say`rotate(${turn - 8 + wave(t, 1.5) * 3} 0 -20)`,
            ...limb('left', [-30, 0], [-50, 50], 1),
            ...limb('right', [31, -2], [x, y], elbow, 100),
        };
    },
};
