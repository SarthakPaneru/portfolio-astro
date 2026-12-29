// Source of truth for the About and Resume pages. Keep public/resume.pdf in sync.

export type Role = {
  title: string;
  company: string;
  location: string;
  start: string;
  end: string;
  points: string[];
};

export const EXPERIENCE: Role[] = [
  {
    title: 'Mid-Senior Software Engineer',
    company: 'Pagoda Labs',
    location: 'Kupondole, Lalitpur',
    start: 'Jan 2026',
    end: 'Present',
    points: [
      'Modernizing a legacy Java 8 monolith toward Java 21 and a microservices architecture, focused on scalability, maintainability and performance.',
      'Building and improving core features in the existing Java 8 codebase while keeping it backward compatible and ready for the migration.',
    ],
  },
  {
    title: 'Senior Software Engineer',
    company: 'Access Systems',
    location: 'Anamnagar, Kathmandu',
    start: 'Aug 2025',
    end: 'Dec 2025',
    points: [
      'Led development of an internal platform for client onboarding and end-to-end project lifecycle visibility across company and client portfolios.',
      'Integrated project tracking, user management and performance analytics into a single dashboard with cross-functional teams.',
      'Mentored junior developers and kept the codebase modular, scalable and testable.',
    ],
  },
  {
    title: 'Jr. Software Engineer',
    company: 'Access Systems',
    location: 'Anamnagar, Kathmandu',
    start: 'Apr 2023',
    end: 'Jul 2025',
    points: [
      'Designed and built Spring Boot microservices for multi-tenant enterprise clients.',
      'Led an SLA-compliance microservice that processes inbound messages with AWS SES, SNS and SQS and persists them to Amazon RDS (MySQL).',
      'Re-engineered a database schema, cutting API latency by more than 60%.',
      'Rewrote the SQL behind a critical endpoint, taking its response time from 10 s to under 300 ms.',
    ],
  },
  {
    title: 'Java Intern',
    company: 'Access Systems',
    location: 'Anamnagar, Kathmandu',
    start: 'Jan 2023',
    end: 'Mar 2023',
    points: [
      'Built a Spring Boot REST API on MySQL demonstrating CRUD and API design, with DTOs separating internal models from external contracts.',
      'Integrated AWS S3 for file upload and download.',
    ],
  },
];

export const SKILLS: { group: string; items: string[] }[] = [
  { group: 'Languages', items: ['Java', 'Python', 'Bash', 'SQL'] },
  {
    group: 'Backend',
    items: ['Spring Boot', 'Microservices', 'REST API design', 'RabbitMQ', 'JUnit', 'Log4j'],
  },
  { group: 'Data', items: ['MySQL', 'PostgreSQL', 'SQLite'] },
  {
    group: 'AWS',
    items: ['EC2', 'ECS', 'RDS', 'S3', 'SQS', 'SNS', 'SES', 'Lambda', 'Cognito', 'Secrets Manager', 'CloudWatch'],
  },
  { group: 'Tooling', items: ['Git', 'Docker', 'GitHub Actions', 'Jenkins', 'Flutter'] },
];

export const EDUCATION = [
  {
    school: 'Nepal College of Information Technology (NCIT)',
    degree: 'BE in Software Engineering',
    period: '2019 – Present',
  },
];
