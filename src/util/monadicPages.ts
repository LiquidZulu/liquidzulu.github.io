import { getCollection, type CollectionEntry } from 'astro:content';

export type MonadicPage = CollectionEntry<'monadic'>;

export const addressOf = ({ slug }: MonadicPage) =>
    slug === 'index' ? '/monadic/' : `/monadic/${slug}/`;

// The pages that are read, in their order, and the reference, which is for looking things up.
export const monadicPages = async () => {
    const all = await getCollection('monadic');
    all.sort(
        (a, b) =>
            (a.data.order ?? 50) - (b.data.order ?? 50) ||
            a.data.title.localeCompare(b.data.title)
    );
    const isReference = ({ slug }: MonadicPage) =>
        slug.startsWith('reference/');
    return {
        guides: all.filter(page => !isReference(page)),
        reference: all.filter(isReference),
    };
};
