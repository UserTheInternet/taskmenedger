import { getPeriodColumns, weekRangeLabel, fromIsoDate, toIsoDate, getWeekDates } from '../utils/date.js';
import { getTasksForPeriod } from '../storage/vaultIndex.js';

const TODAY_ISO = toIsoDate(new Date());

function esc(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function colorFromName(name) {
  const palette = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#22c55e', '#06b6d4', '#f97316'];
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

function matchesSearch(task, query) {
  if (!query) return true;
  const q = query.toLowerCase();
  return (task.title || '').toLowerCase().includes(q) || (task.assignee || '').toLowerCase().includes(q);
}

export function renderApp(state, index) {
  document.body.setAttribute('data-theme', state.ui.theme);
  document.body.classList.toggle('pomodoro-open', !!state.pomodoroOpen);
  document.body.classList.toggle('sidebar-collapsed', !!state.sidebarCollapsed);
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute('content', state.ui.theme === 'dark' ? '#0f1115' : '#ffffff');
  const themeBtn = document.getElementById('themeBtn');
  if (themeBtn) themeBtn.textContent = state.ui.theme === 'dark' ? '☀️' : '🌙';

  // Sidebar nav active
  document.querySelectorAll('#sidebarNav .nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.ui.tab);
  });

  // Mode buttons
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === state.ui.mode);
  });
  document.getElementById('datePicker').value = state.ui.selectedDate;

  // Title + range
  renderTitleAndRange(state);

  // Quick add placeholder
  const quick = document.getElementById('quickAddInput');
  if (state.ui.tab === 'team') quick.placeholder = 'Иван / Подготовить отчёт (Enter)';
  else if (state.ui.tab === 'someday') quick.placeholder = 'Идея в Someday (Enter)';
  else quick.placeholder = 'Быстрое добавление задачи (Enter)';

  // Employee list in sidebar
  renderEmployees(state, index);

  // Board content
  renderBoard(state, index);

  // Someday section (always shown except when tab=someday and we render it as main)
  renderSomeday(state, index);

  // Pomodoro
  renderPomodoro(state);

  // Modal datalist
  syncEmployeeDatalist(index);
}

function renderTitleAndRange(state) {
  const titleEl = document.getElementById('viewTitle');
  const rangeEl = document.getElementById('rangeLabel');

  let title = 'Мои задачи';
  if (state.ui.tab === 'team') title = 'Команда';
  if (state.ui.tab === 'someday') title = 'Когда-нибудь';

  let range = '';
  if (state.ui.tab !== 'someday') {
    const d = fromIsoDate(state.ui.selectedDate);
    if (state.ui.mode === 'day') {
      range = formatHumanDate(d);
    } else if (state.ui.mode === 'week') {
      range = `Неделя · ${weekRangeLabel(state.ui.selectedDate)}`;
    } else {
      range = `Месяц · ${d.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}`;
    }
  }

  titleEl.textContent = title;
  rangeEl.textContent = range;
}

