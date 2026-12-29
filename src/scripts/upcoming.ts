// Gets the pages after this one while nobody is waiting for them. The one that `a[rel=next]` goes to is opened in the background altogether, so that it is already there by the time somebody clicks on it. That is not before this page is done with everything it has to do itself, and not while the link is still a long way off.
const SETTLED = 3000; // ms after everything has loaded, the ribbon is there by then

const canOpen = () => HTMLScriptElement.supports?.('speculationrules');

const open = (href: string) => {
    const rules = document.createElement('script');
    rules.type = 'speculationrules';
    rules.text = JSON.stringify({
        prerender: [{ urls: [href], eagerness: 'immediate' }],
    });
    document.head.append(rules);
};

// For browsers that cannot do that. The pages have nearly everything in them, so then there is not much left to wait for either.
// The links with `prefetch` are up to Astro.
const fetched = new Set([location.pathname]);
const download = ({ href, origin, pathname, relList }: HTMLAnchorElement) => {
    if (
        origin !== location.origin ||
        relList.contains('prefetch') ||
        fetched.has(pathname)
    )
        return;
    fetched.add(pathname);
    fetch(href, { priority: 'low' } as RequestInit)
        .then(answer => answer.text())
        .catch(() => {});
};

export const upcoming = () => {
    if (!canOpen())
        for (const type of ['pointerover', 'touchstart', 'focusin'])
            addEventListener(
                type,
                ({ target }) => {
                    const link = (target as Element).closest?.('a');
                    if (link) download(link);
                },
                { passive: true }
            );

    const link = document.querySelector<HTMLAnchorElement>('a[rel~=next]');
    if (!link) return;
    const observer = new IntersectionObserver(
        entries => {
            if (!entries.some(e => e.isIntersecting)) return;
            observer.disconnect();
            if (canOpen()) open(link.href);
            else download(link);
        },
        { rootMargin: '0px 0px 300%' }
    );
    const settle = () => setTimeout(() => observer.observe(link), SETTLED);
    if (document.readyState === 'complete') settle();
    else addEventListener('load', settle, { once: true });
};
