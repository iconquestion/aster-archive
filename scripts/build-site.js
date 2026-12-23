const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const prettier = require('prettier');
const { currentLevel, status, updates } = require('../data/updates.json');

const labels = new Map([
  ['level', 'New Level'],
  ['rework', 'Rework'],
  ['improvement', 'Improvement'],
  ['fix', 'Fix'],
  ['infrastructure', 'Infrastructure'],
]);

function escape(text) {
  assert(typeof text === 'string' && text.trim(), 'Expected non-empty text');
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function anchor(entry) {
  return (
    'release-' + (entry.from ? entry.from + '-to-' + entry.date : entry.date)
  );
}

function time(date) {
  assert(
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      new Date(date).toISOString().startsWith(date),
    'Invalid date: ' + date
  );
  return `<time datetime="${date}">${date}</time>`;
}

function article(entry) {
  const { date, from, types, title, intro, changes, statusLink } = entry;
  assert(!from || from < date);
  assert(types.length && changes.length, title);
  const badges = types.map((type) => {
    assert(labels.has(type), 'Unknown update type: ' + type);
    return `<span class="tag tag-${type}">${labels.get(type)}</span>`;
  });
  return `<article class="paper entry" id="${anchor(entry)}">
    <div class="d-flex align-items-center flex-wrap gap-2">
      <span class="date">${from ? time(from) + ' – ' : ''}${time(date)}</span>
      ${badges.join('')}
    </div>
    <h2>${escape(title)}</h2>
    ${intro ? `<p class="intro">${escape(intro)}</p>` : ''}
    <ul>${changes.map((change) => `<li>${escape(change)}</li>`).join('')}</ul>
    ${statusLink ? '<a href="/status/" class="d-inline-block mt-3">查看运行状态 ↗︎</a>' : ''}
  </article>`;
}

// Keep the rest of each static page editable and check the same output in CI.
async function render(file, sections) {
  const filepath = path.join(__dirname, '..', 'public', file);
  const before = await fs.readFile(filepath, 'utf8');
  let html = before;
  for (const [key, content] of Object.entries(sections)) {
    const start = `<!-- generated:${key} -->`;
    const end = `<!-- /generated:${key} -->`;
    const left = html.indexOf(start);
    const right = html.indexOf(end);
    assert(left >= 0 && right > left, 'Missing section: ' + key);
    html =
      html.slice(0, left + start.length) +
      '\n' +
      content +
      '\n' +
      html.slice(right);
  }
  const after = await prettier.format(html, {
    filepath,
    ...(await prettier.resolveConfig(filepath)),
  });
  if (before === after) return;
  if (process.argv.includes('--check')) {
    throw new Error(file + ' is out of date. Run npm run build:site');
  }
  await fs.writeFile(filepath, after);
}

async function build() {
  assert(Number.isInteger(currentLevel) && currentLevel > 0);
  assert(
    updates.length &&
      updates.every((item, i) => !i || item.date <= updates[i - 1].date),
    'List updates newest first'
  );
  assert.equal(
    new Set(updates.map(anchor)).size,
    updates.length,
    'Duplicate release anchor'
  );
  const latest = updates[0];
  const timeline = updates.map(article).join('\n');
  const milestones = updates
    .filter((entry) => entry.milestone)
    .map(
      (entry) =>
        `<li><a href="#${anchor(entry)}">${time(entry.date)}<span>${escape(entry.milestone)}</span></a></li>`
    );
  await render('index.html', {
    progress: `<h2 class="eyebrow">Progress</h2>
      <p class="level"><strong>${currentLevel}</strong> 关已开放</p>
      <p class="small">${escape(status)}</p>
      <a class="latest" href="/updates/#${anchor(latest)}">
        <span class="date">Last Update · ${time(latest.date)}</span>
        <span>${escape(latest.title)} →</span>
      </a>`,
  });
  await render('updates/index.html', {
    timeline,
    overview: `<section class="paper p-4 mb-4">
      <h2>项目概览</h2>
      <dl class="overview">
        <dt>开放关卡</dt><dd>${currentLevel} 关</dd>
        <dt>开发状态</dt><dd>${escape(status)}</dd>
        <dt>项目启动</dt><dd>${time(updates.at(-1).date)}</dd>
        <dt>最近更新</dt><dd>${time(latest.date)}</dd>
      </dl>
    </section>
    <section class="paper p-4 mb-4">
      <h2>里程碑</h2>
      <ol class="milestones">${milestones.join('')}</ol>
    </section>`,
  });
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
