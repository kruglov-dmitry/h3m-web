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
  saved(play: Play, state: FeedbackState, detailed?: boolean): void;
  lost(error: unknown): Promise<boolean>;
  join(code: string, message: string): Promise<Play | undefined>;
};
let hooks: Hooks;

const form = element<HTMLFormElement>('report-form');
const fieldset = element<HTMLFieldSetElement>('report-fields');
const status = element('report-status');

// carried holds a rating from an old draft, which the form itself cannot show.
type Report = {
  play: Play;
  base: number;
  saved: FeedbackState;
  carried: Values;
  baseline: Values;
  lastDraft?: Draft;
  rating?: FeedbackState;
  uncertain?: boolean;
};
let report: Report | undefined;
let opener: Element | null = null;
let openedId: string | undefined;
let openingDraft = false;
let warningInstalled = false;
const pending = new Map<string, Promise<void>>();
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
      button('Discard', () => { remove(name); updateWarning(); renderOrphans(); }, `Discard answers for ${map}`));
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
  updateWarning();
}

function lock(on: boolean, fields = on) {
  fieldset.disabled = fields;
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

const unsaved = 'Unsaved answers — save to submit your feedback';

function dirty() {
  if (!report) return openingDraft;
  if (report.uncertain) return true;
  const current = values();
  try {
    if (!same(toAnswers(form, current, report.saved.answers),
      toAnswers(form, report.baseline, report.saved.answers))) return true;
    return Object.entries(current).some(([name, value]) =>
      !applies(name, current.outcome) && value !== (report!.baseline[name] ?? ''));
  } catch { return true; }
}

function beforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = '';
}

function updateWarning() {
  const atRisk = dirty() || Boolean(report && pending.has(report.play.id)) || (!persistent() && names('draft:').length > 0);
  if (atRisk === warningInstalled) return;
  if (atRisk) window.addEventListener('beforeunload', beforeUnload);
  else window.removeEventListener('beforeunload', beforeUnload);
  warningInstalled = atRisk;
}

function mayLeave() {
  return (!dirty() && !(report && pending.has(report.play.id))) || window.confirm('You have unsaved answers. Leave this report without submitting them?');
}

function showState(saving = report && pending.has(report.play.id)) {
  if (!report) return;
  const answers = report.saved.answers ?? {};
  const detailed = Object.keys(answers).some(name => name !== 'enjoyment');
  const changed = dirty();
  const state = saving ? 'Saving answers…' : changed ? unsaved : detailed
    ? 'Your answers are saved. You can change them at any time.'
    : answers.enjoyment ? 'Your rating is saved. You can add details below.' : 'You can save now and add more later.';
  element('report-state').textContent = report.play.name + ' · ' + state;
  element('report-state').classList.toggle('unsaved', changed);
  updateWarning();
}

function showConflict(saved: FeedbackState) {
  if (!report) return;
  report.saved = saved;
  report.uncertain = false;
  const current = values();
  setValues(form, fromAnswers(saved.answers));
  report.baseline = getValues(form);
  setValues(form, current);
  showState(false);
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
  report.lastDraft = { map_code: report.play.map_code, name: report.play.name, base: report.base,
    values: values(), orphan: !element('rescue').hidden };
  write(draftName(report.play.id), report.lastDraft);
  updateWarning();
  if (!persistent()) status.textContent = 'This browser does not let the page keep a draft. Save before you leave.';
}

export function closeReport() {
  ++opened;
  openedId = undefined;
  openingDraft = false;
  report = undefined;
  updateWarning();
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
  if (state.revision > report.saved.revision + 1 && pending.has(id)) {
    report.rating = state;
    return;
  }
  delete report.carried.enjoyment;
  if (report.base === before && state.revision === before + 1) {
    const shown = getValues(form);
    if (shown.outcome !== outcome && ['', old].includes(shown.outcome)) {
      setValues(form, { ...shown, outcome });
      fitForm();
    }
    report.base = state.revision;
    report.saved = state;
    report.baseline.outcome = outcome;
    delete report.baseline.enjoyment;
    if (dirty()) saveDraft();
    else if (!pending.has(id) && JSON.stringify(draft) === JSON.stringify(report.lastDraft))
      remove(draftName(id));
    showState();
  }
}

