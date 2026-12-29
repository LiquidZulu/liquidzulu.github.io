// The scripts, newest first
import { getCollection } from 'astro:content';

export const allScripts = async () =>
    (await getCollection('scripts')).sort((a, b) => b.data.date - a.data.date);
