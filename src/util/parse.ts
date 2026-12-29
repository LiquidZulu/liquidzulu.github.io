import { setDefaultResultOrder } from 'node:dns';
import { regexReplaceAsync } from './regexReplace';
import { getSubs } from './yt';
import { Innertube } from 'youtubei.js';

// Node does not try IPv4 when IPv6 is broken, it just times out.
setDefaultResultOrder('ipv4first');

// YouTube is slow to answer, and the dev server renders the page again on every request, so only ask once.
let yt: Promise<Innertube> | undefined;
const counts = new Map<string, string>();
const countSubs = async (channel: string): Promise<string> => {
    if (counts.has(channel)) return counts.get(channel)!;
    try {
        const count = await getSubs(
            await (await (yt ??= Innertube.create())).getChannel(channel)
        );
        counts.set(channel, count);
        return count;
    } catch (e) {
        yt = undefined;
        // Better to fail the build than to publish a page with this missing, but there is no need to take the dev server down.
        if (!import.meta.env.DEV) throw e;
        console.warn(`could not get the subscribers of ${channel}: ${e}`);
        return '';
    }
};

export const parse = async (t: string): Promise<string> =>
    regexReplaceAsync(t, /\{.+\}/g, async i => {
        const [tag, data] = i.slice(1, -1).split(':');

        switch (tag) {
            case 'subs':
                return await countSubs(data);

            default:
                return i;
        }
    });
