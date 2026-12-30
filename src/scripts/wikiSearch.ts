import type FuseType from 'fuse.js';
import program from 'fuse.js/dist/fuse.esm.min.js?url';
import { afterwards, fetchAhead } from './ahead';

const NOTES = '/brain/notes.json';

const get = (id: string) => document.getElementById(`fuzzy_search_${id}`)!;

const load = async () => {
    const [{ default: Fuse }, notes] = await Promise.all([
        // As an address, or Vite puts more code around it than there is in here
        import(/* @vite-ignore */ program) as Promise<{
            default: typeof FuseType;
        }>,
        fetch(NOTES).then(
            answer => answer.json() as Promise<[string, string][]>
        ),
    ]);
    const fuse = new Fuse(notes.map(([title]) => title));
    const items = new Map<number, HTMLLIElement>();
    const item = (i: number) => {
        if (!items.has(i)) {
            const [title, slug] = notes[i];
            const li = document.createElement('li');
            const a = document.createElement('a');
            a.textContent = title;
            a.href = `/brain/note/${slug}/`;
            li.append(a);
            li.style.display = 'block';
            items.set(i, li);
        }
        return items.get(i)!;
    };
    return (words: string) =>
        fuse.search(words).map(({ refIndex }) => item(refIndex));
};

export const wikiSearch = () => {
    const [button, modal, input, results] = [
        get('button'),
        get('modal') as HTMLDialogElement,
        get('input') as HTMLInputElement,
        get('results'),
    ];

    let search: ReturnType<typeof load> | undefined;
    const ready = () =>
        (search ??= load().catch(error => {
            search = undefined; // so that it tries again
            throw error;
        }));
    const show = async () => {
        const found = (await ready())(input.value);
        results.replaceChildren(...found);
        for (const li of found.slice(0, 5))
            fetchAhead(li.firstElementChild as HTMLAnchorElement);
    };

    const open = () => {
        modal.showModal();
        ready().catch(() => {});
    };
    button.addEventListener('click', open);
    input.addEventListener('input', () => show().catch(() => {}));
    addEventListener('click', ({ target }) => {
        // The magnifying glass and the keys on the button are part of it too
        if (button.contains(target as Node)) return;
        if (![modal, input, results].includes(target as HTMLElement))
            modal.close();
    });

    const held: Record<string, boolean> = {};
    const keys: Record<string, HTMLElement> = {
        Alt: get('key_alt'),
        x: get('key_x'),
    };
    // By number, because with some keyboards Alt turns the X into something else
    const name = ({ keyCode }: KeyboardEvent) =>
        ({ 18: 'Alt', 88: 'x' })[keyCode];
    addEventListener('keydown', event => {
        const key = name(event);
        if (!key) return;
        held[key] = true;
        keys[key].classList.add('bg-zinc-700');
        if (key === 'x' && held.Alt && !modal.open) open();
    });
    addEventListener('keyup', event => {
        const key = name(event);
        if (!key) return;
        held[key] = false;
        keys[key].classList.remove('bg-zinc-700');
    });

    afterwards(() => ready().catch(() => {}));
};
