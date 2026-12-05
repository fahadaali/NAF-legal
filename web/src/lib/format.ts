/* ============================================================
   دوال التنسيق المشتركة لمنصات ناف.
   لا تنسّق رقماً ولا تاريخاً ولا مبلغاً في مكوّن. من هنا حصراً.

   القواعد المعتمدة:
   - أرقام غربية دائماً
   - فاصل الآلاف بالفاصلة
   - المبالغ بخانتين عشريتين دائماً
   - الوقت بنظام ٢٤ ساعة
   - التاريخ الميلادي: 2026/07/26
   - التاريخ الهجري: 1448/02/11 هـ
   ============================================================ */

const AMOUNT_FORMAT = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const NUMBER_FORMAT = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
})

const PERCENT_FORMAT = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
})

const HIJRI_FORMAT = new Intl.DateTimeFormat("en-US-u-ca-islamic-umalqura-nu-latn", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

function toDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value)
}

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

/**
 * يعزل قيمة اتجاهياً داخل نص عربي.
 *
 * للسلاسل الخام التي لا يصلح فيها <bdi>: رسائل confirm ونصوص الحالة
 * والتنبيهات. في JSX استعمل <bdi> لا هذه.
 *
 * المحرفان U+2068 (عزل أول) و U+2069 (إنهاء العزل).
 *
 * القاعدة توجب عزل كل رقم وتاريخ ومبلغ، و<bdi> يغطّي JSX وحده — فبدون
 * هذه الدالة تبقى كل رسالة فيها رقم منحرفة.
 *
 * @example
 *   setMsg(`تم حذف ${isolate(count)} عنصراً`)
 *   confirm(`حذف ${isolate(n)} عنصراً نهائياً؟`)
 */
export function isolate(value: string | number): string {
  return `\u2068${value}\u2069`
}

/** المبلغ بلا رمز العملة: 12400 -> "12,400.00" */
export function formatAmount(value: number): string {
  return AMOUNT_FORMAT.format(value)
}

/**
 * مبلغ بالدولار الأمريكي: 12.4 -> "12.40 $".
 *
 * للتكاليف التي تُدفع بالدولار فعلاً، كفاتورة مزوّد نموذج الذكاء الاصطناعي
 * أو خدمة سحابية، تُعرض كما تصدر بها الفاتورة بلا تحويل. ليست بديلاً عن
 * الريال: كل مبلغ تتعامل به ناف مع عميل أو مورّد محلي يُعرض بـ Money من
 * naf-currency.
 *
 * القاعدة نفسها التي في naf-terms.md §٥ «المبالغ»: خانتان عشريتان دائماً،
 * والرمز بعد المبلغ. والمسافة بينهما غير قابلة للكسر حتى لا ينفصل الرمز
 * عن رقمه في آخر السطر. يُعزل في الواجهة كاملاً بـ<bdi> مع رمزه.
 */
export function formatUsd(value: number): string {
  return `${AMOUNT_FORMAT.format(value)}\u00A0$`
}

/**
 * مبلغ بالريال نصّاً: 12400 -> "12,400.00 ر.س".
 *
 * لكل سطحٍ لا يُحمَّل فيه خط الرمز U+20C1 ولا يُرسم فيه Money: المستند
 * المطبوع وPDF، ورسائل تليجرام وبيسكامب والبريد، ونصٌّ لا يقبل عنصراً
 * كـ<title> داخل SVG. في الواجهة يبقى Money وحده. والمسافة غير قابلة للكسر
 * حتى لا ينفصل «ر.س» عن رقمه في آخر السطر.
 */
export function formatSar(value: number): string {
  return `${AMOUNT_FORMAT.format(value)}\u00A0ر.س`
}

/**
 * مبلغ بعملةٍ أجنبية غير الدولار برمزها الدولي: (12.4, "eur") -> "12.40 EUR".
 *
 * الرمز الدولي (ISO 4217) لا رمز العملة: الرموز تلتبس — $ لأكثر من عملة —
 * وبعضها يحتاج خطاً. خانتان عشريتان والرمز بعد المبلغ كالريال والدولار.
 * الريال بـMoney أو formatSar، والدولار بـformatUsd؛ لا يمرّان من هنا.
 */
