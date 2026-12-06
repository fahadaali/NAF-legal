// «اليوم» بتوقيت الرياض على حدّ منتصف الليل — CLAUDE.md §8.
//
// الـWorker يعمل بتوقيت غرينتش، ومنتصف الليل في الرياض هو 21:00 بغرينتش.
// فيُفحص كلُّ ما يقارن باليوم عند 20:59:59Z (آخر ثانية من يومٍ في الرياض)
// وعند 21:00:00Z (أول ثانية من اليوم التالي)، ويُشغَّل الفحص نفسه والعملية
// على توقيتاتٍ مختلفة ليُرى أن توقيت الجهاز لا أثر له.
//
//   npm run check:today
import assert from 'node:assert/strict';
import { bundle, suite } from './harness.mjs';

const t = suite(`فحوص «اليوم» بتوقيت الرياض (TZ=${process.env.TZ ?? 'النظام'})`);

const lib = await bundle(
  'today',
  `export * from './today';
   export { isEffectivePending } from './legal';
   export { stageFor } from '../cron';`
);

const BEFORE = new Date('2026-12-05T20:59:59Z'); // 23:59:59 الرياض، 5 ديسمبر
const AFTER = new Date('2026-12-05T21:00:00Z'); // 00:00:00 الرياض، 6 ديسمبر

await t.check('اليوم الميلادي يتبدّل عند منتصف ليل الرياض لا غرينتش', () => {
  assert.equal(lib.riyadhToday(BEFORE), '2026-12-05');
  assert.equal(lib.riyadhToday(AFTER), '2026-12-06');
});

await t.check('اليوم الهجري يتبدّل معه', () => {
  assert.equal(lib.riyadhHijriToday(BEFORE), '1448/06/25 هـ');
  assert.equal(lib.riyadhHijriToday(AFTER), '1448/06/26 هـ');
});

await t.check('isEffectivePending (ميلادي): نظامٌ نافذ من 6 ديسمبر يبدأ عند 00:00 الرياض', () => {
  assert.equal(lib.isEffectivePending('2026-12-06', null, BEFORE), true);
  assert.equal(lib.isEffectivePending('2026-12-06', null, AFTER), false);
});

await t.check('isEffectivePending (هجري): نظامٌ نافذ من 1448/06/26هـ يبدأ عند 00:00 الرياض', () => {
  assert.equal(lib.isEffectivePending(null, '1448/06/26هـ', BEFORE), true);
  assert.equal(lib.isEffectivePending(null, '1448/06/26هـ', AFTER), false);
});

await t.check('تذكير الموعد: موعد 6 ديسمبر «بقي يوم» قبل منتصف الليل و«ينتهي اليوم» بعده', () => {
  assert.equal(lib.daysUntil('2026-12-06', BEFORE), 1);
  assert.equal(lib.stageFor(lib.daysUntil('2026-12-06', BEFORE)), 'd1');
  assert.equal(lib.daysUntil('2026-12-06', AFTER), 0);
  assert.equal(lib.stageFor(lib.daysUntil('2026-12-06', AFTER)), 'due');
  assert.equal(lib.stageFor(lib.daysUntil('2026-12-05', AFTER)), 'overdue');
});

await t.check('نافذة التذكير (سبعة أيام) تُحسب من يوم الرياض', () => {
  assert.equal(lib.riyadhDayPlus(7, BEFORE), '2026-12-12');
  assert.equal(lib.riyadhDayPlus(7, AFTER), '2026-12-13');
  assert.equal(lib.riyadhDayPlus(30, new Date('2026-12-31T21:00:00Z')), '2027-01-31');
});

t.done();
