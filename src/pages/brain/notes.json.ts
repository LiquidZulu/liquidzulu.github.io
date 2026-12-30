// What the search goes through. Used to be in every page, which was a quarter of each of them.
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { getSlug } from '../../util/getSlug';
import { hasTag } from '../../util/hasTag';

export const GET: APIRoute = async () => {
    const brain = await getCollection('brain');
    const titles = brain
        .filter(x => !hasTag(x.data.tags, 'meta'))
        .filter(x => !hasTag(x.data.tags, 'year'))
        .map(x => x.data['title-override'] ?? x.id.split('.')[0]);
    return new Response(
        JSON.stringify(titles.map(title => [title, getSlug(title)]))
    );
};
