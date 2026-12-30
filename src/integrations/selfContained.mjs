import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { build, transform } from 'esbuild';
import postcss from 'postcss';
import sharp from 'sharp';

const all = (text, pattern) =>
    [...text.matchAll(pattern)].flatMap(m => m[1].split(/\s+/));

// Every name that a selector could be looking for. Scripts add classes too, so any word in one of those might be a class.
const namesIn = (html, scripts) => {
    const inside = all(
        html,
        /<script(?![^>]*(?:json|speculationrules))[^>]*>([^]*?)<\/script>/g
    );
    const inScripts = all(`${scripts} ${inside.join(' ')}`, /([\w-]+)/g);
    const tags = html.match(/<[a-z](?:[^>"']|"[^"]*"|'[^']*')*>/gi).join('');
    return {
        mentions: name => html.includes(name) || scripts.includes(name),
        classes: new Set([
            ...all(tags, / (?:class|id)="([^"]*)"/g),
            ...inScripts,
        ]),
        tags: new Set(all(html.toLowerCase(), /<([a-z][\w-]*)/g)),
        attributes: new Set([
            ...all(tags, /[\s"]([\w:-]+)(?==|[\s>])/g),
            ...inScripts,
            'open', // the browser does that one by itself
        ]),
    };
};

// `:is(a, b)` and the like are looking for a or b, so at least one of those has to be possible. Gives back what is around them, or nothing if none is.
const LISTS = /(?<!\\):(?:is|where|has)\(/;
const withoutLists = (selector, names) => {
    for (let at; (at = selector.match(LISTS)); ) {
        const start = at.index + at[0].length;
        const parts = [''];
        let end = start;
        for (let depth = 1; depth; end++) {
            const c = selector[end];
            if (c === undefined) return selector; // not something it understands
            if (c === '(') depth++;
            if (c === ')') depth--;
            if (c === ',' && depth === 1) parts.push('');
            else if (depth) parts[parts.length - 1] += c;
        }
        if (!parts.some(part => couldMatch(part, names))) return null;
        selector = selector.slice(0, at.index) + selector.slice(end);
    }
    return selector;
};

// Whether something on the page could match this selector. Anything it is not sure about it keeps.
const couldMatch = (selector, names) => {
    const { classes, tags, attributes } = names;
    const around = withoutLists(selector, names);
    if (around === null) return false;
    let rest = around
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

// Astro puts a few KB about how to animate from one page to the next in every page that has a `transition:animate`, but those animations are only there with <ViewTransitions />
const still = css => {
    const root = postcss.parse(css);
    root.walkRules(/::view-transition|data-astro-transition-fallback/, rule =>
        rule.remove()
    );
    root.walkAtRules(rule => {
        if (rule.nodes && !rule.nodes.length) rule.remove();
    });
    return root.toString();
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
        const { params } = rule;
        // The rows on the first page of the wiki have theirs in a style attribute
        if (!used.split(/[\s,]+/).includes(params) && !names.mentions(params))
            rule.remove();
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
    // Variables that nothing asks for. Taking one out can leave another without anybody who does.
    for (let found = true; found; ) {
        found = false;
        const asked = new Set(root.toString().match(/(?<=var\(\s*)--[\w-]+/g));
        root.walkDecls(/^--/, decl => {
            if (asked.has(decl.prop) || names.mentions(decl.prop)) return;
            decl.remove();
            found = true;
        });
    }
    root.walkRules(rule => {
        if (!rule.nodes.length) rule.remove();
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

// The pictures in a text are as they were when they went in, up to 27MB. This makes them as big as they can be seen, and keeps them in Astro's cache for next time. The originals stay where they are.
const WIDTHS = [800, 1600];
const smaller = async (html, root, cache) => {
    const made = new Map();
    const make = async src => {
        const from = join(root, decodeURI(src.replaceAll('&#38;', '&')));
        if (!existsSync(from)) return null;
        const file = readFileSync(from);
        const hash = createHash('sha1').update(file).digest('hex').slice(0, 8);
        const { width } = await sharp(file).metadata();
        const name = basename(from, extname(from)).replace(/[^\w-]+/g, '-');
        const widths = WIDTHS.filter(w => w < width);
        if (width <= WIDTHS.at(-1)) widths.push(width);
        const sizes = await Promise.all(
            widths.map(async w => {
                const to = `${name}.${hash}-${w}.webp`;
                const kept = join(cache, to);
                if (!existsSync(kept))
                    await sharp(file)
                        .resize(w)
                        .webp({ quality: 82, smartSubsample: true })
                        .toFile(kept);
                writeFileSync(join(root, '_astro', to), readFileSync(kept));
                return `/_astro/${to} ${w}w`;
            })
        );
        return `src="${sizes.at(-1).split(' ')[0]}" srcset="${sizes.join(', ')}" sizes="(min-width: 1132px) 56vw, 100vw"`;
    };
    const article = html.match(/<article[^]*<\/article>/)?.[0] ?? '';
    const pictures = article.matchAll(
        /<img [^>]*?(src="(\/[^"]+\.(?:png|jpe?g))")/g
    );
    await Promise.all(
        [...pictures].map(async ([, attribute, src]) =>
            made.set(attribute, await make(src))
        )
    );
    for (const [attribute, better] of made)
        if (better) html = html.replaceAll(attribute, better);
    return html;
};

// Whatever a script only asks for later on stays a file of its own
const apart = {
    name: 'apart',
    setup: ({ onResolve }) =>
        onResolve({ filter: /./ }, ({ kind, path, importer, resolveDir }) =>
            kind === 'dynamic-import'
                ? { path: `/_astro/${basename(path)}`, external: true }
                : undefined
        ),
};

// Puts everything that the pages in the spectral theme and the wiki need in order to be seen in the page itself, so that somebody arriving for the first time does not have to wait for another round trip. Styles that are for other pages are left out.
export const selfContained = () => {
    let cache;
    return {
        name: 'self-contained',
        hooks: {
            'astro:config:done': ({ config }) => {
                cache = join(config.cacheDir.pathname, 'pictures');
            },
            'astro:build:done': async ({ dir, pages: all, logger }) => {
                mkdirSync(cache, { recursive: true });
                const read = href =>
                    readFileSync(join(dir.pathname, href), 'utf8');
                const pages = all
                    .map(({ pathname }) => join(pathname, 'index.html'))
                    .filter(
                        page =>
                            /class="spectral[" ]/.test(read(page)) ||
                            /^brain\/(?!components)/.test(page)
                    );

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
                            contents: hrefs
                                .map(h => `import ".${h}";`)
                                .join(''),
                            resolveDir: dir.pathname,
                        },
                        bundle: true,
                        plugins: [apart],
                        minify: true,
                        write: false,
                        format: 'esm',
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
                    const prefetches = /<a\s[^>]*rel="[^"]*prefetch/.test(html);
                    const [ours, astros] = await Promise.all(
                        [false, true].map(later =>
                            bundle(
                                hrefs.filter(
                                    h =>
                                        read(h).includes('prefetch') ===
                                            later &&
                                        (prefetches ||
                                            !read(h).includes('~="prefetch"'))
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
                    if (!html.includes('astro-view-transitions-enabled'))
                        html = html.replace(
                            /<style>([^<]*::view-transition[^<]*)<\/style>/g,
                            (_, css) => `<style>${still(css)}</style>`
                        );
                    // The tags come along so that whatever is in quotes is left alone
                    html = html.replace(
                        /<!--(?!styles-->)[^]*?-->|<(script|style)\b[^]*?<\/\1>|<[a-z](?:[^>"']|"[^"]*"|'[^']*')*>/gi,
                        part => (part.startsWith('<!--') ? '' : part)
                    );
                    const names = namesIn(html, ours + astros);
                    const { code: pruned } = await transform(
                        prune(css, names),
                        { loader: 'css', minify: true }
                    );
                    html = html.replace(
                        '<!--styles-->',
                        () => `<style>${pruned}</style>`
                    );

                    const after =
                        astros &&
                        `const later=()=>{${astros}};document.readyState==="complete"?later():addEventListener("load",later)`;
                    const code = `const run=()=>{${ours}
${after}};document.prerendering?run():requestAnimationFrame(()=>setTimeout(run))`;
                    html = html.replace(
                        '</body>',
                        () =>
                            `<script type="module">${code.replaceAll('</script', '<\\/script')}</script></body>`
                    );
                    html = await smaller(html, dir.pathname, cache);
                    writeFileSync(
                        path,
                        straightThere(html, page, dir.pathname)
                    );
                    logger.info(
                        `${page} has ${(pruned.length / 1024).toFixed(1)} of ${(css.length / 1024).toFixed(1)}KB of styles and ${((ours.length + astros.length) / 1024).toFixed(1)}KB of scripts in it`
                    );
                }
            },
        },
    };
};
