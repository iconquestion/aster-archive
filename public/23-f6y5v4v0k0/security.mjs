import { decryptArchive } from './archive.mjs';

const ENVIRONMENT_CHECK_ENABLED = true;
const VISITOR_CAN_READ_ARCHIVE = false;
const MAX_PAUSE_MS = 250;
const MAX_VIEWPORT_GAP = 160;

const environment = document.getElementById('environment-status');
const identity = document.getElementById('identity-status');
const result = document.getElementById('access-status');
const archive = document.getElementById('archive');
let interferenceDetected = false;

function reportInterference(reason) {
  if (interferenceDetected) return;
  interferenceDetected = true;
  try {
    localStorage.clear();
  } catch (error) {
    console.warn('[Security Office] 无法清理本地存储。', error);
  }
  environment.textContent = `异常：${reason}`;
  result.textContent = '拒绝访问，已清除本地存储。';
  archive.hidden = true;
  archive.textContent = '';
}

function checkViewport() {
  const widthGap = Math.abs(window.outerWidth - window.innerWidth);
  const heightGap = Math.abs(window.outerHeight - window.innerHeight);
  if (widthGap > MAX_VIEWPORT_GAP || heightGap > MAX_VIEWPORT_GAP) {
    reportInterference('窗口尺寸发生变化');
  }
}

function protectEnvironment() {
  document.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (
      key === 'f12' ||
      ((event.ctrlKey || event.metaKey) &&
        ((event.shiftKey && ['i', 'j', 'c'].includes(key)) || key === 'u'))
    ) {
      event.preventDefault();
    }
  });
  document.addEventListener('contextmenu', (event) => event.preventDefault());

  const started = performance.now();
  // eslint-disable-next-line no-debugger -- 这是本关的反调试检查。
  debugger;
  if (performance.now() - started > MAX_PAUSE_MS) {
    reportInterference('程序执行被暂停');
  }

  checkViewport();
  window.addEventListener('resize', checkViewport);

  // 某些开发者工具渲染对象时会读取这个 getter。
  const probe = new Image();
  Object.defineProperty(probe, 'id', {
    get() {
      reportInterference('控制台探针被触发');
      return 'security-probe';
    },
  });
  console.log(probe);
}

async function verifyAccess() {
  identity.textContent = VISITOR_CAN_READ_ARCHIVE
    ? '访客（已授予机密档案权限）'
    : '访客（无机密档案权限）';

  if (ENVIRONMENT_CHECK_ENABLED) protectEnvironment();
  if (interferenceDetected) return;
  environment.textContent = '通过';

  if (!VISITOR_CAN_READ_ARCHIVE) {
    result.textContent = '拒绝访问：当前身份无权查阅机密档案。';
    return;
  }

  try {
    const response = await fetch('/api/23', { cache: 'no-store' });
    if (!response.ok) throw new Error('档案请求失败');
    const plaintext = await decryptArchive(await response.json());
    if (interferenceDetected) return;
    archive.textContent = plaintext;
    archive.hidden = false;
    result.textContent = '核验通过，机密档案已解密。';
  } catch (error) {
    if (interferenceDetected) return;
    console.error('[Security Office] 档案读取失败。', error);
    result.textContent = '档案读取失败，请重新加载。';
  }
}

verifyAccess();
