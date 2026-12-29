// Brings the text in as you scroll to it. Only text that is still off the bottom of the screen gets hidden, so nothing that has already been seen can disappear, and without JS it is all just there.
export const reveal = (elements: Iterable<HTMLElement>) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    // In the order they come down the page
    const waiting = [...elements].filter(
        el => el.getBoundingClientRect().top >= innerHeight
    );

    const observer = new IntersectionObserver(
        entries => {
            const seen = entries.filter(e => e.isIntersecting);
            if (!seen.length) return;

            // Anything further up was jumped over, so it comes in too rather than waiting to be scrolled back to
            const last = Math.max(
                ...seen.map(e => waiting.indexOf(e.target as HTMLElement))
            );
            waiting.splice(0, last + 1).forEach(el => {
                const order = seen.findIndex(e => e.target === el);
                el.style.setProperty('--order', `${Math.max(order, 0)}`);
                el.classList.remove('waiting');
                observer.unobserve(el);
            });
        },
        { rootMargin: '0px 0px -12% 0px' }
    );

    for (const el of waiting) {
        el.classList.add('waiting');
        observer.observe(el);
    }
};
