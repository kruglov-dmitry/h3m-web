// Stars, and the few answers sent with one click. What was not saved yet is kept and sent again.
import { addAnswers, ApiError, type Answers, type FeedbackState, type Play } from './api';
import { read, remove, write } from './storage';
import { button, element, explain } from './ui';

export const labels = ['Poor', 'Disappointing', 'Good', 'Very good', 'Excellent'];
export const thanksText = 'Thank you! Your feedback helps shape future adventures.';

export type Unsent = { map_code: string; name: string; answers: Answers };
export const unsentName = (id: string) => `answers:${id}`;

type Hooks = {
  saved(play: Play, state: FeedbackState): void;
  lost(error: unknown): Promise<boolean>;
  changed(): void;
  report(play: Play, saving: Promise<void>): void;
  thanks(play: Play): HTMLElement[]; // What is offered after a rating.
};
let hooks: Hooks;
export const setUp = (given: Hooks) => { hooks = given; };

const pending = new Map<string, Promise<void>>();
const failed = new Set<string>(), thanked = new Set<string>();
const ratedAt = new Map<string, string>(); // Where a rating was given: only that place says thank you.
export const justRated = (id: string, place: string) => thanked.has(id) && !failed.has(id) && ratedAt.get(id) === place;

type Widget = { place: string; play: Play; node: HTMLElement; extras: boolean };
const widgets = new Map<string, Widget>();

const chosen = (play: Play) => (read<Unsent>(unsentName(play.id))?.answers.enjoyment as number | undefined) ?? play.enjoyment;

function paint({ place, play, node, extras }: Widget) {
  const value = chosen(play) ?? 0;
  const busy = pending.has(play.id);
  node.setAttribute('aria-busy', String(busy));
  node.classList.toggle('saved', !busy && !failed.has(play.id) && value > 0);
  node.querySelectorAll('.star').forEach((star, index) => {
    star.classList.toggle('on', index + 1 <= value);
    star.classList.toggle('half', index + .5 === value);
    star.setAttribute('aria-pressed', String(index + 1 === value));
  });
  const unsent = read<Unsent>(unsentName(play.id))?.answers;
  const note = failed.has(play.id)
    ? `Your ${unsent && !unsent.enjoyment ? 'answer' : 'rating'} is not saved yet. It is kept in this browser.`
    : busy ? 'Saving…' : justRated(play.id, place) ? thanksText
    : value && place !== 'row' ? `Your rating: ${labels[value - 1] ?? `${value} of 5`}` : '';
  const line = node.querySelector<HTMLElement>('.star-note')!;
  // Every place shows the state, and only the one that was used says it aloud.
  line.setAttribute('aria-live', ratedAt.get(play.id) === place ? 'polite' : 'off');
  if (line.dataset.note !== note) {
    line.dataset.note = note;
    line.textContent = note;
    if (failed.has(play.id)) line.append(button('Try again', () => void flush(play), `Try again to rate ${play.name}`));
  }
  const offer = extras && justRated(play.id, place);
  const after = node.querySelector('.star-after');
  if (!offer) after?.remove();
  else if (!after) {
    const made = document.createElement('div');
    made.className = 'actions star-after';
    made.append(...hooks.thanks(play));
    node.append(made);
  }
}

export function repaint() {
  widgets.forEach(paint);
}

// One widget for each place and play, so focus survives a redraw.
export function stars(place: string, play: Play, question: string, extras = true) {
  const key = `${place}:${play.id}`;
  const known = widgets.get(key);
  if (known) {
    known.play = play;
    paint(known);
    return known.node;
  }
  const node = document.createElement('div');
  node.className = 'stars';
  node.setAttribute('role', 'group');
  node.setAttribute('aria-label', `Rate ${play.name}`);
  const asked = document.createElement('p');
  asked.className = 'stars-question';
  asked.textContent = question;
  asked.hidden = !question;
  const row = document.createElement('div');
  row.className = 'star-row';
  const widget: Widget = { place, play, node, extras };
  row.append(...labels.map((label, index) => {
    const star = button('★', () => rate(widget.play, index + 1, place), label, 'star');
    star.title = label;
    star.addEventListener('keydown', event => {
      const step = ({ ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 } as Record<string, number>)[event.key];
      if (!step) return;
      event.preventDefault();
      (row.children[(index + step + 5) % 5] as HTMLElement).focus();
    });
    return star;
  }));
  const note = document.createElement('p');
  note.className = 'star-note';
  node.append(asked, row, note);
  widgets.set(key, widget);
  paint(widget);
  return node;
}

function rate(play: Play, value: number, place: string) {
  // Sent even when it looks unchanged: another tab may have changed it. The server ignores a repeat.
  ratedAt.set(play.id, place);
  const saving = answer(play, { enjoyment: value });
  if (place !== 'report') hooks.report(play, saving);
}

export function answer(play: Play, answers: Answers) {
  const kept = read<Unsent>(unsentName(play.id));
  write(unsentName(play.id), { map_code: play.map_code, name: play.name, answers: { ...kept?.answers, ...answers } });
  return flush(play);
}

// Sends what is kept, one request at a time. A later choice goes after the one on its way.
export function flush(play: Play): Promise<void> {
  const active = pending.get(play.id);
  if (active) {
    repaint();
    return active;
  }
  const saving = Promise.resolve().then(() => send(play));
  pending.set(play.id, saving);
  failed.delete(play.id);
  hooks.changed();
  return saving;
}

async function send(play: Play) {
  const name = unsentName(play.id);
  let rated = false;
  try {
    for (let wanted = read<Unsent>(name); wanted; wanted = read<Unsent>(name)) {
      const state = await addAnswers(play.id, wanted.answers);
      if (JSON.stringify(read<Unsent>(name)?.answers) === JSON.stringify(wanted.answers)) remove(name);
      rated ||= 'enjoyment' in wanted.answers;
      hooks.saved(play, state);
    }
    if (rated) thanked.add(play.id);
  } catch (error) {
    const code = error instanceof ApiError ? error.code : '';
    if (await hooks.lost(error)) return;
    if (code === 'not_found' || code === 'invalid_input') {
      remove(name);
      element('status').textContent = code === 'not_found'
        ? `${play.name} is no longer in your list, so the rating was not saved.`
        : `The server did not accept the rating of ${play.name}.`;
    } else {
      failed.add(play.id);
      if (!ratedAt.has(play.id)) element('status').textContent = `Not saved. ${explain(error)}`;
    }
  } finally {
    pending.delete(play.id);
    repaint();
    hooks.changed();
  }
}
