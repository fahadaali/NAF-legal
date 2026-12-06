/**
 * «اليوم» بتوقيت الرياض — لمقارنات الخادم، لا للعرض.
 *
 * كان الخادم يأخذ اليوم من `toISOString()`، أي بتوقيت غرينتش. والـWorker يعمل
 * بتوقيت غرينتش، فبين منتصف الليل والثالثة فجراً بتوقيت الرياض كان «اليوم»
 * هو اليوم السابق: نظامٌ يبدأ العمل به اليوم يبقى «لم يبدأ العمل به» ثلاث
 * ساعات، وإلغاءٌ حلّ يومه لا يسري، وتذكير الموعد يتأخّر يوماً.
 *
 * والتاريخ مأخوذ من naf-format (`formatDate` و`formatHijriDate`، وكلاهما
 * مضبوط على Asia/Riyadh)، لا من فارقٍ مكتوب باليد (CLAUDE.md §8).
 */
import { formatDate, formatHijriDate } from './naf-format';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** تاريخ اليوم ميلادياً `YYYY-MM-DD` بتوقيت الرياض. */
export function riyadhToday(now: Date = new Date()): string {
  const day = formatDate(now).replace(/\//g, '-');
  if (!ISO_DAY.test(day)) throw new Error(`riyadhToday: unexpected date ${day}`);
  return day;
}

/** تاريخ اليوم هجرياً (أم القرى) بتوقيت الرياض: «1448/06/25 هـ». */
export function riyadhHijriToday(now: Date = new Date()): string {
  return formatHijriDate(now);
}

/**
 * عدد الأيام التقويمية من اليوم (بتوقيت الرياض) إلى تاريخٍ `YYYY-MM-DD`.
 * سالبٌ للفائت، وصفرٌ لليوم نفسه. حسابٌ على التقويم لا على الساعات.
 */
export function daysUntil(due: string, now: Date = new Date()): number {
  return Math.round((Date.parse(due + 'T00:00:00Z') - Date.parse(riyadhToday(now) + 'T00:00:00Z')) / 86_400_000);
}

/** تاريخٌ `YYYY-MM-DD` بعد عددٍ من الأيام التقويمية من اليوم بتوقيت الرياض. */
export function riyadhDayPlus(days: number, now: Date = new Date()): string {
  const [y, m, d] = riyadhToday(now).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * تاريخٌ `YYYY-MM-DD` حرفاً جاهزاً لـSQL: `'2026-12-06'`.
 *
 * أجزاء SQL التي تقارن باليوم (حال الإلغاء والسريان) تأخذ التاريخ معاملاً ولا
 * تحسبه، والعمليةُ الواحدة تحسبه مرّةً بـ`riyadhToday()` وتمرّره إليها كلِّها،
 * فلا يقع استعلامان من عمليةٍ واحدة على جانبَي منتصف الليل. ويُفحص بالصيغة قبل
 * كل إدراج: ليس مُدخلاً من مستخدم، والفحص يمنع أن يدخل الاستعلامَ غيرُ تاريخ.
 */
export function sqlDay(day: string): string {
  if (!ISO_DAY.test(day)) throw new Error(`sqlDay: not a YYYY-MM-DD date: ${day}`);
  return `'${day}'`;
}
