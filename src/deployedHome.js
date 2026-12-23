const fs = require('node:fs');
const path = require('node:path');

// deploy-release.sh atomically replaces "current" on activation and rollback.
// Reading the link itself keeps the timestamp stable across process restarts.
function deployedHome(root = path.resolve(__dirname, '..')) {
  const releases = path.dirname(root);
  if (path.basename(releases) !== 'releases') return null;

  const current = path.resolve(releases, '..', 'current');
  try {
    const link = fs.lstatSync(current);
    if (!link.isSymbolicLink() || fs.realpathSync(current) !== root)
      return null;
    const local = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Shanghai',
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(link.mtime);
    const stamp = `<span class="build">Last Build · <time datetime="${link.mtime.toISOString()}">${local} (UTC+8)</time></span>`;
    return fs
      .readFileSync(path.join(root, 'public/index.html'), 'utf8')
      .replace('<!-- deployment-time -->', stamp);
  } catch {
    // Local checkouts and incomplete release metadata use express.static.
    return null;
  }
}

module.exports = { deployedHome };
