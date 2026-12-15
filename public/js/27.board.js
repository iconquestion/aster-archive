const grid = document.querySelector('#grid');
const drawing = grid.querySelector('svg');
const matrices = document.querySelector('#matrices');
const digits = document.querySelector('#digits');
const submission = document.querySelector('#submission');
const submitButton = submission.querySelector('button');
const result = document.querySelector('#result');
let submitting = false;
const palette = document.querySelector('#palette');
const send = document.querySelector('#send');
const path = document.querySelector('#path');
const undo = document.querySelector('#undo');
const notice = document.querySelector('#notice');
const inks = ['#1965cc', '#00845f', '#ca3455', '#d77800'];
const storageKey = 'aa.27.board.v1';
const historyByMatrix = Array.from({ length: 6 }, () => []);
let matrix = 0;
let ink = 0;
let start = null;

function blank() {
  return { selected: 0, marks: {}, arrows: [], visited: [] };
}
let boards = Array.from({ length: 6 }, blank);
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (Array.isArray(saved) && saved.length === boards.length) boards = saved;
} catch {
  notice.textContent = '无法读取本地草稿。';
}
let board = boards[matrix];

const x = (i) => (i % 9) + 1;
const y = (i) => Math.floor(i / 9) + 1;

function button(parent, label, action) {
  const el = document.createElement('button');
  el.type = 'button';
  el.setAttribute('aria-label', label);
  el.title = label;
  if (action) el.onclick = action;
  parent.append(el);
  return el;
}

boards.forEach((draft, i) => {
  function activate() {
    matrix = i;
    board = boards[i];
    notice.textContent = '';
    render();
  }
  const tab = button(matrices, `矩阵 ${i + 1}`, activate);
  tab.className = 'btn btn-outline-primary';
  tab.textContent = i + 1;

  const input = document.createElement('input');
  input.className = 'form-control text-center';
  input.setAttribute('aria-label', `矩阵 ${i + 1} 的答案`);
  input.setAttribute('form', 'submission');
  input.inputMode = 'numeric';
  input.maxLength = 1;
  input.pattern = '[0-9]';
  input.required = true;
  input.placeholder = '·';
  input.value = draft.digit ?? '';
  input.onfocus = activate;
  input.onclick = () => input.select();
  input.oninput = () => {
    input.value = input.value.replace(/[^0-9]/g, '');
    boards[i].digit = input.value;
    result.textContent = '';
    save();
  };
  digits.append(input);
});

['蓝色', '绿色', '红色', '橙色'].forEach((label, i) => {
  const swatch = button(palette, label, () => {
    ink = i;
    render();
  });
  swatch.style.setProperty('--ink', inks[i]);
});

for (const axis of document.querySelectorAll('#columns, #rows')) {
  for (let n = 1; n <= 9; n++) {
    const tick = document.createElement('span');
    tick.textContent = n;
    axis.append(tick);
  }
}
const cells = Array.from({ length: 81 }, (_, i) => {
  const cell = button(grid, `(${x(i)}, ${y(i)})`);
  cell.dataset.index = i;
  return cell;
});

// Each cell spans 40 SVG units. Leave room at both ends for the next arrow.
function arrow(from, to, color) {
  const dx = (x(to) - x(from)) * 40;
  const dy = (y(to) - y(from)) * 40;
  const end = Math.hypot(dx, dy) - 5;
  const line = document.createElementNS(drawing.namespaceURI, 'path');
  line.setAttribute(
    'transform',
    `translate(${x(from) * 40 - 20} ${y(from) * 40 - 20}) rotate(${(Math.atan2(dy, dx) * 180) / Math.PI})`
  );
  line.setAttribute('d', `M5 0 H${end} m-9 -5 l9 5 -9 5`);
  line.setAttribute('stroke', inks[color]);
  line.setAttribute('stroke-width', 3);
  line.setAttribute('fill', 'none');
  drawing.append(line);
}

function draw(to) {
  drawing.replaceChildren();
  for (const edge of board.arrows) arrow(...edge);
  if (start !== null && to != null && start !== to) arrow(start, to, ink);
}

function readAnswer() {
  return boards.map((item) => item.digit).join('');
}

function updateSubmit() {
  submitButton.disabled = submitting || !/^[0-9]{6}$/.test(readAnswer());
}

