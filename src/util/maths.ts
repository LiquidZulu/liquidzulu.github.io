// Draws the maths while the site is being built, so that nobody has to download the program that does it.
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { STATE } from 'mathjax-full/js/core/MathItem.js';
import { SerializedMmlVisitor } from 'mathjax-full/js/core/MmlTree/SerializedMmlVisitor.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const tex = mathjax.document('', {
    InputJax: new TeX({
        // That one has to measure what it draws, which it cannot do here
        packages: AllPackages.filter(name => name !== 'bussproofs'),
    }),
    OutputJax: new SVG({ fontCache: 'none' }),
});
const visitor = new SerializedMmlVisitor();

// Browsers only know the letters themselves, not that they are supposed to be 𝔻ouble struck
const doubleStruck = (letter: string) =>
    ({ C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' })[letter] ??
    String.fromCodePoint(0x1d538 + letter.charCodeAt(0) - 65);

export const mathML = (source: string, display: boolean) =>
    visitor
        .visitTree(tex.convert(source, { display, end: STATE.CONVERT }))
        .replace(' xmlns="http://www.w3.org/1998/Math/MathML"', '')
        .replace(/ data-[\w-]+="[^"]*"/g, '')
        .replace(
            /<mi mathvariant="double-struck">([A-Z])<\/mi>/g,
            (_: string, letter: string) =>
                `<mi mathvariant="normal">${doubleStruck(letter)}</mi>`
        )
        .replace(/>\s+</g, '><');

// The wiki has it in MathJax's own letters. Everything in there is measured in the height of an x, so it fits in with whatever font is around it.
export const drawing = (source: string, display: boolean) =>
    adaptor
        .outerHTML(tex.convert(source, { display }))
        .replace('<svg ', '<svg aria-hidden="true" ')
        .replace(/ data-[\w-]+="[^"]*"/g, '')
        .replace(
            '</mjx-container>',
            () =>
                `<mjx-assistive-mml>${mathML(source, display)}</mjx-assistive-mml></mjx-container>`
        );

// The same as MathJax looks for, `\$` is how to write an actual dollar
const MATHS =
    /\\\$|\$\$((?:\\[^]|[^$\\])+)\$\$|\$((?:\\[^]|[^$\\])+)\$|\\\(([^]+?)\\\)/g;

export const maths = (text: string, draw = mathML) => {
    const nodes: any[] = [];
    let end = 0;
    const plain = (value: string) => {
        const last = nodes[nodes.length - 1];
        if (last?.type === 'text') last.value += value;
        else if (value) nodes.push({ type: 'text', value });
    };
    for (const match of text.matchAll(MATHS)) {
        plain(text.slice(end, match.index));
        end = match.index! + match[0].length;
        const [, display, inline, bracketed] = match;
        const source = display ?? inline ?? bracketed;
        if (source === undefined) plain('$');
        else
            nodes.push({
                type: 'raw',
                value: draw(source, display !== undefined),
            });
    }
    plain(text.slice(end));
    return nodes;
};
