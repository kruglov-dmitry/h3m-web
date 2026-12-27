// "Tell us more": the detailed form of one adventure, its drafts and what happens when saving goes wrong.
import { ApiError, codePattern, hadSession, readFeedback, saveFeedback, type Answers, type FeedbackState,
  type Play } from './api';
import { applies, describe, FieldError, fromAnswers, getValues, same, setValues, toAnswers, type Values } from './report';
import { stars, unsentName, type Unsent } from './rating';
import { names, persistent, read, remove, write } from './storage';
import { button, element, explain, refocus } from './ui';

export type Draft = { map_code: string; name?: string; base: number; values: Values; orphan?: boolean };
const draftName = (id: string) => `draft:${id}`;
const oldName = (code: string) => `Valley ${code}`; // Drafts from before maps had names.

type Hooks = {
  saved(play: Play, state: FeedbackState): void;
  lost(error: unknown): Promise<boolean>;
  join(code: string, message: string): Promise<Play | undefined>;
};
let hooks: Hooks;

const form = element<HTMLFormElement>('report-form');
const fieldset = element<HTMLFieldSetElement>('report-fields');
const status = element('report-status');

// carried holds a rating from an old draft, which the form itself cannot show.
type Report = { play: Play; base: number; saved: FeedbackState; carried: Values };
let report: Report | undefined;
let opener: Element | null = null;
let openedId: string | undefined;
let opened = 0; // Ignores the answer of a report that was closed or replaced meanwhile.

export const openedFor = () => openedId;

export function renderOrphans() {
  const rows = names('draft:').flatMap(name => {
    const draft = read<Draft>(name);
    if (!draft?.orphan || !codePattern.test(draft.map_code) || name === (report && draftName(report.play.id))) return [];
    const map = draft.name ?? oldName(draft.map_code);
    const row = document.createElement('li');
    const text = document.createElement('p');
    text.textContent = `You have unsent answers for ${map}. The old report can no longer be changed.`;
    const buttons = document.createElement('div');
    buttons.className = 'actions';
    buttons.append(
      button('Start a new report', () => void restart(name, draft), `Start a new report for ${map}`),
      button('Discard', () => { remove(name); renderOrphans(); }, `Discard answers for ${map}`));
    row.append(text, buttons);
    return [row];
  });
  element('orphans').hidden = !rows.length;
  element('orphans').replaceChildren(...rows);
}

// Answers of a lost session cannot reach their old play. Keep them to be offered again.
export function orphan() {
  for (const name of names('draft:')) {
    const draft = read<Draft>(name);
    if (draft) write(name, { ...draft, orphan: true });
  }
  for (const name of names('answers:')) {
    const unsent = read<Unsent>(name), id = name.slice(name.indexOf(':') + 1);
    if (unsent) {
      const draft = read<Draft>(draftName(id));
      write(draftName(id), { map_code: unsent.map_code, name: unsent.name, base: draft?.base ?? 0,
        values: { ...draft?.values, ...fromAnswers(unsent.answers) }, orphan: true });
    }
    remove(name);
  }
}

export function forget(id: string) {
  remove(draftName(id));
  remove(unsentName(id));
}

function lock(on: boolean) {
  fieldset.disabled = on;
  for (const id of ['save', 'keep-mine', 'use-saved']) element<HTMLButtonElement>(id).disabled = on;
}

function fitForm() {
  const outcome = getValues(form).outcome;
  form.querySelectorAll<HTMLElement>('[data-field]').forEach(row => {
    row.hidden = !applies(row.dataset.field!, outcome);
  });
  form.querySelectorAll<HTMLDetailsElement>('details').forEach(group => {
    group.hidden = !group.querySelector('[data-field]:not([hidden])');
  });
  if (outcome === 'load_failed') element<HTMLDetailsElement>('details').open = true;
}

function clearErrors() {
  form.querySelectorAll('[aria-invalid]').forEach(field => field.removeAttribute('aria-invalid'));
}

function fill(values: Values) {
  setValues(form, values);
  clearErrors();
  form.querySelectorAll<HTMLDetailsElement>('details').forEach(group => {
    group.open = Array.from(group.querySelectorAll<HTMLElement>('[data-field]'))
      .some(field => values[field.dataset.field!]);
  });
  fitForm();
}

function showState() {
  if (!report) return;
  const answers = report.saved.answers ?? {};
  const detailed = Object.keys(answers).some(name => name !== 'enjoyment');
  element('report-state').textContent = `${report.play.name} · ` + (detailed
    ? 'Your answers are saved. You can change them at any time.'
    : answers.enjoyment ? 'Your rating is saved. You can add details below.' : 'You can save now and add more later.');
}

