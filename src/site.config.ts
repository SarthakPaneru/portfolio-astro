// Everything personal lives here (plus src/data/). Edit this file first.

export const SITE = {
  name: 'Sarthak Paneru',
  title: 'Sarthak Paneru — Software Engineer',
  description:
    'Backend-focused software engineer in Kathmandu, Nepal. I build Java and Spring Boot services on AWS and write about what I learn.',
  url: 'https://sarthakpaneru.com.np',
  location: 'Kathmandu, Nepal',
  email: 'sarthak.paneru007@gmail.com',
  resumePdf: '/resume.pdf',
  postsPerPage: 10,
  // Separate app with its own sign-in; see notes-app/.
  notesUrl: 'https://notes.sarthakpaneru.com.np/',
};

export const SOCIALS = [
  { label: 'GitHub', href: 'https://github.com/SarthakPaneru' },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/sarthakpaneru/' },
];

export const NAV = [
  { label: 'About', href: '/about/' },
  { label: 'Projects', href: '/projects/' },
  { label: 'Blog', href: '/blog/' },
  { label: 'Resume', href: '/resume/' },
];

// Comments on blog posts use Giscus (GitHub Discussions). Fill these in from
// https://giscus.app after enabling Discussions on the repo. Comments stay
// hidden until repoId and categoryId are set.
export const GISCUS = {
  repo: 'SarthakPaneru/portfolio-astro' as `${string}/${string}`,
  repoId: 'R_kgDOWmk-JQ',
  category: 'Comments',
  categoryId: 'DIC_kwDOWmk-Jc4DOryP',
};
