// Downloads the pages behind the links that somebody can see, so that there is nothing left to wait for when they click on one. Chrome then opens it altogether while the mouse is on the link, see the rules in BrainLayout.astro.
const AT_ONCE = 3;
const AT_MOST = 40; // about 900KB. There are tags with more than a hundred notes, after this many it is only the links that somebody goes near.

// Runs it when there is nothing else to do, and not at all while this page is only being opened in the background
export const afterwards = (run: () => void) => {
    const idle = () =>
        window.requestIdleCallback
            ? requestIdleCallback(run, { timeout: 2000 })
            : setTimeout(run, 200);
    const loaded = () =>
        document.readyState === 'complete'
            ? idle()
            : addEventListener('load', idle, { once: true });
    if ((document as Document & { prerendering?: boolean }).prerendering)
        document.addEventListener('prerenderingchange', loaded, { once: true });
    else loaded();
};

// Somebody who pays for every megabyte did not ask for this
const { saveData, effectiveType = '' } =
    (navigator as Navigator & { connection?: any }).connection ?? {};
const sparing = saveData || effectiveType.includes('2g');

// It is kept for ten minutes, which is what GitHub tells browsers to do
const get = (path: string) =>
    fetch(path, { priority: 'low' } as RequestInit)
        .then(answer => answer.text())
        .catch(() => {});

const known = new Set([location.pathname]);
const waiting: string[] = [];
let going = 0;
const next = () => {
    while (going < AT_ONCE && waiting.length) {
        going++;
        get(waiting.shift()!).then(() => {
            going--;
            next();
        });
    }
};

export const fetchAhead = (link: HTMLAnchorElement, near = false) => {
    const { origin, pathname } = link;
    // The dev server would have to build every one of them first
    if (import.meta.env.DEV) return;
    if (sparing || origin !== location.origin || known.has(pathname)) return;
    if (!pathname.startsWith('/brain') || (!near && known.size > AT_MOST))
        return;
    known.add(pathname);
    if (near) get(pathname);
    else {
        waiting.push(pathname);
        next();
    }
};

export const ahead = () =>
    afterwards(() => {
        const observer = new IntersectionObserver(
            entries => {
                for (const { isIntersecting, target } of entries) {
                    // Watching something that is moving keeps the browser busy on every frame, so the rows on the first page only get one look
                    if (isIntersecting || target.closest('.marquee'))
                        observer.unobserve(target);
                    if (isIntersecting) fetchAhead(target as HTMLAnchorElement);
                }
                if (known.size > AT_MOST) observer.disconnect();
            },
            { rootMargin: '0px 0px 50%' }
        );
        for (const link of document.querySelectorAll('a[href^="/brain"]'))
            observer.observe(link);

        for (const type of ['pointerover', 'touchstart', 'focusin'])
            addEventListener(
                type,
                ({ target }) => {
                    const link = (target as Element).closest?.('a');
                    if (link) fetchAhead(link, true);
                },
                { passive: true }
            );
    });