function formatHumanDate(d) {
  return d.toLocaleDateString('ru-RU', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
}

function renderEmployees(state, index) {
  const list = document.getElementById('employeeList');
  list.innerHTML = '';

  const counts = new Map();
  index.tasks.forEach((t) => {
    if (!t.assignee) return;
    counts.set(t.assignee, (counts.get(t.assignee) || 0) + 1);
  });
  index.someday.forEach((t) => {
    if (!t.assignee) return;
    counts.set(t.assignee, (counts.get(t.assignee) || 0) + 1);
  });

  if (!index.employees.length) {
    list.innerHTML = '<li class="status" style="padding:0 6px;">Нет сотрудников</li>';
    return;
  }

  index.employees.forEach((name) => {
    const li = document.createElement('li');
    li.className = 'employee-row';
    if (state.ui.tab === 'team' && state.ui.employeeFilter === name) li.classList.add('active');
    li.dataset.employee = name;
    li.innerHTML = `
      <span class="employee-avatar" style="background:${colorFromName(name)}">${esc(initials(name) || '·')}</span>
      <span class="employee-name">${esc(name)}</span>
      <span class="employee-count">${counts.get(name) || 0}</span>
      <button class="employee-remove" type="button" data-remove-employee="${esc(name)}" title="Удалить">×</button>
    `;
    list.appendChild(li);
  });
}

function syncEmployeeDatalist(index) {
  const dl = document.getElementById('modalAssigneeList');
  if (!dl) return;
  dl.innerHTML = index.employees.map((n) => `<option value="${esc(n)}"></option>`).join('');
}

function renderBoard(state, index) {
  const board = document.getElementById('board');
  board.innerHTML = '';

  if (!state.vaultHandle) {
    board.style.gridTemplateColumns = '1fr';
    board.innerHTML = `
      <div class="empty-state">
        <span class="emoji">📂</span>
        <h3>Нужно подключить Vault</h3>
        <p>Это папка, в которой задачи будут храниться как Markdown-файлы. Откройте боковую панель и нажмите «Выбрать Vault». Подойдёт пустая или существующая папка Obsidian-vault.</p>
      </div>`;
    return;
  }

  if (state.ui.tab === 'someday') {
    renderSomedayMain(state, index, board);
    return;
  }

  if (state.ui.tab === 'my') {
    renderMyTasksBoard(state, index, board);
    return;
  }

  renderTeamBoard(state, index, board);
}

function renderMyTasksBoard(state, index, board) {
  const columns = getPeriodColumns(state.ui.mode, state.ui.selectedDate);
  const cols = Math.min(columns.length, state.ui.mode === 'month' ? 7 : 7);
  const minColWidth = state.ui.mode === 'month' ? 160 : 200;
  board.style.gridTemplateColumns = `repeat(auto-fit, minmax(${minColWidth}px, 1fr))`;
  if (state.ui.mode === 'day') board.style.gridTemplateColumns = 'minmax(280px, 720px)';

  const tasks = getTasksForPeriod(index, state.ui.mode, state.ui.selectedDate)
    .filter((t) => matchesSearch(t, state.ui.search));

  columns.forEach((column) => {
    const colTasks = tasks.filter((t) => t.dueDate === column.key);
    board.appendChild(buildDateColumn(column, colTasks));
  });
}

function renderTeamBoard(state, index, board) {
  let employees = index.employees.length ? [...index.employees] : ['Без сотрудника'];
  if (state.ui.employeeFilter) employees = [state.ui.employeeFilter];

  board.style.gridTemplateColumns = `repeat(auto-fit, minmax(240px, 1fr))`;

  const tasks = getTasksForPeriod(index, state.ui.mode, state.ui.selectedDate)
    .filter((t) => matchesSearch(t, state.ui.search));

  employees.forEach((name) => {
    const colTasks = tasks.filter((t) => (t.assignee || 'Без сотрудника') === name);
    board.appendChild(buildEmployeeColumn(name, colTasks));
  });
}

function renderSomedayMain(state, index, board) {
  const tasks = (index.someday || []).filter((t) => matchesSearch(t, state.ui.search));
  board.style.gridTemplateColumns = '1fr';
  const wrap = document.createElement('div');
  wrap.className = 'column';
  wrap.dataset.dropZone = 'someday';
  wrap.innerHTML = `
    <header class="column-header">
      <h3 class="column-title">💡 Когда-нибудь</h3>
      <span class="column-count">${tasks.length}</span>
    </header>
    <div class="task-list"></div>
    <div class="inline-input-wrap">
      <span class="inline-input-icon">+</span>
      <input class="inline-input" data-add-someday="1" type="text" placeholder="Добавить идею" />
    </div>`;
  const list = wrap.querySelector('.task-list');
  if (!tasks.length) {
    list.innerHTML = '<div class="column-empty">Идей пока нет</div>';
  } else {
    tasks.forEach((t) => list.appendChild(taskNode(t)));
  }
  board.appendChild(wrap);
}

function buildDateColumn(column, tasks) {
  const el = document.createElement('section');
  el.className = 'column';
  el.dataset.dropZone = 'date';
  el.dataset.date = column.key;

  const date = fromIsoDate(column.key);
  const isToday = column.key === TODAY_ISO;
  const dow = date.getDay();
  const isWeekend = dow === 0 || dow === 6;
  if (isToday) el.classList.add('today');
  if (isWeekend) el.classList.add('weekend');

  const dayName = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][dow];
  const dayNum = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');

  el.innerHTML = `
    <header class="column-header">
      <h3 class="column-title">${dayName}<span class="day-num">${dayNum}.${month}</span>${isToday ? ' · сегодня' : ''}</h3>
      <span class="column-count">${tasks.length}</span>
    </header>
    <div class="task-list"></div>
    <div class="inline-input-wrap">
      <span class="inline-input-icon">+</span>
      <input class="inline-input" data-add-date="${column.key}" type="text" placeholder="Добавить задачу" />
    </div>`;

  const list = el.querySelector('.task-list');
  if (!tasks.length) list.innerHTML = '<div class="column-empty">—</div>';
  else tasks.forEach((task) => list.appendChild(taskNode(task)));
  return el;
}

