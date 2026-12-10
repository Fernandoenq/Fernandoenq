import fs from 'node:fs';
import path from 'node:path';
import { ArcadeRenderer } from 'pacman-contribution-graph';

const USERNAME = process.env.GITHUB_USER_NAME || 'Fernandoenq';
const TOKEN = process.env.GH_PAT || process.env.GITHUB_TOKEN;

if (!TOKEN) {
  console.error('Missing GITHUB_TOKEN or GH_PAT environment variable.');
  process.exit(1);
}

function percentile(sortedArr, p) {
  if (sortedArr.length === 0) return 0;
  const idx = Math.min(sortedArr.length - 1, Math.floor(sortedArr.length * p));
  return sortedArr[idx];
}

// Wrap global fetch to normalize outlier-skewed GitHub quartiles using true active-day percentiles
const originalFetch = globalThis.fetch;
let loggedOnce = false;

globalThis.fetch = async (url, options) => {
  const res = await originalFetch(url, options);
  const urlStr = typeof url === 'string' ? url : url.toString();

  if (urlStr.includes('api.github.com/graphql')) {
    const json = await res.json();
    const weeks = json?.data?.user?.contributionsCollection?.contributionCalendar?.weeks;

    if (Array.isArray(weeks)) {
      const allDays = weeks.flatMap((w) => w.contributionDays || []);
      const activeCounts = allDays
        .map((d) => d.contributionCount)
        .filter((c) => c > 0)
        .sort((a, b) => a - b);

      const totalCommits = activeCounts.reduce((acc, c) => acc + c, 0);
      const q1Max = Math.max(1, percentile(activeCounts, 0.30)); // bottom 30% of active days
      const q2Max = Math.max(q1Max + 1, percentile(activeCounts, 0.62)); // 30% - 62%
      const q3Max = Math.max(q2Max + 1, percentile(activeCounts, 0.82)); // 62% - 82% -> top 18% become Power Pellets!

      const dist = { NONE: 0, FIRST_QUARTILE: 0, SECOND_QUARTILE: 0, THIRD_QUARTILE: 0, FOURTH_QUARTILE: 0 };

      for (const week of weeks) {
        for (const day of week.contributionDays) {
          const c = day.contributionCount;
          if (c <= 0) {
            day.contributionLevel = 'NONE';
          } else if (c <= q1Max) {
            day.contributionLevel = 'FIRST_QUARTILE';
          } else if (c <= q2Max) {
            day.contributionLevel = 'SECOND_QUARTILE';
          } else if (c <= q3Max) {
            day.contributionLevel = 'THIRD_QUARTILE';
          } else {
            day.contributionLevel = 'FOURTH_QUARTILE';
          }
          dist[day.contributionLevel]++;
        }
      }

      if (!loggedOnce) {
        loggedOnce = true;
        console.log(`✅ Loaded ${totalCommits} real contributions across ${activeCounts.length} active days for @${USERNAME}`);
        console.log(`📊 Percentile thresholds -> Q1: 1..${q1Max}, Q2: ${q1Max + 1}..${q2Max}, Q3: ${q2Max + 1}..${q3Max}, Q4 (Power Pellets): >=${q3Max + 1}`);
        console.log(`🕹️ Calibrated board distribution:`, dist);
      }
    }

    return new Response(JSON.stringify(json), {
      status: res.status,
      statusText: res.statusText,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return res;
};

function renderPacmanSvg(theme) {
  return new Promise((resolve, reject) => {
    let svgOutput = '';
    const renderer = new ArcadeRenderer({
      game: 'pacman',
      platform: 'github',
      username: USERNAME,
      gameTheme: theme,
      playerStyle: 'opportunistic',
      showMonthLabels: true,
      githubSettings: {
        accessToken: TOKEN,
      },
      svgCallback: (svg) => {
        svgOutput = svg;
      },
      gameOverCallback: () => {
        resolve(svgOutput);
      },
      pointsIncreasedCallback: () => {},
    });
    renderer.start().catch(reject);
  });
}

const outDir = path.resolve('dist');
fs.mkdirSync(outDir, { recursive: true });

console.log('🎨 Rendering Light theme SVG...');
const lightSvg = await renderPacmanSvg('github');
fs.writeFileSync(path.join(outDir, 'pacman-contribution-graph.svg'), lightSvg, 'utf8');

console.log('🎨 Rendering Dark theme SVG...');
const darkSvg = await renderPacmanSvg('github-dark');
fs.writeFileSync(path.join(outDir, 'pacman-contribution-graph-dark.svg'), darkSvg, 'utf8');

console.log('🚀 Successfully wrote dist/pacman-contribution-graph.svg and dist/pacman-contribution-graph-dark.svg');
