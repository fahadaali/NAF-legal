/* ============================================================
   العدد ومعدوده لنصوص الخادم — نسخةٌ من naf-format في السجل
   (fahadaali/naf-ui#v2.20.0، registry/naf/lib/format.ts) حرفاً بحرف:
   formatNumber وisolate وformatCount وCOUNT_FORMS وحدها.

   الخادم لا يقرأ مكتبة الواجهة (`web/src/lib/format.ts`)، وما يكتبه —
   إشعار الموعد، وخطأ الاستيراد، وردود أدوات MCP — نصٌّ يصل القارئ فيلزمه
   ما يلزم الواجهة: «العدد والمعدود» في naf-terms.md §٥. لا تعدّل هنا؛
   التغيير في السجل أولاً ثم يُنقل إلى النسختين.
   ============================================================ */

const NUMBER_FORMAT = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
})

/** يعزل قيمةً داخل نصٍّ عربي بـ FSI/PDI — مقابل <bdi> في نصٍّ لا يقبل عنصراً. */
export function isolate(value: string | number): string {
  return `\u2068${value}\u2069`
}

/** عدد صحيح بفاصل آلاف: 12400 -> "12,400" */
export function formatNumber(value: number): string {
  return NUMBER_FORMAT.format(value)
}

const PLURAL = new Intl.PluralRules("ar")

/** صيغ المعدود الخمس بالرفع؛ `{n}` موضع العدد. naf-terms.md «العدد والمعدود». */
export interface CountForms {
  /** 1 — بلا رقم: «يوم واحد». */
  one: string
  /** 2 — المثنّى بلا رقم: «يومان». */
  two: string
  /** 3–10 (و103–110…): جمعٌ مجرور — «{n} أيام». */
  few: string
  /** 11–99 (و111–199…): مفردٌ منصوب — «{n} يوماً». */
  many: string
  /** 0 و100 و101–102…: مفردٌ مجرور — «{n} يوم». */
  other: string
}

/**
 * عددٌ ومعدوده بالمطابقة: (3, COUNT_FORMS.day) -> "3 أيام"، (2, …) -> "يومان".
 *
 * العربية تغيّر المعدود بحسب العدد ستّ مرات، و«‹N› يوم» بصيغةٍ واحدة صحيحةٌ
 * في بعضها خاطئةٌ في أكثرها. الفئة من Intl.PluralRules("ar")، والصفر يأخذ
 * صيغة other. والرقم غربيٌّ معزول الاتجاه داخل النصّ. والصيغ بالرفع، فتوضع
 * العبارة حيث تُرفع: مبتدأً أو فاعلاً أو بعد نقطتين — لا بعد حرف جرّ.
 */
export function formatCount(value: number, forms: CountForms): string {
  const category = PLURAL.select(value)
  const form = category === "zero" ? forms.other : forms[category as keyof CountForms]
  return form.replace("{n}", isolate(formatNumber(value)))
}

/** صيغ المعدودات المشتركة — مرآة جدول naf-terms.md «العدد والمعدود». */
export const COUNT_FORMS = {
  day: { one: "يوم واحد", two: "يومان", few: "{n} أيام", many: "{n} يوماً", other: "{n} يوم" },
  article: { one: "مادة واحدة", two: "مادتان", few: "{n} مواد", many: "{n} مادةً", other: "{n} مادة" },
  principle: { one: "مبدأ واحد", two: "مبدآن", few: "{n} مبادئ", many: "{n} مبدأً", other: "{n} مبدأ" },
  law: { one: "نظام واحد", two: "نظامان", few: "{n} أنظمة", many: "{n} نظاماً", other: "{n} نظام" },
  item: { one: "عنصر واحد", two: "عنصران", few: "{n} عناصر", many: "{n} عنصراً", other: "{n} عنصر" },
  result: { one: "نتيجة واحدة", two: "نتيجتان", few: "{n} نتائج", many: "{n} نتيجةً", other: "{n} نتيجة" },
  version: { one: "نسخة واحدة", two: "نسختان", few: "{n} نسخ", many: "{n} نسخةً", other: "{n} نسخة" },
  message: { one: "رسالة واحدة", two: "رسالتان", few: "{n} رسائل", many: "{n} رسالةً", other: "{n} رسالة" },
  change: { one: "تغيير واحد", two: "تغييران", few: "{n} تغييرات", many: "{n} تغييراً", other: "{n} تغيير" },
  part: { one: "جزء واحد", two: "جزآن", few: "{n} أجزاء", many: "{n} جزءاً", other: "{n} جزء" },
  clause: { one: "بند واحد", two: "بندان", few: "{n} بنود", many: "{n} بنداً", other: "{n} بند" },
  transaction: { one: "عملية واحدة", two: "عمليتان", few: "{n} عمليات", many: "{n} عمليةً", other: "{n} عملية" },
  account: { one: "حساب واحد", two: "حسابان", few: "{n} حسابات", many: "{n} حساباً", other: "{n} حساب" },
  conversation: { one: "محادثة واحدة", two: "محادثتان", few: "{n} محادثات", many: "{n} محادثةً", other: "{n} محادثة" },
  post: { one: "منشور واحد", two: "منشوران", few: "{n} منشورات", many: "{n} منشوراً", other: "{n} منشور" },
  block: { one: "كتلة واحدة", two: "كتلتان", few: "{n} كتل", many: "{n} كتلةً", other: "{n} كتلة" },
  platform: { one: "منصة واحدة", two: "منصتان", few: "{n} منصات", many: "{n} منصةً", other: "{n} منصة" },
  news: { one: "خبر واحد", two: "خبران", few: "{n} أخبار", many: "{n} خبراً", other: "{n} خبر" },
  campaign: { one: "حملة واحدة", two: "حملتان", few: "{n} حملات", many: "{n} حملةً", other: "{n} حملة" },
  tweet: { one: "تغريدة واحدة", two: "تغريدتان", few: "{n} تغريدات", many: "{n} تغريدةً", other: "{n} تغريدة" },
  metric: { one: "مؤشر واحد", two: "مؤشران", few: "{n} مؤشرات", many: "{n} مؤشراً", other: "{n} مؤشر" },
  second: { one: "ثانية واحدة", two: "ثانيتان", few: "{n} ثوانٍ", many: "{n} ثانيةً", other: "{n} ثانية" },
  draft: { one: "مسودة واحدة", two: "مسودتان", few: "{n} مسودات", many: "{n} مسودةً", other: "{n} مسودة" },
  field: { one: "حقل واحد", two: "حقلان", few: "{n} حقول", many: "{n} حقلاً", other: "{n} حقل" },
  page: { one: "صفحة واحدة", two: "صفحتان", few: "{n} صفحات", many: "{n} صفحةً", other: "{n} صفحة" },
} satisfies Record<string, CountForms>