function showConflict(saved: FeedbackState) {
  if (!report) return;
  report.saved = saved;
  element('conflict-saved').replaceChildren(...describe(form, saved.answers).flatMap(([name, value]) => {
    const term = document.createElement('dt'), detail = document.createElement('dd');
    term.textContent = name;
    detail.textContent = value;
    return [term, detail];
  }));
  element('conflict').hidden = false;
  element('report-actions').hidden = true;
  status.textContent = 'Choose which report to keep. Your answers are still in the form.';
  element('keep-mine').focus();
}

function hideChoices() {
  element('conflict').hidden = element('rescue').hidden = true;
  element('report-actions').hidden = false;
}

const values = () => ({ ...getValues(form), ...report?.carried });

function saveDraft() {
  if (!report) return;
  write(draftName(report.play.id), { map_code: report.play.map_code, name: report.play.name, base: report.base,
    values: values(), orphan: !element('rescue').hidden });
  if (!persistent()) status.textContent = 'This browser does not let the page keep a draft. Save before you leave.';
}

export function closeReport() {
  ++opened;
  openedId = undefined;
  report = undefined;
  const held = document.activeElement;
  const inside = element('report').contains(held);
  element('report').hidden = true;
  renderOrphans();
  if (inside) refocus(opener, element('pane-title'));
}

// A one-click answer was saved while this report, or a draft of it, holds an older revision.
// The form takes it over wherever the player has not chosen something else. play is as it was before.
export function noticeAnswer(play: Play, state: FeedbackState) {
  const { id, feedback_revision: before } = play;
  const outcome = String(state.answers?.outcome ?? ''), old = play.outcome ?? '';
  const draft = read<Draft>(draftName(id));
  if (draft && draft.base === before && state.revision === before + 1) {
    const { enjoyment: _, ...rest } = draft.values;
    if (['', old].includes(rest.outcome ?? '')) rest.outcome = outcome;
    write(draftName(id), { ...draft, base: state.revision, values: rest });
  }
  if (report?.play.id !== id) return;
  delete report.carried.enjoyment;
  if (report.base === before && state.revision === before + 1) {
    const shown = getValues(form);
    if (shown.outcome !== outcome && ['', old].includes(shown.outcome)) {
      setValues(form, { ...shown, outcome });
      fitForm();
    }
    report.base = state.revision;
    report.saved = state;
    showState();
  }
}

const unsupported = 'This report uses a newer form than this page knows. Reload the page to get it. Nothing was sent.';
const known = (state: FeedbackState) => state.questionnaire_version === 1 || state.questionnaire_version === 2;

export async function openReport(play: Play, carried?: Values, saving?: Promise<void>) {
  const ticket = ++opened;
  openedId = play.id;
  if (!element('report').contains(document.activeElement)) opener = document.activeElement;
  report = undefined;
  hideChoices();
  lock(true);
  element('report-state').textContent = play.name;
  element('report-stars').replaceChildren(stars('report', play, 'How much did you enjoy this map?', false));
  status.textContent = 'Opening your report…';
  fill({});
  element('report').hidden = false;
  element('report').scrollIntoView({ block: 'start' });
  element('report-title').focus({ preventScroll: true });
  try {
    // Show the form immediately, then load the revision that includes the one-click rating.
    await saving;
    if (ticket !== opened) return;
    const saved = await readFeedback(play.id);
    if (ticket !== opened) return;
    if (!known(saved)) {
      status.textContent = unsupported;
      return;
    }
    const draft = carried ? { base: 0, values: carried } : read<Draft>(draftName(play.id));
    report = { play, base: saved.revision, saved, carried: {} };
    lock(false);
    status.textContent = '';
    const stored = fromAnswers(saved.answers);
    delete stored.enjoyment;
    if (draft?.values.enjoyment) report.carried.enjoyment = draft.values.enjoyment;
    fill({ ...stored, ...draft?.values });
    showState();
    if (!draft) return;
    let unchanged = false;
    try { unchanged = same(toAnswers(form, draft.values, saved.answers), saved.answers ?? {}); } catch { /* Unfinished. */ }
    if (unchanged) {
      remove(draftName(play.id));
      report.carried = {};
      return;
    }
    report.base = draft.base;
    saveDraft();
    if (draft.base !== saved.revision) showConflict(saved);
    else status.textContent = 'Your unsaved answers were restored. Save them to send.';
  } catch (error) {
    if (ticket !== opened) return;
    status.textContent = error instanceof ApiError && error.code === 'not_found'
      ? 'This adventure is no longer available. It may have been removed in another tab.' : explain(error);
    if (await hooks.lost(error) && ticket === opened) closeReport();
  }
}

