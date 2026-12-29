import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import postcss from 'postcss';

const all = (text, pattern) =>
    [...text.matchAll(pattern)].flatMap(m => m[1].split(/\s+/));

// Every name that a selector could be looking for. Scripts add classes too, so any word in one of those might be a class.
const namesIn = (html, scripts) => ({
    classes: new Set([
        ...all(html, / (?:class|id)="([^"]*)"/g),
        ...all(scripts, /([\w-]+)/g),
    ]),
    tags: new Set(all(html.toLowerCase(), /<([a-z][\w-]*)/g)),
    attributes: new Set(all(html, /[\s"]([\w:-]+)(?==|[\s>])/g)),
});

// Whether something on the page could match this selector. Anything it is not sure about it keeps.
const couldMatch = (selector, { classes, tags, attributes }) => {
    let rest = selector
        .replace(/(?<!\\)::?[\w-]+(\((?:[^()]|\([^()]*\))*\))?/g, '')
        .replace(/(?<!\\)\[([\w-]+)[^\]]*\]/g, (_, name) =>
            attributes.has(name) ? '' : '.!'
        );
    let possible = true;
    rest = rest.replace(/[.#]((?:\\.|[\w!-])+)/g, (_, name) => {
        possible &&= classes.has(name.replace(/\\(.)/g, '$1'));
        return ' ';
    });
    const elements = rest.match(/[a-z][\w-]*/gi) ?? [];
    return possible && elements.every(tag => tags.has(tag.toLowerCase()));
};

const prune = (css, names) => {
    const root = postcss.parse(css);
    root.walkRules(rule => {
        if (rule.parent.name?.endsWith('keyframes')) return;
        const kept = rule.selectors.filter(s => couldMatch(s, names));
        if (kept.length) rule.selectors = kept;
        else rule.remove();
    });

    const values = [];
    root.walkDecls(decl => {
        if (/^(animation|font|--)/.test(decl.prop)) values.push(decl.value);
    });
    const used = values.join(' ');
    root.walkAtRules(/keyframes$/, rule => {
        if (!used.split(/[\s,]+/).includes(rule.params)) rule.remove();
    });
    root.walkAtRules('font-face', rule => {
        let family;
        rule.walkDecls('font-family', d => (family = d.value));
        const name = family.replace(/['"]/g, '');
        let elsewhere = false;
        root.walkDecls(/^font/, d => {
            if (d.parent !== rule && d.parent.name !== 'font-face')
                elsewhere ||= d.value.includes(name);
        });
        if (!elsewhere) rule.remove();
    });
    root.walkAtRules(rule => {
        if (rule.nodes && !rule.nodes.length) rule.remove();
    });
    return root.toString();
};

// GitHub Pages sends everybody who goes to /courses on to /courses/. That takes another round trip, and Firefox forgets what it has downloaded already if it got there like that.
const straightThere = (html, page, root) =>
    html.replace(
        /(<a\s(?:[^>]*\s)?href=")(\.?\/[^"#?]*[^"#?/])(?=["#?])/g,
        (link, before, to) => {
            const from = to.startsWith('.') ? dirname(page) : '';
            const there = join(root, from, decodeURI(to), 'index.html');
            return existsSync(there) ? `${before}${to}/` : link;
        }
    );

// Puts everything that the pages in the spectral theme need in order to be seen in the page itself, so that somebody arriving for the first time does not have to wait for another round trip. Styles that are for other pages are left out.
export const selfContained = () => ({
    name: 'self-contained',
    hooks: {
        'astro:build:done': async ({ dir, pages: all, logger }) => {
            const read = href => readFileSync(join(dir.pathname, href), 'utf8');
            const pages = all
                .map(({ pathname }) => join(pathname, 'index.html'))
                .filter(page => /class="spectral[" ]/.test(read(page)));

            // All of them in one, along with whatever they import. Most pages have the same ones.
            const bundles = new Map();
            const bundle = hrefs => {
                const key = hrefs.join();
                if (!bundles.has(key)) bundles.set(key, bundling(hrefs));
                return bundles.get(key);
            };
            const bundling = async hrefs => {
                const { outputFiles } = await build({
                    stdin: {
                        contents: hrefs.map(h => `import ".${h}";`).join(''),
                        resolveDir: dir.pathname,
                    },
                    bundle: true,
                    minify: true,
                    write: false,
                    format: 'iife',
                    target: 'es2020',
                });
                return outputFiles[0].text.trim();
            };

            for (const page of pages) {
                const path = join(dir.pathname, page);
                const before = readFileSync(path, 'utf8');
                const hrefs = [];
                let html = before.replace(
                    /<script type="module" src="(\/_astro\/[^"]+)"><\/script>/g,
                    (_, href) => {
                        hrefs.push(href);
                        return '';
                    }
                );
                // The page can be read without any of them, so they wait until it is on the screen, unless it is only being opened in the background. What Astro adds is for fetching the pages after this one, that can wait until everything here has loaded.
                const [ours, astros] = await Promise.all(
                    [false, true].map(later =>
                        bundle(
                            hrefs.filter(
                                h => read(h).includes('prefetch') === later
                            )
                        )
                    )
                );

                let css = '';
                html = html.replace(
                    /<link rel="stylesheet" href="(\/_astro\/[^"]+)">/g,
                    (_, href) => {
                        css += read(href);
                        return css === read(href) ? '<!--styles-->' : '';
                    }
                );
                const names = namesIn(html, ours + astros);
                const pruned = prune(css, names);
                html = html.replace(
                    '<!--styles-->',
                    () => `<style>${pruned}</style>`
                );

                const code = `const run=()=>{${ours}
const later=()=>{${astros}};document.readyState==="complete"?later():addEventListener("load",later)};document.prerendering?run():requestAnimationFrame(()=>setTimeout(run))`;
                html = html.replace(
                    '</body>',
                    () =>
                        `<script type="module">${code.replaceAll('</script', '<\\/script')}</script></body>`
                );
                writeFileSync(path, straightThere(html, page, dir.pathname));
                logger.info(
                    `${page} has ${(pruned.length / 1024).toFixed(1)} of ${(css.length / 1024).toFixed(1)}KB of styles and ${((ours.length + astros.length) / 1024).toFixed(1)}KB of scripts in it`
                );
            }
        },
    },
});
