// Draws stats-light.svg and stats-dark.svg and refreshes the pull request list
// in README.md. No dependencies: Node and the GitHub API only.
import { readFileSync, writeFileSync } from "node:fs";

const LOGIN = process.env.LOGIN;
const headers = { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, "User-Agent": "profile-stats" };

async function request(url, options = {}) {
  const res = await fetch(url, { ...options, headers });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`${res.status} ${JSON.stringify(body.errors ?? body.message)}`);
  return body;
}

const query = `query($login: String!) {
  user(login: $login) {
    contributionsCollection { contributionCalendar {
      totalContributions
      weeks { firstDay contributionDays { contributionCount } }
    } }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes { stargazerCount }
    }
  }
}`;
const search = encodeURIComponent(`author:${LOGIN} type:pr is:public -user:${LOGIN}`);
const [{ data }, prs] = await Promise.all([
  request("https://api.github.com/graphql", {
    method: "POST",
    body: JSON.stringify({ query, variables: { login: LOGIN } }),
  }),
  request(`https://api.github.com/search/issues?q=${search}&sort=created&per_page=5`),
]);

const calendar = data.user.contributionsCollection.contributionCalendar;
const repos = data.user.repositories;
const stars = repos.nodes.reduce((sum, repo) => sum + repo.stargazerCount, 0);
const weeks = calendar.weeks.map((week) => ({
  day: week.firstDay,
  count: week.contributionDays.reduce((sum, day) => sum + day.contributionCount, 0),
}));

const format = (n) => n.toLocaleString("en-US");
const numbers = [
  [calendar.totalContributions, "contributions in the last year"],
  [stars, stars === 1 ? "star on my projects" : "stars on my projects"],
  [prs.total_count, prs.total_count === 1 ? "PR to another project" : "PRs to other projects"],
  [repos.totalCount, "public repositories"],
];

function draw({ text, muted, line, bar }) {
  const W = 840, H = 220, left = 24, right = W - 24, base = 184, tall = 84;
  const step = (right - left) / weeks.length;
  const max = Math.max(1, ...weeks.map((week) => week.count));
  const columns = [left, 268, 470, 660];
  const top = numbers.map(([value, label], i) => `
  <text x="${columns[i]}" y="48" font-size="28" font-weight="600" fill="${text}">${format(value)}</text>
  <text x="${columns[i]}" y="70" font-size="13" fill="${muted}">${label}</text>`).join("");
  const bars = weeks.map(({ count }, i) => {
    const h = count ? Math.max(3, (count / max) * tall) : 2;
    return `<rect x="${(left + i * step).toFixed(1)}" y="${(base - h).toFixed(1)}" width="${(step - 4).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${count ? bar : line}"/>`;
  }).join("\n  ");
  let last = "", lastX = -99;
  const months = weeks.map(({ day }, i) => {
    const month = new Date(`${day}T00:00:00Z`).toLocaleString("en-US", { month: "short", timeZone: "UTC" });
    const x = left + i * step;
    if (month === last) return "";
    last = month;
    if (x - lastX < 40 || x > right - 24) return "";
    lastX = x;
    return `<text x="${x.toFixed(1)}" y="204" font-size="12" fill="${muted}">${month}</text>`;
  }).join("");
  const label = numbers.map(([value, name]) => `${format(value)} ${name}`).join(", ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${label}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="8" fill="none" stroke="${line}"/>${top}
  ${bars}
  ${months}
</svg>
`;
}

writeFileSync("stats-light.svg", draw({ text: "#1f2328", muted: "#59636e", line: "#d1d9e0", bar: "#0b6e69" }));
writeFileSync("stats-dark.svg", draw({ text: "#f0f6fc", muted: "#9198a1", line: "#3d444d", bar: "#4fb8ae" }));

// Titles come from GitHub, so escape anything Markdown or HTML would read as markup.
const escape = (s) => s.replace(/`/g, "").replace(/[\\*_[\]<>|]/g, "\\$&").replace(/&/g, "&amp;");
const list = prs.items.map((pr) => {
  const repo = pr.repository_url.split("/repos/")[1];
  const state = pr.pull_request.merged_at ? "merged" : pr.state;
  return `- [${escape(repo)}](${pr.html_url}): ${escape(pr.title)} (${state})`;
}).join("\n");
const readme = readFileSync("README.md", "utf8");
const block = /(<!-- prs:start -->\n)[\s\S]*?(\n<!-- prs:end -->)/;
if (!block.test(readme)) throw new Error("README.md has no prs block");
if (list) writeFileSync("README.md", readme.replace(block, (_, a, b) => a + list + b));
console.log(numbers.map(([value, name]) => `${value} ${name}`).join("\n"));
