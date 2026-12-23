import { getCollection } from 'astro:content';
import github from '../generated/github.json';

interface GithubData {
  projects: Array<{
    name: string;
    description: string | null;
    url: string;
    homepage: string | null;
    topics: string[];
    language: string | null;
    stars: number;
    forks?: number;
    pushedAt?: string;
    readmeHtml: string | null;
  }>;
  stats: {
    publicRepoCount: number | null;
    totalContributions: number | null;
    pullRequestContributions: number | null;
    accountYears: number | null;
    contributionCalendar: {
      weeks: Array<{
        firstDay: string;
        contributionDays: Array<{ contributionCount: number }>;
      }>;
    };
  };
}

const githubData = github as unknown as GithubData;

export async function getProfile() {
  const [entry] = await getCollection('profile');
  if (!entry) throw new Error('Profile content is missing');
  return entry.data;
}

export async function getResume() {
  const [entry] = await getCollection('resume');
  if (!entry) throw new Error('Résumé content is missing');
  return entry.data;
}

export async function getJournal() {
  const entries = await getCollection('journal', ({ data }) => !data.draft);
  return entries.sort(
    (a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime(),
  );
}

const cleanUrl = (url: string) => url.trim().toLowerCase().replace(/\/+$/, '');

export function getGithubRepoUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();
    if (hostname !== 'github.com' && hostname !== 'www.github.com') return null;

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length < 2) return null;

    const [owner, repo] = segments;
    if (['apps', 'marketplace', 'orgs', 'sponsors', 'topics'].includes(owner.toLowerCase())) {
      return null;
    }

    return `https://github.com/${owner.toLowerCase()}/${repo.toLowerCase().replace(/\.git$/, '')}`;
  } catch {
    return null;
  }
}

export function isGithubRepoLink(url: string, githubUrl?: string): boolean {
  const repoUrl = getGithubRepoUrl(url);
  if (!repoUrl || cleanUrl(url) !== repoUrl) return false;
  if (!githubUrl) return true;
  return repoUrl === getGithubRepoUrl(githubUrl);
}

export async function getProjects() {
  const custom = await getCollection('projects');

  const githubByUrl = new Map(
    githubData.projects.map((repo) => [getGithubRepoUrl(repo.url) || cleanUrl(repo.url), repo]),
  );

  const customProjects = custom.filter((entry) => !entry.data.hidden).map((entry) => {
    const linksWithRepo = entry.data.links.map((link) => ({
      link,
      repoUrl: getGithubRepoUrl(link.url),
      isExactRepo: (() => {
        const repoUrl = getGithubRepoUrl(link.url);
        return Boolean(repoUrl && cleanUrl(link.url) === repoUrl);
      })(),
      isGithubLabel: link.label.trim().toLowerCase() === 'github',
    }));

    const matchedEntry =
      linksWithRepo.find((item) => item.repoUrl && githubByUrl.has(item.repoUrl) && item.isExactRepo) ||
      linksWithRepo.find((item) => item.repoUrl && githubByUrl.has(item.repoUrl) && item.isGithubLabel) ||
      linksWithRepo.find((item) => item.repoUrl && githubByUrl.has(item.repoUrl));

    const ghLink =
      matchedEntry?.link ||
      linksWithRepo.find((item) => item.isExactRepo && item.isGithubLabel)?.link ||
      linksWithRepo.find((item) => item.isExactRepo)?.link ||
      linksWithRepo.find((item) => item.repoUrl)?.link;

    const ghRepo = matchedEntry?.repoUrl ? githubByUrl.get(matchedEntry.repoUrl) : undefined;

    return {
      source: 'custom' as const,
      slug: entry.id.replace(/\.(md|mdx)$/, ''),
      title: entry.data.title,
      summary: entry.data.summary,
      role: entry.data.role,
      problem: entry.data.problem || '',
      outcome: entry.data.outcome || entry.data.achievement || (ghRepo && ghRepo.stars > 0 ? `${ghRepo.stars} GitHub star${ghRepo.stars === 1 ? '' : 's'}` : ''),
      duration: entry.data.duration || '',
      tech: entry.data.technologies,
      links: entry.data.links,
      featured: entry.data.featured,
      order: entry.data.order,
      cover: entry.data.cover || '',
      coverAlt: entry.data.coverAlt || '',
      readmeHtml: ghRepo?.readmeHtml || '',
      stars: ghRepo?.stars,
      forks: ghRepo?.forks,
      pushedAt: ghRepo?.pushedAt,
      githubUrl: ghRepo?.url || ghLink?.url,
      entry,
    };
  });

  const customUrls = new Set(
    customProjects.flatMap((project) =>
      project.links.flatMap((link) => {
        const cleaned = cleanUrl(link.url);
        const repoUrl = getGithubRepoUrl(link.url);
        return repoUrl ? [cleaned, repoUrl] : [cleaned];
      }),
    ),
  );
  const customSlugs = new Set(customProjects.map((project) => project.slug));

  const githubProjects = githubData.projects
    .filter((repo) => {
      const repoKey = getGithubRepoUrl(repo.url) || cleanUrl(repo.url);
      return !customUrls.has(repoKey) && !customSlugs.has(slugify(repo.name));
    })
    .map((repo, index) => ({
      source: 'github' as const,
      slug: slugify(repo.name),
      title: humanize(repo.name),
      summary: repo.description || 'Open-source project on GitHub.',
      role: 'Creator and maintainer',
      problem: '',
      outcome: repo.stars > 0 ? `${repo.stars} GitHub star${repo.stars === 1 ? '' : 's'}` : '',
      duration: '',
      tech: [repo.language, ...repo.topics].filter(Boolean) as string[],
      links: [
        { label: 'GitHub', url: repo.url },
        ...(repo.homepage ? [{ label: 'Live site', url: repo.homepage }] : []),
      ],
      featured: false,
      order: 100 + index,
      cover: '',
      coverAlt: '',
      readmeHtml: repo.readmeHtml || '',
      stars: repo.stars,
      forks: repo.forks,
      pushedAt: repo.pushedAt,
      githubUrl: repo.url,
      entry: null,
    }));

  return [...customProjects, ...githubProjects].sort(
    (a, b) => Number(b.featured) - Number(a.featured) || a.order - b.order,
  );
}

export function getGithubStats() {
  const weeks = githubData.stats.contributionCalendar.weeks.map((week) => ({
    firstDay: week.firstDay,
    count: week.contributionDays.reduce((sum, day) => sum + day.contributionCount, 0),
  }));

  return {
    publicRepoCount: githubData.stats.publicRepoCount,
    totalContributions: githubData.stats.totalContributions,
    pullRequestContributions: githubData.stats.pullRequestContributions,
    accountYears: githubData.stats.accountYears,
    weeks,
  };
}

export function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function humanize(value: string) {
  return value
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());
}
