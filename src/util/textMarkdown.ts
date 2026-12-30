// What the text of a lesson or a script needs on top of plain markdown. All of this used to happen in the browser: now the maths does not have to be downloaded as a program that draws it, and nothing moves once it is on the screen.
import { existsSync } from 'node:fs';
import rehypeRaw from 'rehype-raw';
import sharp from 'sharp';
import { rehypeHeadingIds } from '@astrojs/markdown-remark';
import { visit, SKIP } from 'unist-util-visit';
import { maths } from './maths';

const textOf = (node: any): string =>
    node.type === 'text'
        ? node.value
        : (node.children ?? []).map(textOf).join('');

// The same, for where there is no markup to raise the powers with
const raised = (node: any): string =>
    node.tagName === 'sup'
        ? textOf(node).replace(/\d/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+d])
        : node.children?.map(raised).join('') ?? node.value ?? '';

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

// Pictures with a space in their name are not pictures to markdown, it just prints them as they were written. So this has another look at any paragraph that is all picture.
const PICTURE =
    /^!\[([^\]]*)\]\((\/[^"'\n]+?\.(?:png|jpe?g|webp|gif))(?:\s+(["'])([^]*)\3)?\)$/;

export const spacedPictures = (ast: any, file: any) =>
    visit(ast, 'paragraph', (node: any) => {
        const { start, end } = node.position;
        const source = String(file.value).slice(start.offset, end.offset);
        const [, alt, path, , title = ''] = source.trim().match(PICTURE) ?? [];
        if (!path?.includes(' ')) return;
        const says = title.replaceAll('"', '&quot;');
        const value = `<img src="${encodeURI(path)}" alt="${alt}" title="${says}">`;
        node.children = [{ type: 'html', value }];
    });

export const textMarkdown = () => async (ast: any, file: any) => {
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
        const says = p.children.slice(1).map(raised).join('');
        footnotes.set(id, says.trim());
    });

    const images: any[] = [];
    const ids = new Map<string, number>();
    visit(tree, 'element', (node: any, _: any, parent: any) => {
        const { tagName, properties } = node;
        // Paragraphs can come out with the same id. The first keeps it, so links from elsewhere still work.
        if (tagName === 'p' && properties.id) {
            const n = (ids.get(properties.id) ?? 0) + 1;
            ids.set(properties.id, n);
            if (n > 1) properties.id += `-${n}`;
        }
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
        const path = `./public${decodeURI(image.src)}`;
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
