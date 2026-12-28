// 构建独立发布产物到 dist/：
// 用 esbuild 将 src/index.js 打包为单文件 dist/server.cjs，复制 public/ 与前端依赖到 dist/assets/，
// 并写入第三方许可 THIRD-PARTY.txt 与当前提交号 REVISION。
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const vendorFiles = [
  'bootstrap/dist/css/bootstrap.css',
  'js-md5/build/md5-lite.min.js',
];

// Keep license texts for bundled dependencies, including nested package versions.
function notices(inputs) {
  const packages = new Set(['node_modules/bootstrap', 'node_modules/js-md5']);
  for (const file of Object.keys(inputs)) {
    const pkg = file.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/);
    if (pkg) packages.add(pkg[0]);
  }
  return [...packages]
    .sort()
    .map((dir) => {
      const { name, version, license } = require(
        path.join(root, dir, 'package.json')
      );
      const file = fs
        .readdirSync(dir)
        .find((f) => /^licen[cs]e(\..*)?$/i.test(f));
      return [
        name + '@' + version,
        license,
        file ? fs.readFileSync(path.join(dir, file), 'utf8') : '',
      ].join('\n');
    })
    .join('\n\n');
}

process.chdir(root);
const revision = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim();
fs.rmSync(dist, { recursive: true, force: true });
const { metafile } = esbuild.buildSync({
  entryPoints: ['src/index.js'],
  outfile: 'dist/server.cjs',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  minify: true,
  keepNames: true,
  metafile: true,
  // batch has a browser-only fallback for Node's EventEmitter.
  alias: { emitter: 'node:events' },
  // src resolves ../public and ../config. serve-index reads public/ beside its
  // module. Keep that directory private, separate from the site's public/.
  banner: {
    js: "const assetDir = require('node:path').join(__dirname, 'assets');",
  },
  define: { __dirname: 'assetDir' },
});
for (const item of ['public', 'LICENSE', 'LICENSE-CC-BY-NC-SA-4.0']) {
  fs.cpSync(item, path.join(dist, item), { recursive: true });
}
fs.cpSync('node_modules/serve-index/public', 'dist/assets/public', {
  recursive: true,
});
for (const file of vendorFiles) {
  fs.cpSync(path.join('node_modules', file), path.join(dist, 'assets', file));
}
fs.writeFileSync('dist/THIRD-PARTY.txt', notices(metafile.inputs));
fs.writeFileSync('dist/REVISION', revision + '\n');
