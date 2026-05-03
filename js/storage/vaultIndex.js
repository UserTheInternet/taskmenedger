import { getIsoWeekKey, toIsoDate, getWeekDates, fromIsoDate } from '../utils/date.js';
import { generateTaskId, parseWeekMarkdown, parseSomedayMarkdown, serializeSomedayMarkdown, serializeWeekMarkdown } from '../utils/md.js';
import { vaultFs } from './vaultFs.js';

function emptyIndex() {
  return {
    tasks: [],
    someday: [],
    employees: [],
    weekMaps: {},
    weekFiles: {}
  };
}

function uniq(arr) {
  return [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
}

function personFileContent(name) {
  return `---\nname: ${name}\nrole: ''\n---\n# ${name}\n`;
}

export async function loadVaultIndex(rootHandle) {
  const index = emptyIndex();

  const weekFiles = (await vaultFs.listFiles(rootHandle, 'weeks')).filter((x) => x.endsWith('.md'));
  for (const fileName of weekFiles) {
    const weekKey = fileName.replace('.md', '');
    const content = await vaultFs.readText(rootHandle, `weeks/${fileName}`);
    const byDate = parseWeekMarkdown(content, weekKey);
    index.weekMaps[weekKey] = byDate;
    index.weekFiles[weekKey] = `weeks/${fileName}`;

    Object.keys(byDate).forEach((date) => {
      byDate[date].forEach((task) => index.tasks.push(task));
    });
  }

  const somedayContent = await vaultFs.readText(rootHandle, 'someday.md');
  index.someday = parseSomedayMarkdown(somedayContent);

  const peopleFiles = (await vaultFs.listFiles(rootHandle, 'people')).filter((x) => x.endsWith('.md'));
  index.employees = uniq(peopleFiles.map((x) => x.replace('.md', '')));

  const taskEmployees = uniq([...index.tasks.map((t) => t.assignee), ...index.someday.map((t) => t.assignee)]);
  index.employees = uniq([...index.employees, ...taskEmployees]);

  return index;
}

async function ensureWeekMap(index, rootHandle, weekKey) {
  if (!index.weekMaps[weekKey]) {
    index.weekMaps[weekKey] = {};
  }
  if (!index.weekFiles[weekKey]) {
    index.weekFiles[weekKey] = `weeks/${weekKey}.md`;
  }
  await saveWeek(index, rootHandle, weekKey);
}

async function saveWeek(index, rootHandle, weekKey) {
  const content = serializeWeekMarkdown(weekKey, index.weekMaps[weekKey] || {});
  await vaultFs.writeText(rootHandle, index.weekFiles[weekKey] || `weeks/${weekKey}.md`, content);
}

async function saveSomeday(index, rootHandle) {
  await vaultFs.writeText(rootHandle, 'someday.md', serializeSomedayMarkdown(index.someday));
}

export async function ensureEmployee(index, rootHandle, employeeName) {
  const name = (employeeName || '').trim();
  if (!name) return null;
  if (!index.employees.includes(name)) {
    index.employees.push(name);
    index.employees = uniq(index.employees);
    await vaultFs.writeText(rootHandle, `people/${name}.md`, personFileContent(name));
  }
  return name;
}

export async function removeEmployee(index, rootHandle, employeeName) {
  const name = (employeeName || '').trim();
  if (!name) return;

  for (const weekKey of Object.keys(index.weekMaps)) {
    let touched = false;
    for (const date of Object.keys(index.weekMaps[weekKey])) {
      index.weekMaps[weekKey][date].forEach((t) => {
        if (t.assignee === name) {
          t.assignee = '';
          touched = true;
        }
      });
    }
    if (touched) await saveWeek(index, rootHandle, weekKey);
  }

  let somedayTouched = false;
  index.someday.forEach((t) => {
    if (t.assignee === name) { t.assignee = ''; somedayTouched = true; }
  });
  if (somedayTouched) await saveSomeday(index, rootHandle);

  try {
    await vaultFs.deleteFile(rootHandle, `people/${name}.md`);
  } catch { /* ignore */ }

  index.employees = index.employees.filter((e) => e !== name);
}

export async function addTask(index, rootHandle, { title, dueDate, assignee = '', someday = false }) {
  const task = {
    id: generateTaskId(),
    title: (title || '').trim(),
    done: false,
    assignee: (assignee || '').trim(),
    dueDate: someday ? '' : dueDate,
    weekKey: someday ? '' : getIsoWeekKey(dueDate),
    someday
  };

  if (!task.title) return null;
  if (task.assignee) await ensureEmployee(index, rootHandle, task.assignee);

  if (someday) {
    index.someday.push(task);
    await saveSomeday(index, rootHandle);
    return task;
  }

  await ensureWeekMap(index, rootHandle, task.weekKey);
  if (!index.weekMaps[task.weekKey][task.dueDate]) index.weekMaps[task.weekKey][task.dueDate] = [];
  index.weekMaps[task.weekKey][task.dueDate].push(task);
  await saveWeek(index, rootHandle, task.weekKey);
  return task;
}

function findTaskLocation(index, taskId) {
  const sIdx = index.someday.findIndex((t) => t.id === taskId);
  if (sIdx >= 0) return { in: 'someday', task: index.someday[sIdx], sIdx };

  for (const weekKey of Object.keys(index.weekMaps)) {
    for (const date of Object.keys(index.weekMaps[weekKey])) {
      const idx = index.weekMaps[weekKey][date].findIndex((t) => t.id === taskId);
      if (idx >= 0) {
        return { in: 'week', task: index.weekMaps[weekKey][date][idx], weekKey, date, idx };
      }
    }
  }
  return null;
}

export async function toggleTask(index, rootHandle, taskId) {
  const loc = findTaskLocation(index, taskId);
  if (!loc) return;
  loc.task.done = !loc.task.done;
  if (loc.in === 'someday') return saveSomeday(index, rootHandle);
  return saveWeek(index, rootHandle, loc.weekKey);
}

export async function updateTaskTitle(index, rootHandle, taskId, title) {
  const loc = findTaskLocation(index, taskId);
  if (!loc) return;
  const trimmed = (title || '').trim();
  if (!trimmed) return;
  loc.task.title = trimmed;
  if (loc.in === 'someday') return saveSomeday(index, rootHandle);
  return saveWeek(index, rootHandle, loc.weekKey);
}

export async function updateTask(index, rootHandle, taskId, patch) {
  const loc = findTaskLocation(index, taskId);
  if (!loc) return;
  const task = loc.task;

  if ('title' in patch) {
    const t = (patch.title || '').trim();
    if (t) task.title = t;
  }
  if ('assignee' in patch) {
    const a = (patch.assignee || '').trim();
    task.assignee = a;
    if (a) await ensureEmployee(index, rootHandle, a);
  }

  const wantSomeday = !!patch.someday;
  const newDate = patch.dueDate;

  if (wantSomeday && loc.in === 'week') {
    index.weekMaps[loc.weekKey][loc.date].splice(loc.idx, 1);
    await saveWeek(index, rootHandle, loc.weekKey);
    task.someday = true;
    task.dueDate = '';
    task.weekKey = '';
    index.someday.push(task);
    await saveSomeday(index, rootHandle);
    return;
  }

  if (!wantSomeday && newDate && (loc.in === 'someday' || newDate !== loc.date)) {
    if (loc.in === 'someday') {
      index.someday.splice(loc.sIdx, 1);
      await saveSomeday(index, rootHandle);
    } else {
      index.weekMaps[loc.weekKey][loc.date].splice(loc.idx, 1);
      await saveWeek(index, rootHandle, loc.weekKey);
    }
    task.someday = false;
    task.dueDate = newDate;
    task.weekKey = getIsoWeekKey(newDate);
    await ensureWeekMap(index, rootHandle, task.weekKey);
    if (!index.weekMaps[task.weekKey][newDate]) index.weekMaps[task.weekKey][newDate] = [];
    index.weekMaps[task.weekKey][newDate].push(task);
    await saveWeek(index, rootHandle, task.weekKey);
    return;
  }

  if (loc.in === 'someday') return saveSomeday(index, rootHandle);
  return saveWeek(index, rootHandle, loc.weekKey);
}

export async function deleteTask(index, rootHandle, taskId) {
  const loc = findTaskLocation(index, taskId);
  if (!loc) return;
  if (loc.in === 'someday') {
    index.someday.splice(loc.sIdx, 1);
    return saveSomeday(index, rootHandle);
  }
  index.weekMaps[loc.weekKey][loc.date].splice(loc.idx, 1);
  return saveWeek(index, rootHandle, loc.weekKey);
}

export async function moveTaskToDate(index, rootHandle, taskId, targetDate) {
  return updateTask(index, rootHandle, taskId, { dueDate: targetDate, someday: false });
}

export async function moveTaskToSomeday(index, rootHandle, taskId) {
  return updateTask(index, rootHandle, taskId, { someday: true });
}

export async function moveTaskAssignee(index, rootHandle, taskId, assignee) {
  return updateTask(index, rootHandle, taskId, { assignee });
}

export function getTasksForPeriod(index, mode, selectedDate) {
  const all = [];
  const weekMaps = index && index.weekMaps ? index.weekMaps : {};
  Object.values(weekMaps).forEach((byDate) => {
    Object.values(byDate).forEach((arr) => all.push(...arr));
  });

  const selected = fromIsoDate(selectedDate);
  if (mode === 'day') return all.filter((t) => t.dueDate === selectedDate);
  if (mode === 'week') {
    const keys = getWeekDates(selectedDate).map((d) => toIsoDate(d));
    return all.filter((t) => keys.includes(t.dueDate));
  }

  const y = selected.getFullYear();
  const m = selected.getMonth();
  return all.filter((t) => {
    const d = fromIsoDate(t.dueDate);
    return d.getFullYear() === y && d.getMonth() === m;
  });
}

export async function importLegacyLocalStorage(index, rootHandle, selectedDate) {
  const raw = localStorage.getItem('weekly-planner-russian-v2');
  if (!raw) throw new Error('Старые данные не найдены');
  const parsed = JSON.parse(raw);

  const my = Array.isArray(parsed.my) ? parsed.my : [];
  for (const t of my) {
    const dueDate = t.date || selectedDate;
    await addTask(index, rootHandle, {
      title: t.title || 'Без названия',
      dueDate,
      assignee: t.assignee || '',
      someday: t.day === 'Когда-нибудь'
    });
  }

  const teamRaw = Array.isArray(parsed.team) ? parsed.team : [];
  if (teamRaw.length && teamRaw[0] && Array.isArray(teamRaw[0].tasks)) {
    for (const group of teamRaw) {
      const assignee = (group.employee || '').trim();
      if (assignee) await ensureEmployee(index, rootHandle, assignee);
      for (const t of group.tasks || []) {
        await addTask(index, rootHandle, {
          title: t.title || 'Без названия',
          dueDate: t.date || selectedDate,
          assignee,
          someday: false
        });
      }
    }
  }
}
