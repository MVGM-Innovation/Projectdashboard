// Werkdagen en Nederlandse feestdagen. Alle planningen rekenen in werkdagen.

import { addDays, dateKey, startOfDay, toDate } from './util.js';

/** Eerste paasdag (algoritme van Gauss/Meeus). */
export function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

const cache = new Map();
/** Feestdagen waarop de meeste kantoren dicht zijn: Map van datum → naam. */
export function holidays(year) {
  if (cache.has(year)) return cache.get(year);
  const pasen = easter(year);
  const koningsdag = new Date(year, 3, 27);
  const map = new Map([
    [dateKey(new Date(year, 0, 1)), 'Nieuwjaarsdag'],
    [dateKey(addDays(pasen, 1)), 'Tweede paasdag'],
    [dateKey(koningsdag.getDay() === 0 ? addDays(koningsdag, -1) : koningsdag), 'Koningsdag'],
    [dateKey(addDays(pasen, 39)), 'Hemelvaartsdag'],
    [dateKey(addDays(pasen, 50)), 'Tweede pinksterdag'],
    [dateKey(new Date(year, 11, 25)), 'Eerste kerstdag'],
    [dateKey(new Date(year, 11, 26)), 'Tweede kerstdag'],
  ]);
  cache.set(year, map);
  return map;
}

export const holidayName = (d) => { d = toDate(d); return holidays(d.getFullYear()).get(dateKey(d)) || null; };
export const isWorkday = (d) => { d = toDate(d); return d.getDay() !== 0 && d.getDay() !== 6 && !holidayName(d); };

/** De dag zelf als het een werkdag is, anders de eerstvolgende werkdag. */
export function nextWorkday(d) { d = startOfDay(d); while (!isWorkday(d)) d = addDays(d, 1); return d; }
/** De dag zelf als het een werkdag is, anders de laatste werkdag ervoor. */
export function prevWorkday(d) { d = startOfDay(d); while (!isWorkday(d)) d = addDays(d, -1); return d; }

/** n werkdagen verder (n = 0: de eerstvolgende werkdag; negatief = terug). */
export function addWorkdays(d, n) {
  const dir = n < 0 ? -1 : 1;
  let out = dir > 0 ? nextWorkday(d) : prevWorkday(d);
  for (let left = Math.abs(Math.round(n)); left > 0;) { out = addDays(out, dir); if (isWorkday(out)) left--; }
  return out;
}

/** Aantal werkdagen van a tot en met b (0 als b vóór a ligt). */
export function workdaysBetween(a, b) {
  let d = startOfDay(a);
  const end = startOfDay(b);
  let n = 0;
  while (d <= end) { if (isWorkday(d)) n++; d = addDays(d, 1); }
  return n;
}

/** Eerstvolgende vrijdag op of na d (en als dat een feestdag is: de werkdag ervoor). */
export function fridayOnOrAfter(d) {
  d = startOfDay(d);
  return prevWorkday(addDays(d, (5 - d.getDay() + 7) % 7));
}