function buildEmployeeColumn(name, tasks) {
  const el = document.createElement('section');
  el.className = 'column';
  el.dataset.dropZone = 'employee';
  el.dataset.employee = name;
  el.innerHTML = `
    <header class="column-header">
      <h3 class="column-title">
        <span class="employee-avatar" style="background:${colorFromName(name)}; width:20px; height:20px; font-size:10px;">${esc(initials(name) || '·')}</span>
        ${esc(name)}
      </h3>
      <span class="column-count">${tasks.length}</span>
    </header>
    <div class="task-list"></div>
    <div class="inline-input-wrap">
      <span class="inline-input-icon">+</span>
      <input class="inline-input" data-add-employee="${esc(name)}" type="text" placeholder="Добавить задачу" />
    </div>`;
  const list = el.querySelector('.task-list');
  if (!tasks.length) list.innerHTML = '<div class="column-empty">Нет задач</div>';
  else tasks.forEach((task) => list.appendChild(taskNode(task)));
  return el;
}

export function taskNode(task) {
  const item = document.createElement('div');
  item.className = `task${task.done ? ' done' : ''}`;
  item.draggable = true;
  item.dataset.taskId = task.id;

  const meta = [];
  if (task.assignee) meta.push(`<span class="assignee-chip">${esc(task.assignee)}</span>`);
  if (task.dueDate) {
    const d = fromIsoDate(task.dueDate);
    meta.push(`<span>${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}</span>`);
  }

  item.innerHTML = `
    <input type="checkbox" class="task-checkbox" data-toggle ${task.done ? 'checked' : ''} />
    <div class="task-body" data-edit>
      <div class="task-title">${esc(task.title)}</div>
      ${meta.length ? `<div class="task-meta">${meta.join('')}</div>` : ''}
    </div>
    <div class="task-actions">
      <button class="task-action" type="button" data-edit-btn title="Редактировать">✎</button>
      <button class="task-action danger" type="button" data-delete-btn title="Удалить">🗑</button>
    </div>`;
  return item;
}

function renderSomeday(state, index) {
  // Don't show duplicate someday on the someday tab itself
  const zone = document.getElementById('somedayZone');
  if (state.ui.tab === 'someday' || !state.vaultHandle) {
    zone.classList.add('hidden');
    return;
  }
  zone.classList.remove('hidden');

  const tasks = (index.someday || []).filter((t) => matchesSearch(t, state.ui.search));
  document.getElementById('somedayCount').textContent = tasks.length;
  const list = document.getElementById('somedayList');
  list.innerHTML = '';
  if (!tasks.length) {
    list.innerHTML = '<div class="column-empty">Сюда можно перетаскивать задачи без даты</div>';
    return;
  }
  tasks.forEach((t) => list.appendChild(taskNode(t)));
}

function renderPomodoro(state) {
  const p = state.pomodoro;
  const total = durationByMode(p.mode, p.settings);
  const mm = String(Math.floor(p.secondsLeft / 60)).padStart(2, '0');
  const ss = String(p.secondsLeft % 60).padStart(2, '0');
  document.getElementById('pomodoroTime').textContent = `${mm}:${ss}`;
  document.getElementById('pomodoroToggleBtn').textContent = p.running ? 'Пауза' : 'Старт';
  document.getElementById('pomodoroModeLabel').textContent = p.mode === 'focus' ? 'Фокус' : p.mode === 'short' ? 'Короткий перерыв' : 'Длинный перерыв';
  document.getElementById('pomodoroSoundBtn').textContent = p.settings.sound ? '🔔' : '🔕';
  document.getElementById('pomodoroCycles').textContent = `Цикл ${p.cyclesDone % p.settings.cycles} / ${p.settings.cycles}`;

  const ring = document.getElementById('pomodoroRing');
  if (ring) {
    const C = 2 * Math.PI * 54;
    ring.setAttribute('stroke-dasharray', String(C));
    const ratio = total > 0 ? Math.max(0, Math.min(1, p.secondsLeft / total)) : 0;
    ring.setAttribute('stroke-dashoffset', String(C * (1 - ratio)));
  }

  document.getElementById('focusInput').value = p.settings.focus;
  document.getElementById('shortInput').value = p.settings.short;
  document.getElementById('longInput').value = p.settings.long;
  document.getElementById('cyclesInput').value = p.settings.cycles;
  document.getElementById('pomodoroSettings').classList.toggle('hidden', !state.pomodoroSettingsOpen);
}

function durationByMode(mode, s) {
  if (mode === 'short') return s.short * 60;
  if (mode === 'long') return s.long * 60;
  return s.focus * 60;
}
