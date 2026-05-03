import { shiftDateByMode } from '../utils/date.js';

export function bindEvents(ctx) {
  const {
    state,
    persistUi,
    rerender,
    pickVault,
    addTask,
    addSomeday,
    addEmployee,
    removeEmployee,
    toggleTask,
    updateTask,
    deleteTask,
    moveTaskToDate,
    moveTaskToSomeday,
    moveTaskAssignee,
    importLegacy,
    togglePomodoro,
    resetPomodoro,
    savePomodoro,
    togglePomodoroSettings,
    togglePomodoroSound,
    togglePomodoroPanel,
    toast,
    openModal
  } = ctx;

  // Sidebar nav (tabs)
  document.getElementById('sidebarNav').addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-item');
    if (!btn) return;
    state.ui.tab = btn.dataset.tab;
    state.ui.employeeFilter = '';
    persistUi();
    rerender();
  });

  // Sidebar toggle (desktop collapse)
  document.getElementById('sidebarToggleBtn').addEventListener('click', () => {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    rerender();
  });
  // Mobile drawer
  document.getElementById('sidebarOpenBtn').addEventListener('click', () => {
    document.body.classList.toggle('sidebar-open');
  });
  // Close drawer when clicking a nav item on mobile
  document.getElementById('sidebar').addEventListener('click', (e) => {
    if (window.innerWidth <= 800 && e.target.closest('.nav-item')) {
      document.body.classList.remove('sidebar-open');
    }
  });

  // Mode switch
  document.getElementById('modeSwitch').addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-btn');
    if (!btn) return;
    state.ui.mode = btn.dataset.mode;
    persistUi();
    rerender();
  });

  document.getElementById('datePicker').addEventListener('change', (e) => {
    state.ui.selectedDate = e.target.value;
    persistUi();
    rerender();
  });

  document.getElementById('prevBtn').addEventListener('click', () => {
    state.ui.selectedDate = shiftDateByMode(state.ui.selectedDate, state.ui.mode, -1);
    persistUi();
    rerender();
  });
  document.getElementById('nextBtn').addEventListener('click', () => {
    state.ui.selectedDate = shiftDateByMode(state.ui.selectedDate, state.ui.mode, 1);
    persistUi();
    rerender();
  });
  document.getElementById('todayBtn').addEventListener('click', () => {
    const now = new Date();
    state.ui.selectedDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    persistUi();
    rerender();
  });

  document.getElementById('themeBtn').addEventListener('click', () => {
    state.ui.theme = state.ui.theme === 'dark' ? 'light' : 'dark';
    persistUi();
    rerender();
  });

  document.getElementById('pomodoroOpenBtn').addEventListener('click', () => {
    togglePomodoroPanel();
    rerender();
  });
  document.getElementById('pomodoroCloseBtn').addEventListener('click', () => {
    togglePomodoroPanel();
    rerender();
  });

  // Vault
  document.getElementById('pickVaultBtn').addEventListener('click', async () => {
    try {
      await pickVault();
      toast('Vault подключён', 'success');
    } catch (err) {
      if (err && err.name !== 'AbortError') toast('Не удалось подключить Vault: ' + (err.message || err), 'error');
    }
    rerender();
  });

  document.getElementById('importLegacyBtn').addEventListener('click', async () => {
    try {
      await importLegacy();
      toast('Импорт завершён', 'success');
    } catch (err) {
      toast('Импорт не удался: ' + (err.message || err), 'error');
    }
    rerender();
  });

  // Employees
  document.getElementById('addEmployeeBtn').addEventListener('click', async () => {
    const name = prompt('Имя сотрудника');
    if (!name || !name.trim()) return;
    await addEmployee(name.trim());
    toast(`Сотрудник «${name.trim()}» добавлен`, 'success');
    rerender();
  });

  document.getElementById('employeeList').addEventListener('click', async (e) => {
    const removeBtn = e.target.closest('[data-remove-employee]');
    if (removeBtn) {
      e.stopPropagation();
      const name = removeBtn.dataset.removeEmployee;
      if (!confirm(`Удалить сотрудника «${name}»? Задачи останутся, но без исполнителя.`)) return;
      await removeEmployee(name);
      toast(`Сотрудник «${name}» удалён`, 'info');
      rerender();
      return;
    }
    const row = e.target.closest('.employee-row');
    if (!row) return;
    state.ui.tab = 'team';
    state.ui.employeeFilter = (state.ui.employeeFilter === row.dataset.employee) ? '' : row.dataset.employee;
    persistUi();
    rerender();
  });

  // Search
  document.getElementById('searchInput').addEventListener('input', (e) => {
    state.ui.search = e.target.value || '';
    rerender();
  });

  // Quick add
  document.getElementById('quickAddInput').addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const value = e.target.value.trim();
    if (!value) return;

    if (state.ui.tab === 'team') {
      const slash = value.indexOf('/');
      if (slash <= 0) {
        toast('Используйте формат «Имя / Задача»', 'info');
        return;
      }
      const employee = value.slice(0, slash).trim();
      const title = value.slice(slash + 1).trim();
      if (!employee || !title) return;
      await addTask(title, state.ui.selectedDate, employee);
    } else if (state.ui.tab === 'someday') {
      await addSomeday(value);
    } else {
      await addTask(value, state.ui.selectedDate, '');
    }

    e.target.value = '';
    rerender();
  });

  // Someday input (the bottom zone)
  document.getElementById('somedayInput').addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const title = e.target.value.trim();
    if (!title) return;
    await addSomeday(title);
    e.target.value = '';
    rerender();
  });

  // Inline column inputs (date / employee / someday in main board)
  document.getElementById('board').addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const inp = e.target;
    const date = inp.dataset.addDate;
    const employee = inp.dataset.addEmployee;
    const someday = inp.dataset.addSomeday;
    if (!date && !employee && !someday) return;
    const title = inp.value.trim();
    if (!title) return;
    if (someday) await addSomeday(title);
    else await addTask(title, date || state.ui.selectedDate, employee || '');
    inp.value = '';
    rerender();
  });

  // Task interactions: checkbox toggles, edit btn opens modal, delete btn deletes,
  // body double-click edits inline, single click does nothing.
  document.body.addEventListener('click', async (e) => {
    const checkbox = e.target.closest('[data-toggle]');
    if (checkbox) {
      const task = checkbox.closest('.task');
      if (task) {
        await toggleTask(task.dataset.taskId);
        rerender();
      }
      return;
    }

    const editBtn = e.target.closest('[data-edit-btn]');
    if (editBtn) {
      e.stopPropagation();
      const task = editBtn.closest('.task');
      if (task) openModal(task.dataset.taskId);
      return;
    }

    const delBtn = e.target.closest('[data-delete-btn]');
    if (delBtn) {
      e.stopPropagation();
      const task = delBtn.closest('.task');
      if (!task) return;
      if (!confirm('Удалить задачу?')) return;
      await deleteTask(task.dataset.taskId);
      toast('Задача удалена', 'info');
      rerender();
      return;
    }
  });

  // Inline title edit on dblclick
  document.body.addEventListener('dblclick', (e) => {
    const body = e.target.closest('[data-edit]');
    if (!body) return;
    const taskEl = body.closest('.task');
    if (!taskEl) return;
    openModal(taskEl.dataset.taskId);
  });

  // Drag and drop
  let dragId = null;
  let dragOverEl = null;

  document.body.addEventListener('dragstart', (e) => {
    const task = e.target.closest('.task');
    if (!task) return;
    dragId = task.dataset.taskId;
    task.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', dragId); } catch { /* ignore */ }
  });

  document.body.addEventListener('dragend', () => {
    document.querySelectorAll('.task.dragging').forEach((el) => el.classList.remove('dragging'));
    if (dragOverEl) dragOverEl.classList.remove('drag-over');
    dragOverEl = null;
    dragId = null;
  });

  document.body.addEventListener('dragover', (e) => {
    const zone = e.target.closest('[data-drop-zone]');
    if (!zone) return;
    e.preventDefault();
    if (dragOverEl && dragOverEl !== zone) dragOverEl.classList.remove('drag-over');
    dragOverEl = zone;
    zone.classList.add('drag-over');
  });

  document.body.addEventListener('dragleave', (e) => {
    const zone = e.target.closest('[data-drop-zone]');
    if (!zone) return;
    if (!zone.contains(e.relatedTarget)) zone.classList.remove('drag-over');
  });

  document.body.addEventListener('drop', async (e) => {
    const zone = e.target.closest('[data-drop-zone]');
    if (!zone || !dragId) return;
    e.preventDefault();
    zone.classList.remove('drag-over');

    if (zone.dataset.dropZone === 'someday') {
      await moveTaskToSomeday(dragId);
    } else if (zone.dataset.dropZone === 'date') {
      await moveTaskToDate(dragId, zone.dataset.date);
    } else if (zone.dataset.dropZone === 'employee') {
      await moveTaskAssignee(dragId, zone.dataset.employee);
    }

    dragId = null;
    rerender();
  });

  // Pomodoro
  document.getElementById('pomodoroToggleBtn').addEventListener('click', () => {
    togglePomodoro();
    rerender();
  });
  document.getElementById('pomodoroResetBtn').addEventListener('click', () => {
    resetPomodoro();
    rerender();
  });
  document.getElementById('pomodoroSettingsBtn').addEventListener('click', () => {
    togglePomodoroSettings();
    rerender();
  });
  document.getElementById('pomodoroSoundBtn').addEventListener('click', () => {
    togglePomodoroSound();
    rerender();
  });
  document.getElementById('savePomodoroBtn').addEventListener('click', () => {
    savePomodoro(
      Number(document.getElementById('focusInput').value),
      Number(document.getElementById('shortInput').value),
      Number(document.getElementById('longInput').value),
      Number(document.getElementById('cyclesInput').value)
    );
    toast('Настройки помодоро сохранены', 'success');
    rerender();
  });

  // Modal
  const modal = document.getElementById('modalHost');
  modal.addEventListener('click', (e) => {
    if (e.target === modal) ctx.closeModal();
  });
  document.getElementById('modalClose').addEventListener('click', () => ctx.closeModal());
  document.getElementById('modalCancel').addEventListener('click', () => ctx.closeModal());
  document.getElementById('modalSave').addEventListener('click', () => ctx.submitModal());
  document.getElementById('modalDelete').addEventListener('click', () => ctx.deleteModal());

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) ctx.closeModal();
  });
}
