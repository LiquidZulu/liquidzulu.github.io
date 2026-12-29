import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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

// To the minifier these are only text
const minifyShaders = code =>
    code.replace(/`#version 300 es\n[^`]*`/g, shader => {
        const [version, ...lines] = shader.split('\n');
        return [
            version,
            lines
                .map(line => line.replace(/\/\/.*/, '').trim())
                .join(' ')
                .replace(/\s+/g, ' ')
                .replace(/ ?([=+*/<>,;:?(){}&|^-]) ?/g, '$1'),
        ].join('\n');
    });

// Puts everything that the given pages need in order to be seen in the page itself, so that somebody arriving for the first time does not have to wait for another round trip. Styles that are for other pages are left out. The other pages keep linking to theirs, because those are likely to be cached by then.
export const selfContained = pages => ({
    name: 'self-contained',
    hooks: {
        'astro:build:done': ({ dir, logger }) => {
            const read = href => readFileSync(join(dir.pathname, href), 'utf8');

            // Scripts that are nothing but other scripts are swapped for those
            const unbundle = href => {
                let code = read(href);
                const imported = [];
                code = code.replace(/^(?:import"(\.[^"]+)";)+/, all => {
                    for (const [, path] of all.matchAll(/import"([^"]+)"/g))
                        imported.push(...unbundle(join(dirname(href), path)));
                    return '';
                });
                // Leave anything more complicated than that alone
                if (/(^|[;}\n])(import|export)\b/.test(code)) throw href;
                return [...imported, minifyShaders(code.trim())].filter(
                    Boolean
                );
            };

            for (const page of pages) {
                const path = join(dir.pathname, page);
                const before = readFileSync(path, 'utf8');
                const scripts = [];
                let html = before.replace(
                    /<script type="module" src="(\/_astro\/[^"]+)"><\/script>/g,
                    (tag, href) => {
                        try {
                            scripts.push(...unbundle(href));
                            return '';
                        } catch (reason) {
                            logger.warn(`${page} keeps ${href}, see ${reason}`);
                            return tag;
                        }
                    }
                );

                let css = '';
                html = html.replace(
                    /<link rel="stylesheet" href="(\/_astro\/[^"]+)">/g,
                    (_, href) => {
                        css += read(href);
                        return css === read(href) ? '<!--styles-->' : '';
                    }
                );
                const names = namesIn(html, scripts.join(' '));
                const pruned = prune(css, names);
                html = html.replace(
                    '<!--styles-->',
                    () => `<style>${pruned}</style>`
                );

                // The page can be read without any of them, so they wait until it is on the screen. What Astro adds is for fetching the pages after this one, that can wait until everything here has loaded.
                const [ours, astros] = [false, true].map(later =>
                    scripts
                        .filter(code => code.includes('prefetch') === later)
                        .map(code => `{${code}}`)
                        .join('')
                );
                const code = `requestAnimationFrame(()=>setTimeout(()=>{${ours}
const later=()=>{${astros}};document.readyState==="complete"?later():addEventListener("load",later)}))`;
                html = html.replace(
                    '</body>',
                    () =>
                        `<script type="module">${code.replaceAll('</script', '<\\/script')}</script></body>`
                );
                writeFileSync(path, html);
                logger.info(
                    `${page} has ${(pruned.length / 1024).toFixed(1)} of ${(css.length / 1024).toFixed(1)}KB of styles and ${scripts.length} scripts in it`
                );
            }
        },
    },
});