submission.onsubmit = async (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;
  const answer = readAnswer();
  submitting = true;
  updateSubmit();
  try {
    const response = await fetch('/api/27', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answer }),
    });
    const data = await response.json();
    if (answer !== readAnswer()) return;
    result.textContent = data.success
      ? `Flag: ${data.flag}`
      : data.message || '提交失败，请重试。';
  } catch {
    if (answer === readAnswer()) result.textContent = '提交失败，请重试。';
  } finally {
    submitting = false;
    updateSubmit();
  }
};

function render() {
  updateSubmit();
  [...matrices.children].forEach((tab, i) => {
    tab.classList.toggle('active', i === matrix);
    tab.setAttribute('aria-pressed', i === matrix);
  });
  [...palette.children].forEach((el, i) =>
    el.setAttribute('aria-pressed', ink === i)
  );
  cells.forEach((cell, i) => {
    cell.style.setProperty('--mark', inks[board.marks[i]] || 'white');
    cell.classList.toggle('visited', board.visited.includes(i));
    cell.setAttribute('aria-pressed', i === board.selected);
    cell.tabIndex = i === board.selected ? 0 : -1;
  });
  undo.disabled = !historyByMatrix[matrix].length;
  path.textContent = `/api/27/${matrix + 1}/${x(board.selected)}/${y(board.selected)}`;
  draw();
}

function save() {
  render();
  try {
    localStorage.setItem(storageKey, JSON.stringify(boards));
  } catch {
    notice.textContent = '草稿仅在本次打开页面期间保留。';
  }
}

function remember(clear = false) {
  const { marks, arrows, visited } = board;
  historyByMatrix[matrix].push(
    structuredClone(clear ? { marks, arrows, visited } : { marks, arrows })
  );
}
undo.onclick = () => {
  Object.assign(board, historyByMatrix[matrix].pop());
  save();
};
document.querySelector('#clear').onclick = () => {
  remember(true);
  Object.assign(board, blank());
  save();
};

function select(i) {
  board.selected = i;
  cells[i].focus({ preventScroll: true });
  save();
}
function mark(i) {
  remember();
  if (board.marks[i] === ink) delete board.marks[i];
  else board.marks[i] = ink;
  select(i);
}

grid.oncontextmenu = (event) => {
  event.preventDefault();
  if (event.target.dataset.index !== undefined)
    mark(Number(event.target.dataset.index));
};

function hit(event) {
  const cell = document.elementFromPoint(event.clientX, event.clientY);
  return cell?.parentElement === grid ? Number(cell.dataset.index) : null;
}
grid.onpointerdown = (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  start = hit(event);
  if (start !== null) grid.setPointerCapture(event.pointerId);
};
grid.onpointermove = (event) => {
  if (start !== null && event.isPrimary) draw(hit(event));
};
grid.onpointerup = (event) => {
  if (start === null || !event.isPrimary) return;
  const from = start;
  const to = hit(event);
  start = null;
  if (to === null) return draw();
  if (from !== to) {
    remember();
    const index = board.arrows.findIndex(([a, b]) => a === from && b === to);
    if (index === -1) board.arrows.push([from, to, ink]);
    else board.arrows.splice(index, 1);
  }
  select(to);
};
grid.onlostpointercapture = () => {
  start = null;
  draw();
};

send.onclick = async () => {
  const i = board.selected;
  const url = path.textContent;
  if (!board.visited.includes(i)) board.visited.push(i);
  notice.textContent = `已发送 GET ${url}`;
  save();
  send.disabled = true;
  try {
    await fetch(url);
  } catch {
    notice.textContent = '网络请求失败，请重试。';
  } finally {
    send.disabled = false;
  }
};

grid.onkeydown = (event) => {
  const i = board.selected;
  const moves = {
    ArrowLeft: x(i) > 1 ? -1 : 0,
    ArrowRight: x(i) < 9 ? 1 : 0,
    ArrowUp: y(i) > 1 ? -9 : 0,
    ArrowDown: y(i) < 9 ? 9 : 0,
  };
  if (event.key === 'Enter') send.click();
  else if (event.key === ' ') mark(i);
  else if (Object.hasOwn(moves, event.key)) select(i + moves[event.key]);
  else return;
  event.preventDefault();
};
document.addEventListener('keydown', (event) => {
  if (
    (event.ctrlKey || event.metaKey) &&
    event.key.toLowerCase() === 'z' &&
    !event.target.closest('form, input')
  ) {
    event.preventDefault();
    undo.click();
  }
});
render();
