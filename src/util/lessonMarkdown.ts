// What the text of a lesson needs on top of plain markdown. All of this used to happen in the browser: now the maths does not have to be downloaded as a program that draws it, and nothing moves once it is on the screen.
import { existsSync } from 'node:fs';
import rehypeRaw from 'rehype-raw';
import sharp from 'sharp';
import { rehypeHeadingIds } from '@astrojs/markdown-remark';
import { visit, SKIP } from 'unist-util-visit';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { STATE } from 'mathjax-full/js/core/MathItem.js';
import { SerializedMmlVisitor } from 'mathjax-full/js/core/MmlTree/SerializedMmlVisitor.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';

RegisterHTMLHandler(liteAdaptor());
const tex = mathjax.document('', {
    // That one has to measure what it draws, which it cannot do here
    InputJax: new TeX({
        packages: AllPackages.filter(name => name !== 'bussproofs'),
    }),
});
const visitor = new SerializedMmlVisitor();

// Browsers only know the letters themselves, not that they are supposed to be 𝔻ouble struck
const doubleStruck = (letter: string) =>
    ({ C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' })[letter] ??
    String.fromCodePoint(0x1d538 + letter.charCodeAt(0) - 65);

const mathML = (source: string, display: boolean) =>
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

// The same as MathJax looks for, `\$` is how to write an actual dollar
const MATHS =
    /\\\$|\$\$((?:\\[^]|[^$\\])+)\$\$|\$((?:\\[^]|[^$\\])+)\$|\\\(([^]+?)\\\)/g;

const maths = (text: string) => {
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
                value: mathML(source, display !== undefined),
            });
    }
    plain(text.slice(end));
    return nodes;
};

const textOf = (node: any): string =>
    node.type === 'text'
        ? node.value
        : (node.children ?? []).map(textOf).join('');

const linkTo = (id: string) => ({
    type: 'element',
    tagName: 'a',
    properties: {
        className: ['link-here'],
        href: `#${id}`,
        ariaLabel: 'link to here',
    },
    children: [],
});

export const lessonMarkdown = () => async (ast: any, file: any) => {
    // The footnotes are written as HTML, which is still just text at this point
    const tree = rehypeRaw()(ast, file) as any;
    rehypeHeadingIds()(tree, file);

    const footnotes = new Map<string, string>();
    visit(tree, 'element', (p: any) => {
        if (p.tagName !== 'p') return;
        const [sup] = p.children;
        const id = sup?.children?.[0]?.properties?.id;
        if (sup?.tagName !== 'sup' || !/^fn\.\d+$/.test(id)) return;
        p.properties.className = ['footnote'];
        footnotes.set(id, textOf(p).replace(/^\d+/, '').trim());
    });

    const images: any[] = [];
    visit(tree, 'element', (node: any, _: any, parent: any) => {
        const { tagName, properties } = node;
        // Hovering over the number of a footnote shows what it says
        if (tagName === 'a' && /^fnr\.\d+$/.test(properties.id))
            properties.title = footnotes.get(
                properties.id.replace('fnr', 'fn')
            );
        if (/^h[1-4]$/.test(tagName)) node.children.push(linkTo(properties.id));
        if (
            tagName === 'p' &&
            properties.id &&
            !properties.className &&
            parent.tagName !== 'blockquote' &&
            textOf(node).length > 50
        )
            node.children.push(linkTo(properties.id));
        if (tagName === 'img') images.push(properties);
    });

    // With its size it has its place on the page before it is there
    for (const image of images) {
        Object.assign(image, { loading: 'lazy', decoding: 'async' });
        const path = `./public${image.src}`;
        if (!existsSync(path)) continue;
        const { width, height } = await sharp(path).metadata();
        Object.assign(image, { width, height });
    }

    visit(tree, (node: any, index: any, parent: any) => {
        if (['pre', 'code'].includes(node.tagName)) return SKIP;
        if (node.type !== 'text' || !/[$\\]/.test(node.value)) return;
        const nodes = maths(node.value);
        parent.children.splice(index, 1, ...nodes);
        return index + nodes.length;
    });

    return tree;
};
