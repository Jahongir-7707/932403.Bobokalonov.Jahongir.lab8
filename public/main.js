const dayNames = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const filter = document.querySelector('#filter');
const lessonDay = document.querySelector('#lesson-day');
const add = document.querySelector('#add');
const days = document.querySelector('#days');
const status = document.querySelector('#status');
const retry = document.querySelector('#retry');
const editor = document.querySelector('#editor');
const confirmation = document.querySelector('#confirmation');
const lessonForm = document.querySelector('#lesson-form');
const deleteForm = document.querySelector('#delete-form');
const editError = document.querySelector('#edit-error');
const deleteError = document.querySelector('#delete-error');
let editedId;
let deletedId;
let loading;

filter.add(new Option('Вся неделя', ''));
dayNames.forEach((name, index) => {
  filter.add(new Option(name, index + 1));
  lessonDay.add(new Option(name, index + 1));
});

async function api(path = '', method = 'GET', body, signal) {
  const response = await fetch('/api/schedule' + path, {
    method,
    signal,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function action(label, lesson, handler) {
  const button = element('button', label);
  button.type = 'button';
  button.setAttribute('aria-label', `${label} занятие «${lesson.subject}» в ${lesson.start_time}`);
  button.addEventListener('click', () => handler(lesson));
  return button;
}

function lessonCard(lesson) {
  const card = element('li', undefined, 'lesson');
  let color = 0;
  for (const character of lesson.subject.toLocaleLowerCase('ru')) {
    color = (color * 31 + character.codePointAt(0)) % 360;
  }
  card.style.setProperty('--hue', color);

  const period = element('p', undefined, 'period');
  for (const [index, value] of [lesson.start_time, lesson.end_time].entries()) {
    const time = element('time', value);
    time.dateTime = value;
    if (index) period.append('–');
    period.append(time);
  }

  const actions = element('div', undefined, 'card-actions');
  actions.append(action('Изменить', lesson, openEditor), action('Удалить', lesson, openConfirmation));
  card.append(period, element('h4', lesson.subject), element('p', lesson.teacher),
    element('p', `Ауд. ${lesson.room}`), actions);
  return card;
}

function render(lessons) {
  const groups = dayNames.map(() => []);
  for (const lesson of lessons) groups[lesson.day - 1].push(lesson);
  const fragment = document.createDocumentFragment();
  dayNames.forEach((name, index) => {
    if (filter.value && Number(filter.value) !== index + 1) return;
    const section = element('section', undefined, 'day');
    section.append(element('h3', name));
    if (groups[index].length) {
      const list = element('ul', undefined, 'lessons');
      for (const lesson of groups[index]) list.append(lessonCard(lesson));
      section.append(list);
    } else {
      section.append(element('p', 'Нет занятий', 'empty'));
    }
    fragment.append(section);
  });
  days.classList.toggle('filtered', Boolean(filter.value));
  days.replaceChildren(fragment);
}

async function loadSchedule(message = '', focusAfterLoad = false) {
  loading?.abort();
  const controller = new AbortController();
  loading = controller;
  const query = filter.value ? '?' + new URLSearchParams({ day: filter.value }) : '';
  status.textContent = 'Загрузка расписания…';
  retry.hidden = true;
  days.setAttribute('aria-busy', 'true');
  days.replaceChildren();
  try {
    const lessons = await api(query, 'GET', undefined, controller.signal);
    if (controller.signal.aborted) return;
    render(lessons);
    status.textContent = `${message}Количество занятий: ${lessons.length}.`;
  } catch {
    if (controller.signal.aborted) return;
    status.textContent = `${message}Не удалось загрузить расписание.`;
    retry.hidden = false;
  } finally {
    if (!controller.signal.aborted) {
      days.removeAttribute('aria-busy');
      if (focusAfterLoad) (retry.hidden ? add : retry).focus();
    }
  }
}

function openEditor(lesson) {
  editedId = lesson?.id;
  lessonForm.reset();
  editError.textContent = '';
  document.querySelector('#editor-title').textContent = lesson ? 'Изменить занятие' : 'Добавить занятие';
  for (const field of ['subject', 'teacher', 'room', 'start_time', 'end_time']) {
    lessonForm.elements.namedItem(field).value = lesson?.[field] ?? '';
  }
  lessonDay.value = lesson?.day ?? (filter.value || '1');
  editor.showModal();
}

function openConfirmation(lesson) {
  deletedId = lesson.id;
  deleteError.textContent = '';
  document.querySelector('#delete-summary').textContent =
    `${lesson.subject} · ${dayNames[lesson.day - 1]}, ${lesson.start_time}–${lesson.end_time}`;
  confirmation.showModal();
}

function bindDialog(form, dialog, error, submit, message) {
  const buttons = [...form.querySelectorAll('button')];
  let saving = false;
  form.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => {
    if (saving) event.preventDefault();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    error.textContent = '';
    buttons.forEach(button => { button.disabled = true; });
    try {
      await submit();
      dialog.close();
      add.focus();
      void loadSchedule(message);
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      saving = false;
      buttons.forEach(button => { button.disabled = false; });
    }
  });
}

bindDialog(lessonForm, editor, editError, async () => {
  const lesson = Object.fromEntries(new FormData(lessonForm));
  lesson.day = Number(lesson.day);
  if (lesson.start_time >= lesson.end_time) {
    lessonForm.elements.namedItem('end_time').focus();
    throw new Error('Начало занятия должно быть раньше окончания.');
  }
  await api(editedId ? '/' + editedId : '', editedId ? 'PUT' : 'POST', lesson);
}, 'Занятие сохранено. ');

bindDialog(deleteForm, confirmation, deleteError,
  () => api('/' + deletedId, 'DELETE'), 'Занятие удалено. ');

add.addEventListener('click', () => openEditor());
filter.addEventListener('change', () => void loadSchedule());
retry.addEventListener('click', () => void loadSchedule('', true));
void loadSchedule();
