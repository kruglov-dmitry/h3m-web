// Portraits of the towns, rendered from the same models as the towns on the map pictures.
const files = import.meta.glob<string>('../../pilot/art/town-*.webp', { eager: true, query: '?url', import: 'default' });

export function townPortrait(town: string) {
  const file = files[`../../pilot/art/town-${town}.webp`];
  if (!file) return undefined;
  const image = document.createElement('img');
  image.src = file;
  image.alt = '';
  image.width = 72;
  image.height = 58;
  return image;
}
