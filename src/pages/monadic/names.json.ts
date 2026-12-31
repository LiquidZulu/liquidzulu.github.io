// What the search of /monadic goes through: the pages, their sections, and all names in the reference.
import type { APIRoute } from 'astro';
import { addressOf, monadicPages } from '../../util/monadicPages';

export const GET: APIRoute = async () => {
    const { guides, reference } = await monadicPages();
    const names = await Promise.all(
        [...guides, ...reference].map(async page => {
            const { headings } = await page.render();
            const { title } = page.data;
            const address = addressOf(page);
            const sections = headings.filter(
                ({ depth, text }) => depth === 2 && text !== 'Others'
            );
            // Those that need no explanation are all in one list
            const [, others = ''] = /^## Others\n+(.+)$/m.exec(page.body) ?? [];
            return [
                [title, address, ''],
                ...[...others.matchAll(/`(\w+)`/g)].map(([, name]) => [
                    name,
                    `${address}#others`,
                    title,
                ]),
                ...sections.map(({ text, slug }) => [
                    text,
                    `${address}#${slug}`,
                    title,
                ]),
            ];
        })
    );
    return new Response(JSON.stringify(names.flat()));
};
