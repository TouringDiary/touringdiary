import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY_COLORS, dayActionSurface, dayTitleTone, resolveDayColor } from './dayColors';

test('la tavolozza tiene il blu mare per primo, poi verde, giallo e rosso', () => {
  assert.deepEqual(
    DAY_COLORS.map((color) => color.id),
    ['sea', 'emerald', 'yellow', 'rose', 'amber', 'blue', 'slate'],
  );
  assert.equal(DAY_COLORS[0].className, 'bg-sky-700 text-white');
});

test('un giorno senza colore salvato usa il blu mare', () => {
  const color = resolveDayColor(undefined);
  assert.equal(color.id, 'sea');
  assert.equal(color, DAY_COLORS[0]);
});

function luminance(hex: string): number {
  const channels = [1, 3, 5].map(
    (offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255,
  );
  const linear = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

function contrastOnWhite(hex: string): number {
  return contrast('#ffffff', hex);
}

test('un colore già salvato resta quello, compresa l’ambra precedente', () => {
  assert.equal(resolveDayColor('bg-amber-700 text-white').id, 'amber');
  assert.equal(resolveDayColor('bg-amber-600 text-white').id, 'amber');
  assert.equal(resolveDayColor('bg-amber-600 text-white').className, 'bg-amber-700 text-white');
  assert.equal(resolveDayColor('bg-emerald-700 text-white').id, 'emerald');
  assert.equal(resolveDayColor('bg-emerald-600 text-white').id, 'emerald');
  assert.equal(resolveDayColor('bg-emerald-600 text-white').className, 'bg-emerald-700 text-white');
  assert.equal(resolveDayColor('bg-blue-600 text-white').id, 'blue');
  assert.equal(resolveDayColor('bg-rose-600 text-white').id, 'rose');
  assert.equal(resolveDayColor('bg-rose-600 text-white').hex, '#f43f5e');
  assert.equal(resolveDayColor('bg-[#c62828] text-white').id, 'rose');
  assert.equal(resolveDayColor('bg-[#c62828] text-white').hex, '#f43f5e');
  assert.equal(resolveDayColor('bg-slate-600 text-white').id, 'slate');
  assert.equal(resolveDayColor('bg-yellow-700 text-white').id, 'yellow');
  assert.equal(resolveDayColor('bg-yellow-700 text-white').hex, '#eab308');
  assert.equal(resolveDayColor('bg-[#887600] text-white').id, 'yellow');
  assert.equal(resolveDayColor('bg-[#887600] text-white').hex, '#eab308');
  assert.equal(resolveDayColor('bg-[#946b00] text-white').id, 'yellow');
  assert.equal(resolveDayColor('bg-[#946b00] text-white').hex, '#eab308');
});

test('giallo e rosso usano gli hex richiesti e la tinta profonda resta AA', () => {
  const yellow = DAY_COLORS.find((color) => color.id === 'yellow');
  const rose = DAY_COLORS.find((color) => color.id === 'rose');
  assert.ok(yellow);
  assert.ok(rose);
  assert.equal(yellow.label, 'Giallo Oro');
  assert.equal(yellow.className, 'bg-[#eab308] text-white');
  assert.equal(yellow.className.split(' ')[0], 'bg-[#eab308]');
  assert.equal(yellow.hex, '#eab308');
  assert.equal(yellow.hexDeep, '#947105');
  assert.equal(rose.label, 'Rosso Vivo');
  assert.equal(rose.className, 'bg-[#f43f5e] text-white');
  assert.equal(rose.className.split(' ')[0], 'bg-[#f43f5e]');
  assert.equal(rose.hex, '#f43f5e');
  assert.equal(rose.hexDeep, '#d90c2f');
  assert.ok(contrastOnWhite(yellow.hex) < 4.5);
  assert.ok(contrastOnWhite(rose.hex) < 4.5);
  assert.ok(contrastOnWhite(yellow.hexDeep) >= 4.5);
  assert.ok(contrastOnWhite(rose.hexDeep) >= 4.5);
  assert.ok(contrastOnWhite(yellow.hexDeep) > contrastOnWhite(yellow.hex));
  assert.ok(contrastOnWhite(rose.hexDeep) > contrastOnWhite(rose.hex));
  assert.equal(DAY_COLORS.find((color) => color.id === 'sea')?.hex, '#0369a1');
  assert.equal(DAY_COLORS.find((color) => color.id === 'emerald')?.hex, '#047857');
  assert.equal(DAY_COLORS.find((color) => color.id === 'amber')?.hex, '#b45309');
  assert.equal(DAY_COLORS.find((color) => color.id === 'blue')?.hex, '#2563eb');
  assert.equal(DAY_COLORS.find((color) => color.id === 'slate')?.hex, '#475569');
});

test('la selezione segue l’id del colore risolto, non la posizione', () => {
  const stored = 'bg-[#eab308] text-white';
  const dayStyle = resolveDayColor(stored);
  const selected = DAY_COLORS.filter((color) => color.id === dayStyle.id);
  assert.deepEqual(
    selected.map((color) => color.id),
    ['yellow'],
  );
  assert.equal(
    DAY_COLORS.findIndex((color) => color.id === dayStyle.id),
    2,
  );
  assert.equal(resolveDayColor('bg-sky-700 text-white').id, 'sea');
  assert.notEqual(resolveDayColor('bg-sky-700 text-white').id, 'yellow');
});

test('il testo bianco sulla tavolozza raggiunge il contrasto AA dove la tinta lo consente', () => {
  for (const color of DAY_COLORS) {
    assert.ok(
      contrastOnWhite(color.hexDeep) >= 4.5,
      `${color.label} deep ${color.hexDeep} ${contrastOnWhite(color.hexDeep).toFixed(2)}`,
    );
    if (color.id === 'yellow' || color.id === 'rose') continue;
    assert.ok(
      contrastOnWhite(color.hex) >= 4.5,
      `${color.label} ${color.hex} ${contrastOnWhite(color.hex).toFixed(2)}`,
    );
  }
});

test('intestazione e tab usano la tinta originale e un testo AA', () => {
  const ink = '#1c1917';
  for (const color of DAY_COLORS) {
    const tone = dayTitleTone(color);
    assert.equal(tone.background, color.hex);
    const foregroundOnBackground = contrast(tone.foreground, tone.background);
    assert.ok(
      foregroundOnBackground >= 4.5,
      `${color.label} ${tone.foreground} on ${tone.background} ${foregroundOnBackground.toFixed(2)}`,
    );
  }
  const yellow = DAY_COLORS.find((color) => color.id === 'yellow');
  const rose = DAY_COLORS.find((color) => color.id === 'rose');
  assert.ok(yellow);
  assert.ok(rose);
  assert.equal(dayTitleTone(yellow).foreground, ink);
  assert.equal(dayTitleTone(rose).foreground, ink);
  for (const id of ['sea', 'emerald', 'amber', 'blue', 'slate']) {
    const color = DAY_COLORS.find((entry) => entry.id === id);
    assert.ok(color);
    assert.equal(dayTitleTone(color).foreground, '#ffffff');
  }
});

test('il box azioni schiarisce la tinta del giorno senza cambiare la pill', () => {
  const surfaces = DAY_COLORS.map((color) => dayActionSurface(color));
  assert.equal(new Set(surfaces).size, DAY_COLORS.length);
  for (const color of DAY_COLORS) {
    const surface = dayActionSurface(color);
    assert.match(surface, /^#[0-9a-f]{6}$/);
    assert.notEqual(surface, color.hex);
    assert.equal(dayTitleTone(color).background, color.hex);
    assert.ok(
      luminance(surface) > luminance(color.hex),
      `${color.label} ${surface} non è più chiaro di ${color.hex}`,
    );
  }
});

test('un valore non riconosciuto non diventa un colore a caso: la resa torna al blu mare', () => {
  const stored = 'bg-pink-500 text-white';
  const resolved = resolveDayColor(stored);
  assert.equal(stored, 'bg-pink-500 text-white');
  assert.equal(resolved, DAY_COLORS[0]);
  assert.equal(resolved.id, 'sea');
  assert.equal(resolveDayColor('bg-orange-500 text-white'), DAY_COLORS[0]);
});

test('il velo chiaro del tab selezionato lascia il testo almeno AA', () => {
  const glass = 0.06;
  const mix = (hex: string) => {
    const channel = (offset: number) =>
      Math.round(Number.parseInt(hex.slice(offset, offset + 2), 16) * (1 - glass) + 255 * glass)
        .toString(16)
        .padStart(2, '0');
    return `#${channel(1)}${channel(3)}${channel(5)}`;
  };
  for (const color of DAY_COLORS) {
    const tone = dayTitleTone(color);
    const ratio = contrast(tone.foreground, mix(color.hex));
    assert.ok(ratio >= 4.5, `${color.label} ${tone.foreground} su velo ${ratio.toFixed(2)}`);
  }
});
