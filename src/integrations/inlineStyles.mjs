import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Puts the stylesheets of the given pages in the page itself, so that somebody arriving for the first time can see it after one round trip rather than two. The other pages keep linking to theirs, because those are likely to be cached by then.
export const inlineStyles = pages => ({
    name: 'inline-styles',
    hooks: {
        'astro:build:done': ({ dir, logger }) => {
            for (const page of pages) {
                const path = join(dir.pathname, page);
                const html = readFileSync(path, 'utf8').replace(
                    /<link rel="stylesheet" href="(\/_astro\/[^"]+)">/g,
                    (_, href) =>
                        `<style>${readFileSync(join(dir.pathname, href), 'utf8')}</style>`
                );
                writeFileSync(path, html);
                logger.info(`inlined the styles of ${page}`);
            }
        },
    },
});