const unsupported = 'This report uses a newer form than this page knows. Reload the page to get it. Nothing was sent.';
const known = (state: FeedbackState) => state.questionnaire_version === 1 || state.questionnaire_version === 2;

export async function openReport(play: Play, carried?: Values, saving?: Promise<void>) {
  if (!carried && report?.play.id === play.id && (dirty() || pending.has(play.id))) {
    element('report').scrollIntoView({ block: 'start' });
    return;
  }
  if (!carried && !mayLeave()) return;
  const ticket = ++opened;
  openedId = play.id;
  if (!element('report').contains(document.activeElement)) opener = document.activeElement;
  report = undefined;
  const local = carried ?? read<Draft>(draftName(play.id))?.values;
  openingDraft = Boolean(local);
  updateWarning();
  hideChoices();
  lock(true);
  element('report-state').textContent = play.name + (local ? ' · ' + unsaved : '');
  element('report-state').classList.toggle('unsaved', Boolean(local));
  element('report-stars').replaceChildren(stars('report', play, 'How much did you enjoy this map?', false));
  status.textContent = 'Opening your report…';
  fill(local ?? {});
  element('report').hidden = false;
  element('report').scrollIntoView({ block: 'start' });
  element('report-title').focus({ preventScroll: true });
  try {
    // Show the form immediately, then load the revision that includes the one-click rating.
    await saving;
    await pending.get(play.id);
    if (ticket !== opened) return;
    const saved = await readFeedback(play.id);
    if (ticket !== opened) return;
    if (!known(saved)) {
      status.textContent = unsupported;
      return;
    }
    const draft = carried ? { base: 0, values: carried } : read<Draft>(draftName(play.id));
    openingDraft = false;
    report = { play, base: saved.revision, saved, carried: {}, baseline: {} };
    lock(false);
    status.textContent = '';
    const stored = fromAnswers(saved.answers);
    delete stored.enjoyment;
    fill(stored);
    report.baseline = getValues(form);
    if (draft?.values.enjoyment) report.carried.enjoyment = draft.values.enjoyment;
    fill({ ...stored, ...draft?.values });
    showState();
    if (!draft) return;
    if (!dirty()) {
      remove(draftName(play.id));
      report.carried = {};
      showState();
      return;
    }
    report.base = draft.base;
    saveDraft();
    if (draft.base !== saved.revision) showConflict(saved);
    else if (persistent()) status.textContent = unsaved + '. Your draft was restored.';
  } catch (error) {
    if (ticket !== opened) return;
    status.textContent = error instanceof ApiError && error.code === 'not_found'
      ? 'This adventure is no longer available. It may have been removed in another tab.' : explain(error);
    if (openingDraft) status.textContent += ' Your unsaved draft is still here. Reopen this report to retry.';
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

function accept(state: FeedbackState, snapshot?: Values) {
  if (!report) return;
  report.saved = state;
  report.uncertain = false;
  report.base = state.revision;
  // Build the acknowledged projection without losing any edits made during the request.
  const current = values();
  const stored = fromAnswers(state.answers);
  setValues(form, stored);
  report.baseline = getValues(form);
  setValues(form, current);
  if (!snapshot || current.enjoyment === snapshot.enjoyment) delete report.carried.enjoyment;
  // Fields hidden by the submitted outcome were intentionally excluded from that submission.
  // Keep later edits to those fields dirty, and retain the submitted snapshot in the form.
  if (snapshot) for (const [name, value] of Object.entries(snapshot))
    if (!applies(name, snapshot.outcome)) report.baseline[name] = value;
  hideChoices();
  if (dirty()) saveDraft();
  else {
    const draft = read<Draft>(draftName(report.play.id));
    if (!snapshot || !draft || JSON.stringify(draft) === JSON.stringify(report.lastDraft))
      remove(draftName(report.play.id));
  }
  showState(false);
  hooks.saved(report.play, state, true);
}

function submit() {
  if (!report || pending.has(report.play.id)) return;
  const id = report.play.id;
  const work = send().finally(() => {
    pending.delete(id);
    if (report?.play.id === id) showState(false);
    else updateWarning();
  });
  pending.set(id, work);
}

async function send() {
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
  const snapshot = values();
  const submitted = report;
  saveDraft();
  lock(true, false);
  showState(true);
  status.textContent = 'Saving…';
  try {
    const saved = await saveFeedback(play.id, base, answers);
    if (ticket !== opened) {
      const draft = read<Draft>(draftName(play.id));
      if (draft?.base === base && !draft.orphan && JSON.stringify(draft) === JSON.stringify(submitted.lastDraft)) {
        if (JSON.stringify(draft.values) === JSON.stringify(snapshot)) remove(draftName(play.id));
        else write(draftName(play.id), { ...draft, base: saved.revision });
      }
      hooks.saved(play, saved, true);
      return;
    }
    const rating = report.rating ?? report.saved;
    delete report.rating;
    if (rating.revision > saved.revision) {
      const { enjoyment: _rating, outcome: _outcome, ...newerDetails } = rating.answers ?? {};
      const { enjoyment: _oldRating, outcome: _oldOutcome, ...sentDetails } = saved.answers ?? {};
      if (!same(newerDetails, sentDetails)) {
        showConflict(rating);
        return;
      }
      // A star update reached the server after this PUT, but its response arrived first.
      const current = getValues(form);
      if (current.outcome === snapshot.outcome)
        setValues(form, { ...current, outcome: String(rating.answers?.outcome ?? '') });
      fitForm();
      accept(rating, snapshot);
    } else accept(saved, snapshot);
    status.textContent = dirty() ? (persistent() ? unsaved : 'Unsaved answers — save before you leave. This browser does not let the page keep a draft.') : thanks(answers);
  } catch (error) {
    if (ticket !== opened) return;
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
      await resolveStale(play, ticket, answers, snapshot);
    } else {
      // A network failure can occur after the server committed the submitted snapshot.
      // Even a later edit that reverts to the old baseline needs acknowledgement again.
      if (code !== 'invalid_input' && !same(answers, report.saved.answers)) report.uncertain = true;
      status.textContent = code === 'invalid_input'
        ? 'The server did not accept these answers. Check them and save again.'
        : `Not saved. ${explain(error)} Your answers are still here.`;
    }
  } finally {
    if (ticket === opened) lock(false);
  }
}

async function resolveStale(play: Play, ticket: number, answers: Answers, snapshot: Values) {
  try {
    const saved = await readFeedback(play.id);
    if (ticket !== opened) return;
    if (!known(saved)) status.textContent = unsupported;
    else if (same(answers, saved.answers)) {
      accept(saved, snapshot);
      status.textContent = dirty() ? (persistent() ? unsaved : 'Unsaved answers — save before you leave. This browser does not let the page keep a draft.') : thanks(answers);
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
    if (dirty() || (report && pending.has(report.play.id))) {
      status.textContent = pending.has(report!.play.id) ? 'Saving earlier answers… ' + unsaved : unsaved;
      saveDraft();
    } else if (report) {
      const draft = read<Draft>(draftName(report.play.id));
      if (JSON.stringify(draft) === JSON.stringify(report.lastDraft)) remove(draftName(report.play.id));
      status.textContent = Object.keys(report.saved.answers ?? {}).some(name => name !== 'enjoyment')
        ? 'Your answers are saved.' : report.saved.answers?.enjoyment ? 'Your rating is saved.' : 'No answers to save yet.';
    }
    showState();
  });
  form.addEventListener('submit', event => { event.preventDefault(); void submit(); });
  element('close-report').addEventListener('click', () => { if (mayLeave()) closeReport(); });
  element('close-report-top').addEventListener('click', () => { if (mayLeave()) closeReport(); });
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
