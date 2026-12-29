// The courses, and which lessons they have. Everything on the way from /courses to the end of a lesson gets it from here.
import { getCollection } from 'astro:content';

export const courses = {
    'libertarian-ethics': {
        title: 'The Fundamentals of Libertarian Ethics',
        subtitle:
            'The single fastest route from novice to expert in Austrian legal theory.',
        kofi: 'https://ko-fi.com/s/fb084707f5',
    },
} as const;

export type Course = keyof typeof courses;

// In the order that they are supposed to be read in
export const lessonsOf = async (course: Course) =>
    (await getCollection(course)).sort((a, b) => a.data.n - b.data.n);
