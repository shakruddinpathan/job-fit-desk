// A fictional resume + job post for "Try with a sample".
// Nothing here is a real person or company.
import { DEFAULT_PREFERENCES } from './types'
import type { SavedResume } from './storage'

export const SAMPLE_FILE = 'sample-resume.txt'

const RESUME_TEXT = `Alex Morgan
Frontend Engineer · Remote

EXPERIENCE
Frontend Engineer, Brightlane Labs (2021 – present)
- Migrated the checkout app from JavaScript to TypeScript, cutting runtime errors by 40%.
- Built a React component library used by 6 product teams, with Storybook docs and visual tests.
- Led the move from REST polling to WebSockets for live order tracking, reducing server load by 30%.
- Wrote Jest and React Testing Library suites, raising coverage from 45% to 80%.
- Set up GitHub Actions CI with preview deploys for every pull request.

Junior Web Developer, Northwind Studio (2019 – 2021)
- Built responsive marketing sites with HTML, CSS and JavaScript for 20+ clients.
- Added a Node.js + Express API for contact forms and newsletter sign-ups.
- Improved Lighthouse performance scores from 60 to 95 by lazy-loading images and splitting bundles.

SKILLS
React, TypeScript, JavaScript, Node.js, Express, Jest, CSS, Git, GitHub Actions, REST APIs, Accessibility (WCAG)
Basic: Docker, PostgreSQL, AWS

EDUCATION
B.Sc. Computer Science, Riverside University (2019)`

export const SAMPLE_RESUME: SavedResume = {
  fileName: SAMPLE_FILE,
  resumeText: RESUME_TEXT,
  profile: {
    name: 'Alex Morgan',
    headline: 'Frontend Engineer',
    yearsOfExperience: 5,
    strongSkills: ['React', 'TypeScript', 'JavaScript', 'Node.js', 'Express', 'Jest', 'CSS', 'Git', 'GitHub Actions', 'REST APIs', 'Accessibility'],
    basicSkills: ['Docker', 'PostgreSQL', 'AWS'],
    hasDegree: true,
    education: 'B.Sc. Computer Science',
    location: 'Remote',
    preferences: { ...DEFAULT_PREFERENCES, locations: ['Remote'] },
  },
}

export const SAMPLE_JOB = `Senior Frontend Engineer, Acme Cloud (fictional company)
Location: Remote · Full-time · Day shift

About the role
You will build the dashboard our customers use to manage cloud deployments, working with designers and backend engineers.

Responsibilities
- Build fast, accessible React interfaces in TypeScript
- Own our design system and shared component library
- Add real-time updates with WebSockets
- Write unit and end-to-end tests and keep CI green
- Mentor junior engineers and review pull requests

Requirements
- 4+ years of frontend experience
- Strong React and TypeScript
- Testing with Jest or Vitest, plus Playwright or Cypress
- Experience with GraphQL
- Good understanding of web accessibility (WCAG)

Nice to have
- Next.js
- Docker and AWS
- Data visualisation (D3 or similar)`
