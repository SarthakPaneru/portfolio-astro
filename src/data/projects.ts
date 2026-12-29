export type Project = {
  name: string;
  description: string;
  tech: string[];
  repo?: string;
  demo?: string;
  featured?: boolean;
};

export const PROJECTS: Project[] = [
  {
    name: 'Barber Appointment Backend',
    description:
      'Backend for a barber booking platform with JWT authentication, email notifications and a shortest-path search that finds the nearest barber.',
    tech: ['Java', 'Spring Boot', 'JWT', 'Docker'],
    repo: 'https://github.com/SarthakPaneru/Project-II',
    featured: true,
  },
  {
    name: 'OAuth2 System',
    description:
      'An OAuth2 setup with a Spring Authorization Server (MySQL-backed users, RSA-signed JWTs, bcrypt passwords), a resource server and a Google SSO client.',
    tech: ['Java', 'Spring Security', 'OAuth2', 'MySQL'],
    repo: 'https://github.com/SarthakPaneru/OAuth2-System',
    featured: true,
  },
  {
    name: 'StyleSlate — Customer App',
    description:
      'Flutter app for booking barber appointments, consuming the StyleSlate REST API with token-based login and session handling.',
    tech: ['Flutter', 'Dart', 'REST'],
    repo: 'https://github.com/SarthakPaneru/StyleSlate-Customer',
    featured: true,
  },
  {
    name: 'StyleSlate — Barber App',
    description: 'The barber-side Flutter app for managing appointments on the StyleSlate platform.',
    tech: ['Flutter', 'Dart'],
    repo: 'https://github.com/SarthakPaneru/StyleSlate-Admin',
  },
  {
    name: 'Streak',
    description: 'A command-line card game written in Java.',
    tech: ['Java', 'CLI'],
    repo: 'https://github.com/SarthakPaneru/Streak',
  },
];
