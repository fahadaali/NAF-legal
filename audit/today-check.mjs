// «اليوم» بتوقيت الرياض على حدّ منتصف الليل — CLAUDE.md §8.
//
// الـWorker يعمل بتوقيت غرينتش، ومنتصف الليل في الرياض هو 21:00 بغرينتش.
// فيُفحص كلُّ ما يقارن باليوم عند 20:59:59Z (آخر ثانية من يومٍ في الرياض)
// وعند 21:00:00Z (أول ثانية من اليوم التالي)، ويُشغَّل الفحص نفسه والعملية
// على توقيتاتٍ مختلفة ليُرى أن توقيت الجهاز لا أثر له.
//
//   npm run check:today
import assert from 'node:assert/strict';
import { bundle, makeDb, suite } from './harness.mjs';

const t = suite(`فحوص «اليوم» بتوقيت الرياض (TZ=${process.env.TZ ?? 'النظام'})`);

const lib = await bundle(
  'today',
  `export * from './today';
   export { isEffectivePending, hiddenReason, listLaws, lawArticleStats, pendingEmbeddings } from './legal';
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

// ── استعلامات SQL على قاعدةٍ حقيقية من ملفات الهجرة ──
// الساعة مثبّتة على الحدّ: `new Date()` و`Date.now()` يعيدان اللحظة المطلوبة،
// فتمرّ الاستعلامات بـ`riyadhToday()` كما تمرّ في الـWorker.
const RealDate = globalThis.Date;
function at(instant, fn) {
  const fixed = instant.getTime();
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [fixed])); }
    static now() { return fixed; }
  };
  return Promise.resolve(fn()).finally(() => { globalThis.Date = RealDate; });
}

const { sqlite, DB } = await makeDb();
const env = { DB };
const insert = sqlite.prepare(`INSERT INTO legal_chunks
  (id, law_id, text, embed_text, text_norm, handle_norm, embed_hash, imported_at, updated_at,
   law_pending, law_effective_from, scheduled_repeal_from)
  VALUES (?, ?, 'نص', 'نص', 'نص', '', 'h', 0, 0, ?, ?, ?)`);
// مادةٌ يحلّ إلغاؤها المجدول في 6 ديسمبر، ومادةٌ من نظامٍ يبدأ العمل به في 6 ديسمبر.
insert.run('ملغاة-غدا/1', 'ملغاة-غدا', 0, null, '2026-12-06');
insert.run('نافذ-غدا/1', 'نافذ-غدا', 1, '2026-12-06', null);

await t.check('repealDueSql/effectiveSql: الإلغاء المجدول يسري عند 00:00 الرياض (hiddenReason)', async () => {
  assert.equal(await at(BEFORE, () => lib.hiddenReason(env, 'ملغاة-غدا/1')), 'review');
  assert.equal(await at(AFTER, () => lib.hiddenReason(env, 'ملغاة-غدا/1')), 'repealed');
});

await t.check('effectiveSql/repealedSql في بطاقة النظام: نافذة قبل منتصف الليل وملغاة بعده (listLaws)', async () => {
  const card = async (when) => (await at(when, () => lib.listLaws(env))).find((l) => l.law_id === 'ملغاة-غدا');
  const before = await card(BEFORE), after = await card(AFTER);
  assert.equal(before.effective, 1); assert.equal(before.repealed, 0);
  assert.equal(after.effective, 0); assert.equal(after.repealed, 1);
});

await t.check('lawSummarySelect: النظام «لم يبدأ العمل به» حتى 00:00 الرياض ثم نافذ', async () => {
  const card = async (when) => (await at(when, () => lib.listLaws(env))).find((l) => l.law_id === 'نافذ-غدا');
  assert.equal((await card(BEFORE)).law_pending, 1);
  assert.equal((await card(AFTER)).law_pending, 0);
});

await t.check('scheduled_repeal في إحصاء النظام: مجدولٌ قبل منتصف الليل، ملغى بعده (lawArticleStats)', async () => {
  const before = await at(BEFORE, () => lib.lawArticleStats(env, 'ملغاة-غدا'));
  const after = await at(AFTER, () => lib.lawArticleStats(env, 'ملغاة-غدا'));
  assert.equal(before.scheduledRepeal, 1); assert.equal(before.effective, 1);
  assert.equal(after.scheduledRepeal, 0); assert.equal(after.repealed, 1);
});

await t.check('embeddableSql: المادة تخرج من طابور التضمين عند 00:00 الرياض (pendingEmbeddings)', async () => {
  assert.equal(await at(BEFORE, () => lib.pendingEmbeddings(env)), 2);
  assert.equal(await at(AFTER, () => lib.pendingEmbeddings(env)), 1);
});

await t.check('sqlDay يرفض ما ليس تاريخاً قبل إدراجه', () => {
  assert.equal(lib.sqlDay('2026-12-06'), "'2026-12-06'");
  assert.throws(() => lib.sqlDay("2026-12-06' OR 1=1 --"));
  assert.throws(() => lib.sqlDay('2026/12/06'));
});

t.done();
