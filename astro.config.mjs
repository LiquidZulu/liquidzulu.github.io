import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import prefetch from '@astrojs/prefetch';
import icon from 'astro-icon';
import markdoc from '@astrojs/markdoc';
import remarkWikilink from '@portaljs/remark-wiki-link';
import { visit } from 'unist-util-visit';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { copyMotionCanvasDeps } from './src/integrations/motionCanvas.mjs';
import { selfContained } from './src/integrations/selfContained.mjs';
import { regexReplace } from './src/util/regexReplace';
import {
    unicodeArrows,
    fixObsidianDashes,
    obsidianMaths,
    obsidianWikilinks,
    paragraphLinks,
    obsidianReplaceEmptyTableRow,
} from './src/util/markdown-plugins';
import {
    wikilinksToHypertextLinks,
    wikilinksToMdLinks,
} from './src/util/wikilinks';
import { getSlug } from './src/util/getSlug';
import { spacedPictures, textMarkdown } from './src/util/textMarkdown';
import mdx from '@astrojs/mdx';
import { monadicDocs } from './src/content/monadic/_astro/index.mjs';
const files = await readdir('./src/content/brain');
const filesProc = files
    .filter(file => !file.startsWith('.'))
    .map(file => getSlug(file.split('.')[0]));
const isObsidian = file => file.path.match(/content\/brain/g) !== null; // | check_for_some_other_vault
// The lessons and the scripts. The rest has its own way of doing things.
const isText = file => !/content\/(brain|mcas|monadic|testimonials)\//.test(file.path);

// https://astro.build/config
export default defineConfig({
    site: 'https://liquidzulu.github.io',
    integrations: [
        tailwind(),
        prefetch(),
        icon(),
        markdoc(),
        copyMotionCanvasDeps(
            join(new URL(import.meta.url).pathname, '..', './animation/dist'),
            ['png']
        ),
        mdx(),
        monadicDocs(),
        selfContained(),
    ],
    vite: {
        build: {
            assetsInlineLimit: 0,
        },
    },
    markdown: {
        remarkPlugins: [
            // mmmm, curry
            () => (ast, file) => {
                if (isText(file)) spacedPictures(ast, file);
                visit(ast, 'text', unicodeArrows);
                if (isObsidian(file)) {
                    visit(ast, 'text', fixObsidianDashes);
                    visit(ast, 'text', obsidianMaths);
                    visit(ast, 'text', obsidianWikilinks(filesProc));
                    visit(
                        ast,
                        'tableRow',
                        obsidianReplaceEmptyTableRow(emptyRow =>
                            Object.assign(emptyRow, {
                                type: 'html',
                                value: `<tr style="box-shadow: inset 0 1px 0 0 #3f3f46; height: 1px;"></tr>`,
                            })
                        )
                    );
                }
            },
        ],
        rehypePlugins: [
            () => (ast, file) => {
                visit(ast, 'element', paragraphLinks);
                if (isText(file)) return textMarkdown()(ast, file);
            },
        ],
    },
});
