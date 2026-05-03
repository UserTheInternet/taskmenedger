import { renderApp } from './ui/render.js';
import { bindEvents } from './ui/events.js';
import { pickVaultDirectory, restoreVaultDirectory } from './storage/vaultFs.js';
import {
  loadVaultIndex,
  addTask,
  ensureEmployee,
  removeEmployee,
  toggleTask,
  updateTask,
  deleteTask,
  moveTaskToDate,
  moveTaskToSomeday,
  moveTaskAssignee,
  importLegacyLocalStorage
} from './storage/vaultIndex.js';

const UI_KEY = 'planner-ui-settings-v4';
const POMODORO_KEY = 'planner-pomodoro-v4';

const state = {
  vaultHandle: null,
  vaultIndex: null,
  ui: loadUi(),
  pomodoro: loadPomodoro(),
  pomodoroOpen: false,
  pomodoroSettingsOpen: false,
  sidebarCollapsed: false,
  modal: { open: false, taskId: null }
};

let timerId = null;
let deferredInstallPrompt = null;

function loadUi() {
  const today = new Date();
  const fallback = {
    tab: 'my',
    mode: 'week',
    selectedDate: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`,
    theme: 'light',
    employeeFilter: '',
    search: ''
  };
  try {
    const parsed = JSON.parse(localStorage.getItem(UI_KEY) || '{}');
    return {
      tab: ['my', 'team', 'someday'].includes(parsed.tab) ? parsed.tab : fallback.tab,
      mode: ['day', 'week', 'month'].includes(parsed.mode) ? parsed.mode : fallback.mode,
      selectedDate: parsed.selectedDate || fallback.selectedDate,
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      employeeFilter: typeof parsed.employeeFilter === 'string' ? parsed.employeeFilter : '',
      search: ''
    };
  } catch {
    return fallback;
  }
}

function persistUi() {
  const { search, ...rest } = state.ui;
  localStorage.setItem(UI_KEY, JSON.stringify(rest));
}

function defaultPomodoro() {
  return {
    mode: 'focus',
    running: false,
    secondsLeft: 25 * 60,
    cyclesDone: 0,
    settings: { focus: 25, short: 5, long: 15, cycles: 4, sound: true }
  };
}

function loadPomodoro() {
  const fallback = defaultPomodoro();
  try {
    const parsed = JSON.parse(localStorage.getItem(POMODORO_KEY) || '{}');
    return {
      mode: ['focus', 'short', 'long'].includes(parsed.mode) ? parsed.mode : fallback.mode,
      running: false,
      secondsLeft: Number(parsed.secondsLeft) > 0 ? Number(parsed.secondsLeft) : fallback.secondsLeft,
      cyclesDone: Number(parsed.cyclesDone) >= 0 ? Number(parsed.cyclesDone) : 0,
      settings: {
        focus: Math.max(1, Number(parsed.settings?.focus) || fallback.settings.focus),
        short: Math.max(1, Number(parsed.settings?.short) || fallback.settings.short),
        long: Math.max(1, Number(parsed.settings?.long) || fallback.settings.long),
        cycles: Math.max(1, Number(parsed.settings?.cycles) || fallback.settings.cycles),
        sound: typeof parsed.settings?.sound === 'boolean' ? parsed.settings.sound : fallback.settings.sound
      }
    };
  } catch {
    return fallback;
  }
}

function persistPomodoro() {
  localStorage.setItem(POMODORO_KEY, JSON.stringify(state.pomodoro));
}

function setStatus(text) {
  const el = document.getElementById('statusText');
  if (el) el.textContent = text;
}

function rerender() {
  renderApp(state, state.vaultIndex || { tasks: [], someday: [], employees: [] });
  renderModal();
}

function durationByMode(mode) {
  if (mode === 'short') return state.pomodoro.settings.short * 60;
  if (mode === 'long') return state.pomodoro.settings.long * 60;
  return state.pomodoro.settings.focus * 60;
}

/* ===== Toasts ===== */
function toast(message, type = 'info', timeout = 2800) {
  const host = document.getElementById('toastHost');
  if (!host) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    el.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, timeout);
}

/* ===== Pomodoro ===== */
function playTone(freq, duration = 160, type = 'sine') {
  if (!state.pomodoro.settings.sound) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.value = 0.0001;
  osc.connect(gain);
  gain.connect(ctx.destination);
  const now = ctx.currentTime;
  gain.gain.exponentialRampToValueAtTime(0.06, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration / 1000);
  osc.start(now);
  osc.stop(now + duration / 1000 + 0.03);
  osc.onended = () => ctx.close();
}

function playFinishSound() {
  playTone(523, 120, 'triangle');
  setTimeout(() => playTone(659, 140, 'triangle'), 130);
  setTimeout(() => playTone(783, 220, 'triangle'), 300);
}

function nextPomodoroSession() {
  if (state.pomodoro.mode === 'focus') {
    state.pomodoro.cyclesDone += 1;
    state.pomodoro.mode = (state.pomodoro.cyclesDone % state.pomodoro.settings.cycles === 0) ? 'long' : 'short';
  } else {
    state.pomodoro.mode = 'focus';
  }
  state.pomodoro.secondsLeft = durationByMode(state.pomodoro.mode);
  state.pomodoro.running = false;
  if (timerId) { clearInterval(timerId); timerId = null; }
}

function togglePomodoro() {
  if (state.pomodoro.running) {
    clearInterval(timerId);
    timerId = null;
    state.pomodoro.running = false;
    persistPomodoro();
    return;
  }

  state.pomodoro.running = true;
  playTone(523, 140, 'sine');
  persistPomodoro();

  timerId = setInterval(() => {
    state.pomodoro.secondsLeft -= 1;
    if (state.pomodoro.secondsLeft <= 0) {
      playFinishSound();
      const wasFocus = state.pomodoro.mode === 'focus';
      nextPomodoroSession();
      toast(wasFocus ? 'Фокус завершён — время отдохнуть!' : 'Перерыв окончен — за работу!', 'success', 3500);
    }
    persistPomodoro();
    rerender();
  }, 1000);
}

function resetPomodoro() {
  if (timerId) { clearInterval(timerId); timerId = null; }
  state.pomodoro.running = false;
  state.pomodoro.secondsLeft = durationByMode(state.pomodoro.mode);
  persistPomodoro();
}

function savePomodoroSettings(focus, short, long, cycles) {
  state.pomodoro.settings.focus = Math.max(1, focus || 25);
  state.pomodoro.settings.short = Math.max(1, short || 5);
  state.pomodoro.settings.long = Math.max(1, long || 15);
  state.pomodoro.settings.cycles = Math.max(1, cycles || 4);
  if (!state.pomodoro.running) state.pomodoro.secondsLeft = durationByMode(state.pomodoro.mode);
  persistPomodoro();
}

function togglePomodoroSettings() { state.pomodoroSettingsOpen = !state.pomodoroSettingsOpen; }
function togglePomodoroSound() {
  state.pomodoro.settings.sound = !state.pomodoro.settings.sound;
  persistPomodoro();
  if (state.pomodoro.settings.sound) playTone(660, 120);
}
function togglePomodoroPanel() {
  state.pomodoroOpen = !state.pomodoroOpen;
}

/* ===== Vault wrappers ===== */
async function pickVault() {
  if (!window.showDirectoryPicker) {
    setStatus('Нужен Chromium/Edge/Яндекс с File System Access API.');
    throw new Error('File System Access API недоступен');
  }
  state.vaultHandle = await pickVaultDirectory();
  state.vaultIndex = await loadVaultIndex(state.vaultHandle);
  setStatus('Vault подключён.');
}

async function restoreVault() {
  state.vaultHandle = await restoreVaultDirectory();
  if (!state.vaultHandle) return false;
  state.vaultIndex = await loadVaultIndex(state.vaultHandle);
  setStatus('Vault восстановлен.');
  return true;
}

async function ensureVaultReady() {
  if (state.vaultHandle) return true;
  const restored = await restoreVault();
  if (restored) return true;
  setStatus('Vault не выбран. Нажмите «Выбрать Vault».');
  toast('Сначала выберите Vault', 'info');
  return false;
}

async function refreshIndex() {
  state.vaultIndex = await loadVaultIndex(state.vaultHandle);
}

async function addTaskWrapper(title, dueDate, assignee) {
  if (!(await ensureVaultReady())) return;
  await addTask(state.vaultIndex, state.vaultHandle, { title, dueDate, assignee, someday: false });
  await refreshIndex();
}

async function addSomedayWrapper(title) {
  if (!(await ensureVaultReady())) return;
  await addTask(state.vaultIndex, state.vaultHandle, { title, dueDate: '', assignee: '', someday: true });
  await refreshIndex();
}

async function addEmployeeWrapper(name) {
  if (!(await ensureVaultReady())) return;
  await ensureEmployee(state.vaultIndex, state.vaultHandle, name);
  await refreshIndex();
}

async function removeEmployeeWrapper(name) {
  if (!(await ensureVaultReady())) return;
  await removeEmployee(state.vaultIndex, state.vaultHandle, name);
  if (state.ui.employeeFilter === name) state.ui.employeeFilter = '';
  await refreshIndex();
}

async function toggleTaskWrapper(id) {
  if (!(await ensureVaultReady())) return;
  await toggleTask(state.vaultIndex, state.vaultHandle, id);
  await refreshIndex();
}

async function updateTaskWrapper(id, patch) {
  if (!(await ensureVaultReady())) return;
  await updateTask(state.vaultIndex, state.vaultHandle, id, patch);
  await refreshIndex();
}

async function deleteTaskWrapper(id) {
  if (!(await ensureVaultReady())) return;
  await deleteTask(state.vaultIndex, state.vaultHandle, id);
  await refreshIndex();
}

async function moveTaskToDateWrapper(id, date) {
  if (!(await ensureVaultReady())) return;
  await moveTaskToDate(state.vaultIndex, state.vaultHandle, id, date);
  await refreshIndex();
}

async function moveTaskToSomedayWrapper(id) {
  if (!(await ensureVaultReady())) return;
  await moveTaskToSomeday(state.vaultIndex, state.vaultHandle, id);
  await refreshIndex();
}

async function moveTaskAssigneeWrapper(id, assignee) {
  if (!(await ensureVaultReady())) return;
  await moveTaskAssignee(state.vaultIndex, state.vaultHandle, id, assignee);
  await refreshIndex();
}

async function importLegacy() {
  if (!(await ensureVaultReady())) return;
  await importLegacyLocalStorage(state.vaultIndex, state.vaultHandle, state.ui.selectedDate);
  await refreshIndex();
  setStatus('Импорт из старого localStorage завершён.');
}

/* ===== Modal ===== */
function findTaskById(id) {
  if (!state.vaultIndex) return null;
  for (const weekKey of Object.keys(state.vaultIndex.weekMaps || {})) {
    for (const date of Object.keys(state.vaultIndex.weekMaps[weekKey])) {
      const t = state.vaultIndex.weekMaps[weekKey][date].find((x) => x.id === id);
      if (t) return t;
    }
  }
  return state.vaultIndex.someday.find((x) => x.id === id) || null;
}

function openModal(taskId) {
  const t = findTaskById(taskId);
  if (!t) return;
  state.modal.open = true;
  state.modal.taskId = taskId;

  const host = document.getElementById('modalHost');
  document.getElementById('modalTitleInput').value = t.title;
  document.getElementById('modalDateInput').value = t.dueDate || '';
  document.getElementById('modalAssigneeInput').value = t.assignee || '';
  document.getElementById('modalSomedayInput').checked = !!t.someday;
  host.classList.remove('hidden');
  setTimeout(() => document.getElementById('modalTitleInput').focus(), 30);
}

function closeModal() {
  state.modal.open = false;
  state.modal.taskId = null;
  document.getElementById('modalHost').classList.add('hidden');
}

async function submitModal() {
  if (!state.modal.taskId) return;
  const id = state.modal.taskId;
  const title = document.getElementById('modalTitleInput').value.trim();
  const dueDate = document.getElementById('modalDateInput').value;
  const assignee = document.getElementById('modalAssigneeInput').value.trim();
  const someday = document.getElementById('modalSomedayInput').checked;

  if (!title) {
    toast('Название не может быть пустым', 'error');
    return;
  }

  const patch = { title, assignee, someday };
  if (!someday) {
    if (!dueDate) {
      toast('Укажите дату или включите «Когда-нибудь»', 'error');
      return;
    }
    patch.dueDate = dueDate;
  }
  await updateTaskWrapper(id, patch);
  toast('Сохранено', 'success');
  closeModal();
  rerender();
}

async function deleteModal() {
  if (!state.modal.taskId) return;
  if (!confirm('Удалить задачу?')) return;
  await deleteTaskWrapper(state.modal.taskId);
  toast('Задача удалена', 'info');
  closeModal();
  rerender();
}

function renderModal() {
  // Modal is opened/closed imperatively; nothing to do per render.
}

/* ===== PWA ===== */
function setupPwaInstall() {
  const btn = document.getElementById('installBtn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    btn.classList.remove('hidden');
  });
  btn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    btn.classList.add('hidden');
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

/* ===== Init ===== */
async function init() {
  try {
    await restoreVault();
  } catch { /* ignore */ }
  rerender();
  setupPwaInstall();

  bindEvents({
    state,
    persistUi,
    rerender,
    pickVault,
    addTask: addTaskWrapper,
    addSomeday: addSomedayWrapper,
    addEmployee: addEmployeeWrapper,
    removeEmployee: removeEmployeeWrapper,
    toggleTask: toggleTaskWrapper,
    updateTask: updateTaskWrapper,
    deleteTask: deleteTaskWrapper,
    moveTaskToDate: moveTaskToDateWrapper,
    moveTaskToSomeday: moveTaskToSomedayWrapper,
    moveTaskAssignee: moveTaskAssigneeWrapper,
    importLegacy,
    togglePomodoro,
    resetPomodoro,
    savePomodoro: savePomodoroSettings,
    togglePomodoroSettings,
    togglePomodoroSound,
    togglePomodoroPanel,
    toast,
    openModal,
    closeModal,
    submitModal,
    deleteModal
  });
}

init();
