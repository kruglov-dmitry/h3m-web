// The API advertises the available strengths and resolves the chosen preset for each map.
import type { OpponentCapability, OpponentRequest, OpponentInfo, OpponentPreset } from './api';
import { read, remove, write } from './storage';
import { element } from './ui';

const categoryNames: Record<string, string> = {
  base_development: 'Base development', starting_resources: 'Starting resources',
  starting_army: 'Starting army', hero_development: 'Hero development', timed_reinforcements: 'Timed reinforcements',
};
const label = (name: string) => categoryNames[name] ?? name.replaceAll('_', ' ').replace(/^./, char => char.toUpperCase());
const chooser = element<HTMLFieldSetElement>('opponent-choice');
const select = element<HTMLSelectElement>('opponent-preset');
const controls = element('opponent-categories');
let capability: OpponentCapability | undefined;
let chosen: OpponentRequest | undefined;
let custom: Record<string, string> | undefined;

function option(value: string) {
  return new Option(label(value), value);
}

// A saved preference is usable only if the current release advertises it.
function valid(request: OpponentRequest | undefined, available: OpponentCapability): request is OpponentRequest {
  if (!request) return false;
  if (request.preset !== 'custom') return Object.hasOwn(available.presets, request.preset);
  return Boolean(request.categories && Object.keys(request.categories).length === available.categories.length
    && available.categories.every(name => available.levels.includes(request.categories[name])));
}

export const opponentChoice = () => chosen;
export const opponentSupported = (request: OpponentRequest) => Boolean(capability && valid(request, capability));

function draw() {
  if (!capability || !chosen) return;
  select.value = chosen.preset;
  controls.hidden = chosen.preset !== 'custom';
  if (chosen.preset === 'custom') {
    const categories = chosen.categories;
    controls.querySelectorAll('select').forEach(input => { input.value = categories[input.name]; });
  }
}

function remember() {
  write('opponent', chosen);
  draw();
}

export function setOpponentCapability(available: OpponentCapability | undefined) {
  capability = available;
  chooser.hidden = !available;
  if (!available) {
    chosen = custom = undefined;
    select.replaceChildren();
    controls.replaceChildren();
    remove('opponent');
    return;
  }
  const saved = chosen ?? read<OpponentRequest>('opponent');
  chosen = valid(saved, available) ? saved : { preset: 'standard' };
  custom = chosen.preset === 'custom' ? chosen.categories : undefined;
  select.replaceChildren(...Object.keys(available.presets).map(option), option('custom'));
  controls.replaceChildren(...available.categories.map(category => {
    const row = document.createElement('div');
    const name = document.createElement('label');
    name.textContent = label(category);
    const input = document.createElement('select');
    input.name = category;
    input.id = `opponent-${category}`;
    name.htmlFor = input.id;
    input.replaceChildren(...available.levels.map(option));
    input.addEventListener('change', () => {
      if (chosen?.preset !== 'custom') return;
      custom = { ...chosen.categories, [category]: input.value };
      chosen = { preset: 'custom', categories: custom };
      remember();
    });
    row.append(name, input);
    return row;
  }));
  remember();
}

select.addEventListener('change', () => {
  if (!capability || !chosen) return;
  if (select.value === 'custom') {
    const from = chosen.preset === 'custom' ? chosen.categories : capability.presets[chosen.preset];
    custom ??= { ...from };
    chosen = { preset: 'custom', categories: custom };
  } else {
    chosen = { preset: select.value as OpponentPreset };
  }
  remember();
});

export function opponentSummary(info: OpponentInfo | undefined) {
  return info ? `AI strength: ${label(info.requested.preset)}` : '';
}

// Existing map information comes only from the map's own metadata, independently of the current release.
export function opponentDetails(info: OpponentInfo) {
  const details = document.createElement('details');
  details.className = 'opponent-info';
  const summary = document.createElement('summary');
  summary.textContent = opponentSummary(info);
  const strengths = document.createElement('dl');
  for (const [category, level] of Object.entries(info.resolved)) {
    const row = document.createElement('div');
    const name = document.createElement('dt');
    name.textContent = label(category);
    const value = document.createElement('dd');
    value.textContent = label(level);
    row.append(name, value);
    strengths.append(row);
  }
  details.append(summary, strengths);
  return details;
}