export function formatCurrency(value: number, code: string): string {
  return `${AMOUNT_FORMAT.format(value)}\u00A0${code.toUpperCase()}`
}

/** عدد صحيح بفاصل آلاف: 12400 -> "12,400" */
export function formatNumber(value: number): string {
  return NUMBER_FORMAT.format(value)
}

/**
 * عددٌ قد يكون كسرياً، بمنزلة عشرية واحدة في أقصى حدّ: 1.5 -> "1.5"، 2 -> "2".
 * لقيمةٍ كسرية تقف وحدها بعد نقطتين — «المدة الدنيا بالثواني: 1.5». لا تمرّ
 * بـformatCount لأن formatNumber يقرّب إلى عدد صحيح. naf-terms.md «العدد والمعدود».
 */
export function formatDecimal(value: number): string {
  return PERCENT_FORMAT.format(value)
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

/**
 * نسبة مئوية من قيمتها بالمئة لا كسراً: 20.4 -> "20.4%"، و20 -> "20%".
 * منزلةٌ عشرية واحدة في أقصى حدّ، والعلامة ملاصقة بعد الرقم — naf-terms.md
 * §٥ «النسب المئوية». تُعزل في الواجهة كاملةً بـ<bdi> مع علامتها.
 */
export function formatPercent(value: number): string {
  // ما يُقرَّب إلى الصفر يُكتب صفراً لا «-0»: -0.04 -> "0%".
  return `${PERCENT_FORMAT.format(value).replace(/^-(?=0$)/, "")}%`
}

/** ميلادي: "2026/07/26" */
export function formatDate(value: Date | string | number): string {
  const date = toDate(value)
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`
}

/** هجري أم القرى: "1448/02/11 هـ" */
export function formatHijriDate(value: Date | string | number): string {
  const parts = HIJRI_FORMAT.formatToParts(toDate(value))
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? ""
  return `${get("year")}/${get("month")}/${get("day")} هـ`
}

/** المزدوج: الميلادي أولاً ثم الهجري بين قوسين */
export function formatDualDate(value: Date | string | number): string {
  return `${formatDate(value)} (${formatHijriDate(value)})`
}

/**
 * الشهر والسنة لعناوين التقويم ومنتقي التاريخ: "2026/07".
 *
 * مشتقّة من الصيغة الميلادية المعتمدة بحذف اليوم — ليست صيغة جديدة.
 * أسماء الأشهر العربية ليست صيغة معتمدة لعرض قيمة تاريخ.
 */
export function formatMonth(value: Date | string | number): string {
  const date = toDate(value)
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}`
}

/** نظام ٢٤ ساعة: "14:30" */
export function formatTime(value: Date | string | number): string {
  const date = toDate(value)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}


/**
 * عنوان تجميع قائمة زمنية: "اليوم" · "أمس" · "2026/07/26"
 *
 * تسميةُ واجهةٍ لا قيمةُ تاريخ — المسجَّل في naf-terms.md §٥ «عناوين تجميع
 * القوائم الزمنية». والتاريخ داخل الصفّ يبقى على `formatDate` ولا يُستبدل
 * بهذا العنوان.
 *
 * واثنان لا ثالث لهما: «قبل يومين» وأخواتها تفرض على قارئها حساباً ليعرف
 * اليوم المقصود، وما بعد الأمس يُكتب تاريخاً صريحاً.
 *
 * والمقارنة بحدود اليوم المحلّي لا بفارق ٢٤ ساعة: رسالةٌ عند منتصف الليل
 * وأخرى بعده بدقيقة يومان مختلفان وإن لم يفصل بينهما إلا دقيقة.
 */
export function formatDayHeading(value: Date | string | number, now: Date = new Date()): string {
  const date = toDate(value)
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
  if (days === 0) return "اليوم"
  if (days === 1) return "أمس"
  return formatDate(date)
}

/** الجوال السعودي: "+966 5X XXX XXXX" */
export function formatPhone(value: string): string {
  const digits = value.replace(/\D/g, "").replace(/^00966|^966|^0/, "")
  if (digits.length !== 9) return value
  return `+966 ${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5)}`
}

/** الميلادي مع الوقت: "2026/07/26 14:30" */
export function formatDateTime(value: Date | string | number): string {
  return `${formatDate(value)} ${formatTime(value)}`
}
