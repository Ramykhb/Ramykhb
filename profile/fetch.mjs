import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';

const token = process.env.GITHUB_TOKEN?.trim();

if (!token) {
  console.log('GITHUB_TOKEN is unset. Skipping the GitHub data fetch.');
} else {
  await fetchProfile();
}

async function graphql(query, variables) {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'github-profile-cards',
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`GitHub GraphQL returned HTTP ${response.status}`);
  const { data, errors } = await response.json();
  if (errors?.length) throw new Error(errors.map(({ message }) => message).join('\n'));
  return data;
}

async function fetchProfile() {
  const { username } = JSON.parse(await readFile(new URL('config.json', import.meta.url), 'utf8'));
  const { user } = await graphql(`
    query ProfileActivity($login: String!) {
      user(login: $login) {
        login
        followers { totalCount }
        contributionsCollection {
          totalCommitContributions
          totalPullRequestContributions
          totalIssueContributions
          contributionCalendar {
            totalContributions
            weeks { contributionDays { date contributionCount contributionLevel } }
          }
        }
      }
    }
  `, { login: username });
  if (!user) throw new Error(`GitHub user ${username} was not found`);

  let cursor = null;
  let stars = 0;
  const repositories = [];
  const languages = new Map();

  do {
    const { user: { repositories: page } } = await graphql(`
      query PublicRepositories($login: String!, $cursor: String) {
        user(login: $login) {
          repositories(first: 50, after: $cursor, privacy: PUBLIC, ownerAffiliations: [OWNER]) {
            nodes {
              nameWithOwner
              isFork
              stargazerCount
              languages(first: 100) {
                edges { size node { name color } }
                pageInfo { hasNextPage endCursor }
              }
            }
            pageInfo { hasNextPage endCursor }
          }
        }
      }
    `, { login: username, cursor });
    for (const repo of page.nodes) {
      repositories.push(repo.nameWithOwner);
      stars += repo.stargazerCount;
      if (repo.isFork) continue;

      let languagePage = repo.languages;
      while (languagePage) {
        for (const { node: { name, color }, size } of languagePage.edges) {
          const previous = languages.get(name);
          languages.set(name, { name, color, size: (previous?.size ?? 0) + size });
        }
        if (!languagePage.pageInfo.hasNextPage) break;

        const [owner, name] = repo.nameWithOwner.split('/');
        const { repository } = await graphql(`
          query RepositoryLanguages($owner: String!, $name: String!, $cursor: String!) {
            repository(owner: $owner, name: $name) {
              languages(first: 100, after: $cursor) {
                edges { size node { name color } }
                pageInfo { hasNextPage endCursor }
              }
            }
          }
        `, { owner, name, cursor: languagePage.pageInfo.endCursor });
        languagePage = repository.languages;
      }
    }
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (cursor);

  const activity = user.contributionsCollection;
  const result = {
    username: user.login,
    calendar: activity.contributionCalendar,
    stats: {
      commits: activity.totalCommitContributions,
      pullRequests: activity.totalPullRequestContributions,
      issues: activity.totalIssueContributions,
      stars,
      repos: repositories.length,
      followers: user.followers.totalCount,
    },
    repositories: repositories.sort(),
    languages: [...languages.values()].sort((a, b) => b.size - a.size || a.name.localeCompare(b.name, 'en')),
  };

  const directory = new URL('data/', import.meta.url);
  const temporary = new URL(`github.${process.pid}.tmp`, directory);
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(temporary, `${JSON.stringify(result, null, 2)}\n`);
    await rename(temporary, new URL('github.json', directory));
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(`Saved GitHub data for ${user.login} to profile/data/github.json.`);
}
