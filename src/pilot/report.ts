// Reading and filling the detailed form. Raw field text is kept, so a draft survives even when incomplete.
import type { Answers } from './api';

export type Values = Record<string, string>;

const lists = ['liked', 'improve', 'shortages'];
const whole: Record<string, number> = {
  game_day: 1, active_minutes: 0, idle_turns: 0, interest_faded_day: 1, first_contact_day: 1, first_capture_day: 1,
};
// Checked on saving. A maxlength attribute would cut a pasted text without telling the player.
const longest: Record<string, number> = { decision_or_reason: 10_000, comment: 10_000, guarded_places: 2000,
  avoided_fights: 2000, error_text: 1000, mods: 300, game_build: 120, difficulty: 40 };
const fields = ['outcome', 'error_text', 'challenge', 'liked', 'improve', 'play_again', 'comment', 'decision_or_reason',
  'guarded_places', 'avoided_fights', 'shortages', 'game_day', 'active_minutes', 'idle_turns', 'interest_faded_day',
  'first_contact_day', 'first_capture_day', 'difficulty', 'game_build', 'mods'];

export function applies(field: string, outcome: string) {
  if (field === 'outcome') return true;
  if (outcome === 'load_failed') return ['error_text', 'game_build', 'mods', 'comment'].includes(field);
  if (outcome === 'not_played') return field === 'comment';
  return field !== 'error_text' || outcome === 'crashed';
}

type Field = HTMLInputElement | HTMLTextAreaElement;
const named = (form: HTMLFormElement, name: string) => Array.from(form.querySelectorAll<Field>(`[name="${name}"]`));
const choice = (input: Field): input is HTMLInputElement => input.type === 'radio' || input.type === 'checkbox';

export function getValues(form: HTMLFormElement): Values {
  return Object.fromEntries(fields.map(name => [name, named(form, name)
    .filter(input => !choice(input) || input.checked).map(input => input.value).join(',')]));
}
export function setValues(form: HTMLFormElement, values: Values) {
  for (const name of fields) for (const input of named(form, name)) {
    if (!choice(input)) input.value = values[name] ?? '';
    else input.checked = (values[name] ?? '').split(',').includes(input.value);
  }
}
export function fromAnswers(answers: Answers | null): Values {
  return Object.fromEntries(Object.entries(answers ?? {}).map(([name, value]) => [name, String(value)]));
}

export class FieldError extends Error {
  constructor(readonly field: string, message: string) { super(message); }
}

const labelOf = (form: HTMLFormElement, name: string) => form.querySelector(`[data-field="${name}"]`)
  ?.querySelector('legend, label')?.textContent?.trim() ?? (name === 'enjoyment' ? 'Your rating' : name);

// What the form holds, laid over the saved answers. Blank stays absent, and a typed zero stays zero.
// A field the values do not mention at all, such as the rating, keeps its saved answer.
export function toAnswers(form: HTMLFormElement, values: Values, saved: Answers | null): Answers {
  const answers: Answers = { ...saved };
  if (values.enjoyment) answers.enjoyment = Number(values.enjoyment);
  for (const name of fields) {
    if (values[name] === undefined) continue;
    delete answers[name];
    const text = values[name].trim(), low = whole[name];
    if (!text || !applies(name, values.outcome ?? '')) continue;
    if (lists.includes(name)) answers[name] = text.split(',');
    else if (low !== undefined) {
      const value = Number(text);
      if (!/^\d{1,10}$/.test(text) || value < low || value > 2_147_483_647)
        throw new FieldError(name, `${labelOf(form, name)}: enter a whole number, ${low} or more, or leave it blank.`);
      answers[name] = value;
    } else {
      const most = longest[name] ?? Infinity, over = [...text].length - most;
      if (over > 0) throw new FieldError(name, `${labelOf(form, name)}: too long by ${over.toLocaleString('en')} ` +
        `${over === 1 ? 'character' : 'characters'}, at most ${most.toLocaleString('en')} fit. Nothing was cut or sent.`);
      answers[name] = text;
    }
  }
  return answers;
}

const plain = (value: Answers[string]) => Array.isArray(value) ? [...value].sort().join(',') : value ?? null;
export const same = (a: Answers | null, b: Answers | null) =>
  Object.keys({ ...a, ...b }).every(name => plain(a?.[name]) === plain(b?.[name]));

// The saved answers in the words of the form.
export function describe(form: HTMLFormElement, answers: Answers | null): [string, string][] {
  if (!answers || !Object.keys(answers).length) return [['Answers', 'None']];
  const words = (name: string, value: string) => named(form, name).find(input => input.value === value && choice(input))
    ?.parentElement?.textContent?.trim() ?? value;
  return ['enjoyment', ...fields].filter(name => answers[name] !== undefined).map(name => {
    const value = answers[name]!;
    return [labelOf(form, name), (Array.isArray(value) ? value : [String(value)]).map(item => words(name, item)).join(', ')];
  });
}