function showRescue(text: string) {
  element('rescue-text').textContent = text;
  element('rescue').hidden = false;
  element('report-actions').hidden = true;
  status.textContent = 'Not sent. Your answers are still here.';
  saveDraft();
  element('restart').focus();
}

const thanks = (answers: Answers | null) => answers?.outcome === 'in_progress'
  ? 'Answers saved. Come back and update them when you finish.' : 'Answers saved. Thank you!';

function accept(state: FeedbackState) {
  if (!report) return;
  report.saved = state;
  report.base = state.revision;
  report.carried = {};
  remove(draftName(report.play.id));
  hideChoices();
  showState();
  hooks.saved(report.play, state);
}

async function submit() {
  if (!report || fieldset.disabled) return;
  clearErrors();
  let answers: Answers;
  try {
    answers = toAnswers(form, values(), report.saved.answers);
  } catch (error) {
    if (!(error instanceof FieldError)) throw error;
    status.textContent = error.message;
    const field = element(error.field);
    field.setAttribute('aria-invalid', 'true');
    const group = field.closest('details');
    if (group) group.open = true;
    field.focus();
    return;
  }
  const { play, base } = report;
  if (!report.saved.revision && !Object.keys(answers).length) {
    status.textContent = 'Answer any question first, then save.';
    return;
  }
  const ticket = opened;
  saveDraft();
  lock(true);
  status.textContent = 'Saving…';
  try {
    const saved = await saveFeedback(play.id, base, answers);
    if (ticket !== opened) {
      remove(draftName(play.id));
      hooks.saved(play, saved);
      return;
    }
    accept(saved);
    status.textContent = thanks(answers);
  } catch (error) {
    if (ticket !== opened) return;
    lock(false);
    const code = error instanceof ApiError ? error.code : '';
    if (code === 'session_required') {
      const had = hadSession();
      await hooks.lost(error);
      if (ticket === opened) showRescue(had
        ? `Your session expired, so your earlier report on this map can no longer be changed. You can send these answers as a new report on ${play.name}.`
        : `This browser has no session. You can send these answers as a new report on ${play.name}.`);
    } else if (code === 'not_found') {
      showRescue(`This adventure is no longer in your list. You can send these answers as a new report on ${play.name}.`);
    } else if (code === 'stale_revision' || code === 'version_conflict') {
      await resolveStale(play, ticket, answers);
    } else {
      status.textContent = code === 'invalid_input'
        ? 'The server did not accept these answers. Check them and save again.'
        : `Not saved. ${explain(error)} Your answers are still here.`;
    }
  } finally {
    if (ticket === opened) lock(false);
  }
}

async function resolveStale(play: Play, ticket: number, answers: Answers) {
  try {
    const saved = await readFeedback(play.id);
    if (ticket !== opened) return;
    if (!known(saved)) status.textContent = unsupported;
    else if (same(answers, saved.answers)) {
      accept(saved);
      status.textContent = thanks(answers);
    } else showConflict(saved);
  } catch (error) {
    if (ticket === opened) status.textContent = `Not saved. ${explain(error)} Your answers are still here.`;
  }
}

// Sends kept answers to a new play of the same map. The player still presses Save.
async function restart(name: string, draft: Draft) {
  const play = await hooks.join(draft.map_code, 'Starting a new report…');
  if (!play) {
    if (report) status.textContent = element('status').textContent;
    return;
  }
  if (name !== draftName(play.id)) {
    write(draftName(play.id), { map_code: play.map_code, name: play.name, base: 0, values: draft.values });
    remove(name);
  }
  await openReport(play, draft.values);
}

export function setUpReport(given: Hooks) {
  hooks = given;
  form.addEventListener('input', () => {
    clearErrors();
    fitForm();
    saveDraft();
  });
  form.addEventListener('submit', event => { event.preventDefault(); void submit(); });
  element('close-report').addEventListener('click', closeReport);
  element('close-report-top').addEventListener('click', closeReport);
  element('restart').addEventListener('click', () => {
    if (report) void restart(draftName(report.play.id),
      { map_code: report.play.map_code, name: report.play.name, base: 0, values: values() });
  });
  element('use-saved').addEventListener('click', () => {
    if (!report) return;
    const stored = fromAnswers(report.saved.answers);
    delete stored.enjoyment;
    fill(stored);
    accept(report.saved);
    status.textContent = 'The saved report is shown.';
  });
  element('keep-mine').addEventListener('click', () => {
    if (!report) return;
    report.base = report.saved.revision;
    void submit();
  });
}
