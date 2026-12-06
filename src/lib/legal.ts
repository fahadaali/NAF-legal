// عقد استيراد المحتوى النظامي وطبقة استرجاعه.
//
// أربعة التزامات يقوم عليها هذا الملف:
//
// ١) **الاستيراد: سطر واحد = مقطع واحد.** ملف JSONL بترميز UTF-8 بلا BOM،
//    سطرٌ مستقل لكل مادة. والتقطيع التلقائي **معطَّل هنا**: لا `chunkText`
//    ولا ما يشبهه في هذا المسار. من أعدّ الملف عرف حدود المواد، وإعادة
//    تقطيعها تقصّ في منتصفها بلا وعي بها فيضيع ما بُني.
//
// ٢) **الفهرسة: حقلان بدورين.** `embed_text` وحده يُحوَّل إلى متجه،
//    و`text` وحده يُعرض ويُستشهد به. خلطهما يعني إمّا ضعف الاسترجاع (لو
//    حُوِّل `text` المجرّد) أو تلويث الاستشهاد بسياق زائد (لو عُرض
//    `embed_text`). ولذلك لا يظهر `embed_text` في `HIT_COLUMNS` أبداً.
//
// ٣) **البحث هجين مع تطبيع عربي.** دلاليّ على المتجهات + لفظيّ على النصّ،
//    ودمج النتيجتين. اللفظي ضروريّ لأن المستخدم يبحث برقم مادة أو مصطلح
//    حرفي، والدلالي وحده يخذل فيها.
//
// ٤) **التصفية على السريان في طبقة الاسترجاع لا في الواجهة.** الشرط مكتوب
//    في SQL هنا، فأيّ نداء — من محادثة أو تقرير أو أتمتة أو واجهة برمجية —
//    يمرّ به. ولو تُرك للواجهة لتجاوزه أوّل مسار آخر واستشهد بمادة منسوخة.
//
// وأضاف الإصدار الثاني من المواصفة ثلاثةً تجري في الطبقة نفسها للسبب نفسه:
//
// ٥) **الحجب المشروط.** مادةٌ موسومة `needs_review` لا تدخل الاسترجاع الآلي
//    حتى يعتمدها إنسان. تبقى في القاعدة وتُرى في شاشة المراجعة والتصفّح،
//    ولا تصل إلى إجابةٍ ولا تقرير. والتصنيف الآلي يقترح ولا يقرّر.
//
// ٦) **التنبيه الإلزامي.** مادةٌ `has_amendments` ونصُّها غير نافذ
//    (`amendment_applied = 0`) تُعرض ومعها أن المعروض هو النصّ الأصلي.
//    والتنبيه يرافق النتيجة من هنا — لا من الواجهة — فيبلغ سياقَ التوليد
//    كما يبلغ الشاشة.
//
// ٧) **أخوات الرقم الواحد.** استدعاء مادةٍ برقمها يردّ كل من يحمل رقمها
//    مرتّبةً بـ`duplicate_index`، لا الأولى وحدها: المرسوم المعدِّل يُدخل
//    مادةً جديدة برقم مادةٍ قائمة، وردُّ الأولى يُخفي الثانية بلا أثر.
import { canonicalKey, normalizeArabic, normalizeArticleNo, extractArticleNo, ftsMatchExpression, stemMatchExpression } from './arabic';
import { riyadhToday, riyadhHijriToday, sqlDay } from './today';
import { embed, embedBatch } from './embed';
import { uuid } from './crypto';
import { resolveOnImport, reopenForBatch } from './updateChecks';
import type { Env } from '../types';
import { formatNumber, isolate } from './count';

// ── ثوابت العقد ──

/** حالات السريان. `amended` نظامٌ عُدِّل وما زال سارياً، فيبقى قابلاً للاستشهاد. */
export const EFFECTIVE_STATUSES = ['active', 'amended'] as const;
const VALID_STATUSES = new Set(['active', 'amended', 'repealed']);

/**
 * ألفاظ الحالة العربية ومقابلها المسجَّل.
 *
 * الملفات المُعدَّة من المصادر الرسمية تكتب الحالة بالعربية، والمعاني هي
 * الثلاثة نفسها لا رابع لها — فهذه ترجمةٌ محصورة لا توسيعٌ للعقد: لا تُضيف
 * حالةً رابعة ولا تُغيّر ما تعنيه واحدةٌ من الثلاث.
 *
 * وتُطبَّع قبل المطابقة، فـ«سارٍ» و«سارية» و«ساري» شيء واحد.
 */
const STATUS_ALIASES = new Map<string, string>(
  (
    [
      ['ساري', 'active'],
      // الصيغة المنقوصة: «سارٍ» تُطبَّع إلى «سار» — تنوينُها يسقط مع التشكيل
      // وياؤها ساقطةٌ في الرسم أصلاً، فلا تلتقي بـ«ساري» ولو طُبّعت.
      ['سار', 'active'],
      ['سارية', 'active'],
      ['نافذ', 'active'],
      ['نافذة', 'active'],
      ['معمول به', 'active'],
      ['مُعدَّل', 'amended'],
      ['مُعدَّلة', 'amended'],
      ['ملغي', 'repealed'],
      ['ملغ', 'repealed'],
      ['ملغى', 'repealed'],
      ['ملغاة', 'repealed'],
      ['منسوخ', 'repealed'],
      ['منسوخة', 'repealed'],
    ] as [string, string][]
  ).map(([k, v]) => [normalizeArabic(k), v] as [string, string])
);

/**
 * حقول بطاقة النظام — §3-10 من وثيقة الاستيراد، منذ إصدارها الرابع.
 *
 * **و`status` صار له معنيان عبر الإصدارات.** كان حالَ المادة (سارية · معدَّلة ·
 * منسوخة)، وصار حالَ **النظام** من بطاقته في البوابة: ساري · ملغى · لم يبدأ
 * العمل به · جاري العمل على النظام. والفرق ليس لفظياً: «ملغى» في المعنى الأوّل
 * تُخرج المادة، وفي الثاني قد تكون المادة مستبقاةً نافذةً بعد إلغاء نظامها —
 * وقراءتُها بالمعنى الأوّل تحجبها وهي نافذة (§5-5). وقيمتان من الأربع لا
 * يعرفهما المعنى الأوّل أصلاً، فكان السطر يُرفض ومعه موادُّ النظام كلُّها.
 *
 * فالسطر يُقرأ بالمعنى الثاني متى حمل حقلاً من البطاقة، أو حمل قيمةً لا تكون
 * إلا حالَ نظام. وبغيرهما يبقى بمعناه القديم — ملفّاتٌ رُفعت قبل الإصدار
 * الرابع تُعاد كما كانت تُقرأ.
 */
const LAW_CARD_FIELDS = [
  'law_status_source', 'status_raw', 'law_repealed', 'law_pending', 'law_effective_from',
  'scheduled_repeal_from', 'kept_after_repeal', 'published_hijri', 'published_gregorian', 'instruments',
] as const;

/**
 * مصدرُ السجل — اللوائح من خارج البوابة (§3-13). غائبةٌ في سجلات البوابة،
 * و`ocr_confidence` منها للتدقيق وحده.
 */
const SOURCE_FIELDS = ['source_kind', 'source_pages', 'source_version', 'source_sha256', 'ocr_confidence'] as const;

/** حالاتٌ لا تكون إلا حالَ نظام — لا يعرفها المعنى القديم لـ`status`. */
const LAW_ONLY_STATUSES = new Set(['لم يبدأ العمل به', 'جاري العمل على النظام'].map((s) => normalizeArabic(s)));

/** لفظا إلغاء النظام: المعتمد في الملف، وما تكتبه البوابة. */
const LAW_REPEALED_WORDS = new Set(['ملغى', 'لاغي'].map((s) => normalizeArabic(s)));
const LAW_PENDING_WORD = normalizeArabic('لم يبدأ العمل به');

/**
 * أنواع الأدوات النظامية ومقابلها العربي.
 *
 * الملفات تكتب النوع عربياً، والمخزَّن إنجليزيٌّ واحد — كما تُخزَّن الحالة.
 * لغتان في حقلٍ واحد تعني قيمتين لمعنىً واحد في مرشّح النوع، وهو انحرافٌ لا
 * يظهر إلا بعد دفعتين.
 *
 * و«تنظيم» قيمةٌ رابعة مسجَّلة لا تُردّ إلى «لائحة»: التنظيم أداةٌ قائمة
 * بذاتها في الصياغة السعودية، وردُّه إليها يخلط أداتين.
 */
export const DOC_TYPES: Record<string, string> = {
  law: 'نظام',
  regulation: 'لائحة',
  arrangement: 'تنظيم',
  // الاتفاقيات الدولية والإقليمية بنصها في الجريدة الرسمية — naf-terms §٣، 22 نوفمبر 2026.
  agreement: 'اتفاقية',
  decision: 'قرار',
  circular: 'تعميم',
  // القرار الوزاري والتعميم الوزاري نوعٌ واحد — قرار صاحب المشروع، 24 نوفمبر 2026.
  // والفرق بينهما في الأداة (`instrument`: «قرار وزاري» أو «تعميم») لا في النوع.
  // يتبع نظامه بـ`parent_law_id` ولا يصير لائحته، ومنه ما لا نظام أصل له.
  ministerial_decision: 'قرار وزاري',
};

/**
 * القرارات والتعاميم — تتبع نظامها ولا تكون لائحته.
 *
 * `parent_law_id` يقول «يتبع»، ولا يقول «لائحةٌ لـ»: القرار الوزاري الصادر تنفيذاً
 * لنظام العمل ليس لائحته التنفيذية، ونسبتُه إليها تجعل «اللائحة» في نصٍّ يُحال
 * إلى قرارٍ لا إليها.
 */
const DECISION_TYPES = new Set(['decision', 'circular', 'ministerial_decision']);

export function isDecisionType(docType: string | null | undefined): boolean {
  return !!docType && DECISION_TYPES.has(docType);
}

const DOC_TYPE_ALIASES = new Map<string, string>(
  (
    [
      ['نظام', 'law'],
      ['أنظمة', 'law'],
      ['لائحة', 'regulation'],
      ['اللائحة التنفيذية', 'regulation'],
      ['لوائح', 'regulation'],
      ['تنظيم', 'arrangement'],
      ['ترتيب', 'arrangement'],
      ['اتفاقية', 'agreement'],
      ['اتفاقيات', 'agreement'],
      ['قرار', 'decision'],
      ['تعميم', 'circular'],
      ['قرار وزاري', 'ministerial_decision'],
      ['قرارات وزارية', 'ministerial_decision'],
    ] as [string, string][]
  ).map(([k, v]) => [normalizeArabic(k), v] as [string, string])
);

/**
 * حالُ الاسترجاع — الحقل الذي يُبنى عليه القرار وحده.
 *
 * ثلاثٌ لا رابع لها: `effective` نافذ · `effective_warning` نافذ بتحذير
 * (نصُّه أصليٌّ وعليه تعديل تعذّر دمجه) · `repealed` ملغى.
 */
export const RETRIEVAL_EFFECTIVE = 'effective';
export const RETRIEVAL_WARNING = 'effective_warning';
export const RETRIEVAL_REPEALED = 'repealed';
const VALID_RETRIEVAL = new Set([RETRIEVAL_EFFECTIVE, RETRIEVAL_WARNING, RETRIEVAL_REPEALED]);

/* وأُسقطت هنا `RETRIEVAL_LABELS`: ألفاظُ حالات الاسترجاع الثلاث، ولا
   يقرؤها أحد — الواجهة تحمل ألفاظها في `web/src/lib/labels.ts`. وخريطةُ
   ألفاظٍ ثانية في الخادم لا تُعرض في شاشة هي مصدرُ حقيقةٍ موازٍ ينحرف عن
   الأوّل أوّلَ تعديل. */

const RETRIEVAL_ALIASES = new Map<string, string>(
  (
    [
      ['نافذ', RETRIEVAL_EFFECTIVE],
      ['نافذة', RETRIEVAL_EFFECTIVE],
      ['ساري', RETRIEVAL_EFFECTIVE],
      ['نافذ_بتحذير', RETRIEVAL_WARNING],
      ['نافذ بتحذير', RETRIEVAL_WARNING],
      ['نافذ-بتحذير', RETRIEVAL_WARNING],
      ['ملغى', RETRIEVAL_REPEALED],
      ['ملغاة', RETRIEVAL_REPEALED],
      ['ملغي', RETRIEVAL_REPEALED],
      ['منسوخ', RETRIEVAL_REPEALED],
    ] as [string, string][]
  ).map(([k, v]) => [normalizeArabic(k), v] as [string, string])
);

/**
 * إلغاءٌ مجدول حلّ تاريخه — يُقيَّم وقت الاستعلام لا وقت الرفع (§6-8).
 *
 * حالُ المادة المجدول إلغاؤها يتبدّل حين تُرفع دفعةٌ بعد التاريخ، فإن تأخّر
 * الرفع بقيت «نافذة» وقد أُلغيت قانوناً. والتاريخ ميلاديّ `YYYY-MM-DD` يُقارَن
 * بتاريخ الخادم مباشرةً — والاستيراد يرفض غير هذه الصيغة، فلا يُقارَن هنا
 * هجريٌّ بميلاديّ.
 */
const repealDueSql = (today: string) =>
  `(c.scheduled_repeal_from IS NOT NULL AND c.scheduled_repeal_from <= ${sqlDay(today)})`;

/**
 * التصفية الافتراضية الإلزامية.
 *
 * ثلاثة شروطٍ لا شرط: `retrieval_status` هو حقل المواصفة، ويرافقه الحقلان
 * القديمان لأن دفعةً لم تحمله بعدُ قد تكون في القاعدة — وأيُّها قال «منسوخ»
 * كفى لإخراج المادة. الاتجاه الآمن: مادةٌ غائبة أهون من مادة منسوخة
 * يُستشهد بها. ورابعُها الإلغاء المجدول الذي حلّ يومه.
 *
 * **ولا شرطَ على إلغاء النظام هنا.** مادةٌ من نظامٍ لاغٍ تصل حالُها «ملغى»
 * مطويّةً في `retrieval_status`، والمستبقاةُ منها تصل «نافذ» — وشرطٌ على
 * `law_repealed` يُخرج المستبقاة وهي نافذة (§5-5).
 */
const effectiveSql = (today: string) => `c.retrieval_status <> '${RETRIEVAL_REPEALED}'
                       AND c.is_repealed = 0 AND c.status IN ('active','amended')
                       AND NOT ${repealDueSql(today)}`;

/**
 * الحالات التي تُدخل المادة الاسترجاع.
 *
 * اثنتان لا خمس: المعتمدة والمحرَّرة. والمستبعدة والمؤجَّلة تخرجان من الطابور
 * ولا تدخلان الاسترجاع — الأولى بقرارٍ نهائي والثانية بأجلٍ لم يُضرَب له موعد.
 */
export const REVIEW_CLEARED = ['approved', 'edited'] as const;

/** الحالة التي تُبقي المادة في الطابور. */
const REVIEW_PENDING = 'pending';

/**
 * الحجب المشروط — على العطب وحده لا على وسم المراجعة كلِّه.
 *
 * **وهذا تغيّرٌ عن سابقه، وله سبب.** كان كلُّ ما وُسِم `needs_review` محجوباً
 * حتى يعتمده إنسان، فكانت مادةٌ عليها تعديلٌ تعذّر دمجه تغيب عن البحث. ووثيقة
 * الاستيراد تردّ ذلك: حجبُها يجعل المستخدم يظنّ أن لا نصّ في الموضوع أصلاً،
 * وهو أسوأ من نصٍّ مصحوب بتحذير — والصمت في المنتج القانوني ليس حياداً.
 *
 * والحجّة تصدق على التحذير ولا تصدق على العطب: مادةٌ تسرّبت إلى متنها واجهةُ
 * البوابة، أو رقمٌ مكرّر لم يُبتّ فيه، أو نصٌّ مشبوه الاقتطاع — عرضُها ليس
 * كسراً للصمت، بل عرضُ ما لا يُقرأ. فتبقى محجوبةً حتى يبتّ فيها إنسان.
 *
 * والاستبعاد التام أعلاه شيءٌ آخر: المنسوخة خرجت من النظام فلا تُستشهد أبداً،
 * وهذه نصٌّ لم يُتحقَّق منه بعد. والشرطان مستقلّان: تجاوزُ أحدهما لا يفتح الآخر.
 */
const SOUND_SQL = `(c.has_defect = 0 OR c.review_status IN (${REVIEW_CLEARED.map((s) => `'${s}'`).join(',')}))`;

/**
 * أعمدة النتيجة.
 *
 * **لا `embed_text` هنا ولا في أي مسار عرض.** هو مدخل المتجه وحده، ولا
 * يقرؤه إلا `embedPending` أدناه. ومثله `amendments_raw` و`text_superseded`:
 * الأول نافذةُ تعديلٍ خام قد تبلغ آلاف الأحرف، والثاني نصٌّ نُسخ — وحملُهما
 * في كل نتيجة بحثٍ ثمنٌ بلا مقابل، وعرضُهما مكان النصّ النافذ خطأ. يُقرآن
 * بطلبٍ صريح في `getChunkAmendment`.
 */
const HIT_COLUMNS = `c.seq, c.id, c.law_id, c.parent_law_id, c.doc_type, c.article_no,
    c.article_no_norm, c.article_label, c.article_title, c.book, c.chapter, c.section,
    c.instrument, c.instrument_no, c.authority, c.status, c.is_repealed, c.law_title,
    c.issue_date, c.issue_date_hijri, c.effective_from, c.effective_from_hijri, c.effective_to,
    c.source_url, c.text, c.part, c.parts_total,
    c.is_duplicate, c.duplicate_of, c.duplicate_index,
    c.has_amendments, c.amendment_kind, c.amendment_applied, c.needs_review, c.reviewed_at,
    c.retrieval_status, c.retrieval_warning, c.has_defect, c.defect_kind,
    c.review_status, c.review_note, c.text_original_import IS NOT NULL AS was_edited,
    c.amendment_instrument, c.amended_on, c.amendments_count, c.amend_note,
    c.law_status, c.law_status_source, c.law_repealed, c.law_pending, c.law_effective_from,
    c.scheduled_repeal_from, c.kept_after_repeal,
    c.is_attachment, c.attachment_of, c.has_attachment, c.text_from_attachment,
    c.former_article_no, c.former_article_no_norm, c.is_annex, c.is_mukarrar,
    c.source_kind, c.source_pages, c.source_version,
    c.meta_json,
    (SELECT p.notice FROM legal_pending_updates p
      WHERE p.law_id = c.law_id AND (p.article_no_norm = '' OR p.article_no_norm = c.article_no_norm)
      ORDER BY p.article_no_norm = '', p.detected_run DESC LIMIT 1) AS pending_update`;

/** سقف طول مدخل التضمين. تجاوزُه يقصّ **مدخل المتجه وحده** ولا يقسم المقطع. */
const EMBED_MAX_CHARS = 8000;

/**
 * نصوصُ نداء التضمين الواحد.
 *
 * عشرةٌ لا عشرون: النداء يحمل حتى `AI_BATCH × EMBED_MAX_CHARS` حرفاً —
 * بثمانين ألفاً عند عشرة ومئةٍ وستين ألفاً عند عشرين — وكِبَرُ الحمولة هو ما
 * يستدعي المهلة وحدَّ المعدّل من Workers AI. والدفعة الصغيرة تخسر أقلّ حين
 * تتعثّر: عشرةُ مقاطع تُعاد لا عشرون.
 */
const AI_BATCH = 10;

/**
 * تنبيه المادة المعدَّلة التي لم يُطبَّق تعديلها.
 *
 * نصُّه مسجَّل في `naf-terms.md` تحت «تنبيهات المادة»، ويرافق النتيجة من طبقة
 * الاسترجاع لا من الواجهة: مسارُ التوليد لا يمرّ بشاشة، ونصٌّ أصليّ يصل
 * البرومبت بلا تنبيهه يُستشهد به على أنه الجاري.
 */
export const AMENDMENT_NOTICE = 'هذه المادة عُدّلت، والنص المعروض هو الأصلي — راجع نص التعديل';

/**
 * تنبيه النفاذ المؤجَّل.
 *
 * نصُّه مسجَّل في `naf-terms.md` كسابقه. ومادةٌ تاريخُ نفاذها لم يحلّ نصُّها
 * سابقٌ لأوانه: الاستشهاد به اليوم استشهادٌ بما ليس معمولاً به بعد — وهو من
 * جنس الخطأ الأول، فيرافق النتيجةَ حيث رافقه.
 */
export const DEFERRED_NOTICE = 'هذه المادة نافذة من تاريخٍ لم يحل بعد — راجع تاريخ النفاذ قبل الاستشهاد';

/** ثابت دمج الرتب (RRF). القيمة المعتادة، تُهدّئ أثر الرتب الأولى. */
const RRF_K = 60;

/** إسهام مطابقة رقم المادة — بقدر إسهام الرتبة الأولى في قائمةٍ واحدة. */
const ARTICLE_BOOST = 1 / RRF_K;

// ── الأنواع ──

export interface LegalHit {
  seq: number;
  id: string;
  lawId: string | null;
  parentLawId: string | null;
  docType: string | null;
  articleNo: string | null;
  /** «المادة الخامسة والأربعون» — كما تُكتب في النظام. */
  articleLabel: string | null;
  /** عنوان المادة إن وُجد: «التعريفات». */
  articleTitle: string | null;
  book: string | null;
  chapter: string | null;
  section: string | null;
  /** نوع أداة الإصدار: مرسوم ملكي، قرار مجلس الوزراء… */
  instrument: string | null;
  instrumentNo: string | null;
  authority: string | null;
  lawTitle: string | null;
  status: string;
  isRepealed: boolean;
  issueDate: string | null;
  issueDateHijri: string | null;
  effectiveFrom: string | null;
  effectiveFromHijri: string | null;
  /** نفاذٌ مؤجَّل: تاريخ النفاذ لم يحلّ بعد، فالنصّ سابقٌ لأوانه. */
  effectivePending: boolean;
  effectiveTo: string | null;
  sourceUrl: string | null;
  /** النصّ كما ورد — هو ما يُعرض ويُستشهد به. */
  text: string;
  /** جزء المادة المقسّمة: `a` · `b`. أجزاءُ مادةٍ واحدة لا موادّ. */
  part: string | null;
  partsTotal: number | null;
  /** مادةٌ أخرى تحمل رقم مادةٍ قائمة — مستقلّة لا نسخة. */
  isDuplicate: boolean;
  /** المعرّف المشترك بين المواد التي تحمل الرقم نفسه. */
  duplicateOf: string | null;
  duplicateIndex: number | null;
  hasAmendments: boolean;
  amendmentKind: string | null;
  /** هل `text` نافذ؟ إن كان `false` فالنصّ أصليّ رغم وجود تعديل. */
  amendmentApplied: boolean;
  needsReview: boolean;
  /** حالُ الاسترجاع كما يقرؤه القارئ: نافذ · نافذ بتحذير · ملغى. */
  retrievalStatus: string;
  /** نصّ التحذير جاهزاً للعرض — يرافق النتيجة من طبقة الاسترجاع لا من الشاشة. */
  retrievalWarning: string | null;
  /** عطبٌ يمنع القراءة — يحجب حتى يبتّ فيه إنسان. */
  hasDefect: boolean;
  defectKind: string | null;
  /** وقت قرار المراجع البشري. */
  reviewedAt: number | null;
  /** `pending` · `approved` · `edited` · `rejected` · `deferred`. */
  reviewStatus: string;
  reviewNote: string | null;
  /** حُرِّر نصُّها، فأصلُ الاستيراد محفوظ ويمكن الرجوع إليه. */
  wasEdited: boolean;
  amendmentInstrument: string | null;
  amendedOn: string | null;
  amendmentsCount: number | null;
  amendNote: string | null;
  // ── بطاقة النظام — §3-10 ──
  /** حالُ النظام كما وردت: ساري · ملغى · لم يبدأ العمل به · جاري العمل على النظام. */
  lawStatus: string | null;
  /** البوابة · قرار · افتراضي. */
  lawStatusSource: string | null;
  /** النظام كلُّه لاغٍ. */
  lawRepealed: boolean;
  /** نظامٌ صادر لم يبدأ العمل به — مُقيَّماً بتاريخ اليوم لا بتاريخ الرفع (§6-8). */
  lawPending: boolean;
  lawEffectiveFrom: string | null;
  /** تاريخ إلغاءٍ مجدول لهذه المادة — وبعده تصير حالُها «ملغى». */
  scheduledRepealFrom: string | null;
  /** مادةٌ تبقى نافذة بعد إلغاء نظامها. */
  keptAfterRepeal: boolean;
  // ── المرفقات والرقم السابق — §3-11 ──
  isAttachment: boolean;
  /** المادة الأم للمرفق — يُعرض تحتها. */
  attachmentOf: string | null;
  hasAttachment: boolean;
  textFromAttachment: boolean;
  /** رقم المادة قبل نقلها — تُستدعى به كما تُستدعى بالحالي. */
  formerArticleNo: string | null;
  // ── الملاحق ومواد «مكرر» ──
  /** ملحقٌ لا مادة: رقمُه اصطلاحيّ لا يُعرض ولا يُستشهد به. */
  isAnnex: boolean;
  /** مادة «مكرر» — مستقلّة برقم المادة الأصل. */
  isMukarrar: boolean;
  // ── مصدرُ السجل — §3-13 ──
  /** صفحة · ملف-نصي · مسح-ضوئي — وفارغٌ في سجلات البوابة. */
  sourceKind: string | null;
  /** صفحاتُ السجل في ملف الجهة `[من, إلى]` — يُستشهد بها. */
  sourcePages: [number, number] | null;
  /** نسخةُ الجهة كما في ملفها — تُعرض بجوار النص. */
  sourceVersion: string | null;
  /**
   * ما رصده الفحص الشهري ولم يُستورد بعد — تعديلٌ صدر لهذه المادة، أو صار
   * نظامُها لاغياً في مصدره (`lib/updateChecks.ts`). نصُّه جاهزٌ للعرض بعد
   * «تنبيه:»، ويسقط وحده حين يُستورد ما رُصد أو يستبعده المسؤول.
   */
  pendingUpdate: string | null;
  meta: Record<string, unknown> | null;
  score: number;
  /** الإشارات التي رشّحت هذه النتيجة: دلالي، لفظي، مطابقة رقم مادة. */
  signals: string[];
}

export interface PreparedChunk {
  id: string;
  law_id: string | null;
  parent_law_id: string | null;
  doc_type: string | null;
  article_no: string | null;
  article_no_norm: string | null;
  article_label: string | null;
  article_title: string | null;
  book: string | null;
  chapter: string | null;
  section: string | null;
  status: string;
  is_repealed: number;
  law_title: string | null;
  instrument: string | null;
  instrument_no: string | null;
  authority: string | null;
  captured_at: string | null;
  issue_date: string | null;
  issue_date_hijri: string | null;
  effective_from: string | null;
  effective_from_hijri: string | null;
  effective_to: string | null;
  source_url: string | null;
  text: string;
  /** النصّ السابق قبل التعديل — للأرشيف لا للعرض. */
  text_superseded: string | null;
  part: string | null;
  parts_total: number | null;
  is_duplicate: number;
  duplicate_of: string | null;
  duplicate_index: number | null;
  has_amendments: number;
  amendment_kind: string | null;
  /** نوع التعديل مطبَّعاً — عليه تقوم طوابير التصنيف. */
  amendment_kind_norm: string | null;
  amendment_applied: number;
  needs_review: number;
  amendment_instrument: string | null;
  amended_on: string | null;
  amendments_count: number | null;
  amendments_raw: string | null;
  amend_note: string | null;
  /** حالُ الاسترجاع — الحقل الذي يُبنى عليه قرار الحجب وحده. */
  retrieval_status: string;
  retrieval_warning: string | null;
  /** الخطّ الزمني نصّاً — نسخٌ تاريخية لا تُفهرَس ولا تُصفّى. */
  text_versions: string;
  /** سجلّ التعديلات مفكَّكاً، نصّاً. `null` إن لم يرد. */
  amendment_events: string | null;
  /** عطبٌ يمنع القراءة — يحجب حتى يبتّ فيه إنسان. */
  has_defect: number;
  defect_kind: string | null;
  // ── بطاقة النظام — §3-10 ──
  /** حالُ النظام كما وردت: ساري · ملغى · لم يبدأ العمل به · جاري العمل على النظام. */
  law_status: string | null;
  /** القيمة كما في البطاقة — البوابة تكتب الإلغاء «لاغي». */
  law_status_raw: string | null;
  /** البوابة · قرار · افتراضي — وحضورُه علامةُ الختم. */
  law_status_source: string | null;
  law_repealed: number;
  law_pending: number;
  /** ميلاديّ `YYYY-MM-DD`. */
  law_effective_from: string | null;
  /** ميلاديّ `YYYY-MM-DD` — يُقيَّم وقت الاستعلام. */
  scheduled_repeal_from: string | null;
  kept_after_repeal: number;
  published_hijri: string | null;
  published_gregorian: string | null;
  /** أدوات الإصدار كلُّها نصّاً — للعرض وحده. */
  instruments: string | null;
  // ── المرفقات والرقم السابق — §3-11 ──
  is_attachment: number;
  attachment_of: string | null;
  has_attachment: number;
  text_from_attachment: number;
  amend_link: string | null;
  former_article_no: string | null;
  former_article_no_norm: string | null;
  // ── الملاحق ومواد «مكرر» — §3-12 و§3-11 ──
  is_annex: number;
  is_mukarrar: number;
  // ── مصدرُ السجل — §3-13 ──
  /** صفحة · ملف-نصي · مسح-ضوئي — وغائبٌ في سجلات البوابة. */
  source_kind: string | null;
  /** `[من, إلى]` نصّاً — صفحاتُ السجل في ملف الجهة، يُستشهد بها. */
  source_pages: string | null;
  /** نسخةُ الجهة كما في ملفها — تُعرض بجوار النص. */
  source_version: string | null;
  /** بصمةُ ملف الجهة — للتدقيق. */
  source_sha256: string | null;
  /** للتدقيق وحده: لا يُبنى عليه عرضٌ ولا حجبٌ ولا تحذير. */
  ocr_confidence: number | null;
  embed_text: string;
  text_norm: string;
  /** الباب مطبَّعاً — للترشيح به. */
  book_norm: string | null;
  handle_norm: string;
  meta_json: string | null;
  embed_hash: string;
  /** بُني `embed_text` هنا لأنه غاب عن السطر وطُلب بناؤه صراحةً. */
  built_embed_text: boolean;
}

/** خيارات الاستيراد — كلُّها معطَّلة افتراضياً، ولا يُفعِّلها إلا طلبٌ صريح. */
export interface ImportOptions {
  /**
   * يبني `embed_text` من اسم النظام ورقم المادة ونصّها حين يغيب عن السطر.
   *
   * لملفٍّ أُعِدّ للعرض لا للاسترجاع: فيه النصّ ولا نصَّ تضمينٍ فيه. والبناء
   * يركّب ما يطلبه العقد ولا يُحوّل `text` مجرَّداً، ويُعَدّ ويُقال في التقرير
   * فلا يقع شيء صامتاً.
   */
  buildEmbedText?: boolean;
}

export interface LineError {
  line: number;
  /** رمزٌ ثابت للسبب — عليه يقوم التجميع، لا على نصّ الرسالة. */
  code: string;
  error: string;
  id?: string;
  /** الحقول التي حملها السطر فعلاً — بها يُعرَف الناقص بلا تخمين. */
  keys?: string[];
}

/**
 * سببٌ واحد مجموعاً عبر الملف كلّه.
 *
 * ملفٌّ مولَّد بقالبٍ واحد تفشل أسطرُه بالسبب نفسه: مئةُ رسالة متطابقة لا
 * تقول أكثر مما تقوله واحدة، والعدد المخفيّ بعد سقف العرض يُخفي الحقيقة
 * كلَّها. فيُجمع السبب مرّة، ويُعدّ، وتُذكر أمثلةٌ من أسطره.
 */
export interface ErrorGroup {
  code: string;
  error: string;
  count: number;
  /** أمثلة من أرقام الأسطر — لا كلّها. */
  lines: number[];
  /** الحقول التي وردت في هذه الأسطر — لتظهر أيّها ناقص. */
  keys?: string[];
}

export interface ParsedJsonl {
  /** عدد الأسطر غير الفارغة التي وصلت. */
  total: number;
  rows: PreparedChunk[];
  errors: LineError[];
  warnings: string[];
  /** أسطر تجاوز `embed_text` فيها سقف المتجه فقُصَّ مدخله (ولم يُقسَّم المقطع). */
  longEmbedText: number;
  /** أسطر بُني `embed_text` لها لغيابه — بطلبٍ صريح، وتُعَدّ لتُقال. */
  builtEmbedText: number;
  /** موادّ ستُحجب عن الاسترجاع حتى تُراجَع بشرياً. */
  needsReview: number;
  /** موادّ عُدِّلت ونصُّها المعروض أصليّ — تُعرض مع تنبيهها. */
  amendmentPending: number;
  /** موادّ حملت نصّاً سابقاً يدخل سجلّ التحديث بتاريخ تعديله. */
  superseded: number;
  /**
   * سجلاتٌ بلا ختم الحالة — لا تحمل `law_status_source`.
   *
   * الختم آخرُ خطوةٍ في سلسلة المُرسِل، وفيه تُطوى حالُ النظام في
   * `retrieval_status`. وملفٌّ فاته يجتاز فحص البنية ولا يجتاز صحّة الحالات:
   * مادةٌ من نظامٍ لاغٍ قد تصل «نافذ». فيُعدّ ويُقال — ولا يُرفض، لأن ملفّات ما
   * قبل الإصدار الرابع لا ختم فيها أصلاً.
   */
  unstamped: number;
}

/** خطأ تحقّقٍ برمزه. الرمز ثابت والرسالة قد تُصاغ من جديد. */
class ChunkError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

const SAMPLE_LINES = 5;
/**
 * سقف الحقول المذكورة في التشخيص.
 *
 * كان أربعة عشر فقطع قائمةَ حقولٍ عدّتها أربعة عشر تماماً، فخفي ما بعدها —
 * وهو بالضبط ما يبحث عنه القارئ: أفيه `text` و`embed_text` أم لا. والسقف
 * على عددٍ لا يبلغه سطرٌ حقيقي أنفعُ من سقفٍ يقصّ أوّل ملفٍ يُجرَّب.
 */
const SAMPLE_KEYS = 40;

/** يجمع أخطاء الأسطر بأسبابها. لا سقف على العدّ — السقف على العرض وحده. */
export function summarizeErrors(errors: LineError[]): ErrorGroup[] {
  const groups = new Map<string, ErrorGroup>();
  for (const e of errors) {
    const existing = groups.get(e.code);
    if (existing) {
      existing.count++;
      if (existing.lines.length < SAMPLE_LINES) existing.lines.push(e.line);
      if (e.keys?.length) {
        const merged = new Set([...(existing.keys ?? []), ...e.keys]);
        existing.keys = Array.from(merged).slice(0, SAMPLE_KEYS);
      }
    } else {
      groups.set(e.code, {
        code: e.code,
        error: e.error,
        count: 1,
        lines: [e.line],
        keys: e.keys?.length ? e.keys.slice(0, SAMPLE_KEYS) : undefined,
      });
    }
  }
  return Array.from(groups.values()).sort((a, b) => b.count - a.count);
}

// ── ١) الاستيراد ──

/**
 * يقرأ ملف JSONL ويحوّله إلى صفوف جاهزة للكتابة.
 *
 * سطرٌ = مقطع. لا يُقسَّم سطر ولا يُدمج سطران مهما طالا أو قصرا.
 */
export function parseJsonl(input: ArrayBuffer | Uint8Array | string, opts: ImportOptions = {}): ParsedJsonl {
  const warnings: string[] = [];
  let content: string;

  if (typeof input === 'string') {
    content = input;
  } else {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    // BOM: العقد يشترط UTF-8 بلا BOM. نُسقطه ونقولها في التقرير بدل أن
    // نفشل الملف كلّه — وبدل أن نسكت فيصير أوّل `id` مسبوقاً بحرف خفيّ
    // لا يُرى، فيُنشئ نسخة ثانية من المادة عند كل استيراد.
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      warnings.push('الملف يبدأ بعلامة BOM — أُسقطت. العقد يشترط UTF-8 بلا BOM.');
    }
    content = new TextDecoder('utf-8').decode(bytes);
  }
  if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);

  const rows: PreparedChunk[] = [];
  const errors: LineError[] = [];
  const seen = new Map<string, number>();
  let total = 0;
  let longEmbedText = 0;
  let builtEmbedText = 0;
  let needsReview = 0;
  let amendmentPending = 0;
  let superseded = 0;
  let unstamped = 0;

  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].replace(/\r$/, '').trim();
    if (!raw) continue;
    total++;
    const lineNo = i + 1;

    if (total === 1 && raw.startsWith('[')) {
      errors.push({
        line: lineNo,
        code: 'json_array',
        error: 'الملف مصفوفة JSON لا JSONL — المطلوب سطر مستقل لكل مادة',
      });
      break;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (e: any) {
      errors.push({ line: lineNo, code: 'bad_json', error: `سطر غير صالح كـJSON: ${String(e?.message ?? e)}` });
      continue;
    }

    try {
      const row = prepareChunk(parsed, opts);
      const previous = seen.get(row.id);
      if (previous) {
        // مكرّر داخل الملف نفسه: الـ upsert سيُبقي الأخير ويُسقط الأول بصمت،
        // وهو غالباً خطأ في التوليد لا قصداً — فيُقال.
        errors.push({
          line: lineNo,
          code: 'duplicate_id',
          error: `المعرّف مكرّر في الملف نفسه (وردَ في السطر ${previous})`,
          id: row.id,
        });
        continue;
      }
      seen.set(row.id, lineNo);
      if (row.embed_text.length > EMBED_MAX_CHARS) longEmbedText++;
      if (row.built_embed_text) builtEmbedText++;
      // يُعَدّ ما سيُحجب وما سيُعرض بتنبيه: ملفٌّ نصفُ مواده محجوب يبدو
      // مستورَداً تامّاً في العمود، ثم لا يجد المحامي أثرَه في البحث.
      if (row.needs_review) needsReview++;
      if (row.has_amendments && !row.amendment_applied) amendmentPending++;
      if (row.text_superseded) superseded++;
      if (!row.law_status_source) unstamped++;
      rows.push(row);
    } catch (e: any) {
      // حقول السطر تُرافق الخطأ: ملفٌّ مولَّد بقالب واحد تفشل أسطره كلّها
      // بالسبب نفسه، ورؤية ما حمله السطر فعلاً تُري الناقصَ بلا تخمين.
      errors.push({
        line: lineNo,
        code: e instanceof ChunkError ? e.code : 'invalid_line',
        error: String(e?.message ?? e),
        keys: topLevelKeys(parsed),
      });
    }
  }

  return {
    total, rows, errors, warnings, longEmbedText, builtEmbedText, needsReview, amendmentPending, superseded, unstamped,
  };
}

const MAX_ID_LEN = 200;
const MAX_TEXT_LEN = 200_000;

/**
 * معرّفُ المادة بلا لاحقة جزئها: `…/art-001#a` ← `…/art-001` (§3-2).
 *
 * المادة الطويلة تُقسَّم سجلاتٍ بلاحقة `#a` ثم `#b`، والأجزاء مادةٌ واحدة لا
 * موادّ. فكلُّ ما يُقرأ من لاحقة المعرّف — «مكرر» والمرفق والملحق — يُقرأ من
 * المعرّف قبل `#`، وإلا صار الجزء الأول من مادة «مكرر» مادةً أصلاً تُستدعى برقم
 * غيرها.
 */
export function articleBaseId(id: string): string {
  const i = id.indexOf('#');
  return i < 0 ? id : id.slice(0, i);
}

/** يتحقّق من سطر واحد ويحسب حقوله المشتقّة. يرمي رسالةً عربية عند الخطأ. */
export function prepareChunk(raw: unknown, opts: ImportOptions = {}): PreparedChunk {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ChunkError('not_object', 'السطر ليس كائن JSON');
  }
  const o = raw as Record<string, unknown>;

  // المعرّف بصورته المركّبة (`canonicalKey`): همزةٌ مفكوكة في المصدر لا تصنع معرّفاً لا يُستدعى.
  const id = canonicalKey(str(o.id));
  if (!id) throw new ChunkError('missing_id', '`id` مطلوب — وهو المفتاح الأساسي الذي يقوم عليه الاستبدال');
  if (id.length > MAX_ID_LEN) throw new ChunkError('long_id', `\`id\` أطول من ${MAX_ID_LEN} حرفاً`);

  const text = str(o.text);
  if (!text) throw new ChunkError('missing_text', '`text` مطلوب — وهو ما يُعرض ويُستشهد به');
  if (text.length > MAX_TEXT_LEN) throw new ChunkError('long_text', '`text` أطول من الحدّ المسموح');

  const articleNo = str(o.article_no) || null;
  const lawTitle = canonicalKey(str(o.law_title) || str(o.law_name) || str(o.title)) || null;

  let embedText = str(o.embed_text);
  let builtEmbedText = false;
  if (!embedText) {
    // لا رجوع صامتاً إلى `text`: ذاك هو الخلط الذي يمنعه العقد، ونتيجته
    // استرجاعٌ ضعيف لا يظهر أثره إلا في جودة الإجابات.
    //
    // والبناء الصريح شيء آخر: يركّب نصَّ التضمين الذي يطلبه العقد — اسم
    // النظام ورقم المادة ثم النصّ — ولا يُحوّل `text` مجرَّداً. ولا يقع إلا
    // بطلبٍ صريح، ويُعَدّ ويُقال في التقرير.
    if (!opts.buildEmbedText) {
      throw new ChunkError('missing_embed_text', '`embed_text` مطلوب — وهو وحده ما يُحوَّل إلى متجه');
    }
    const head = [lawTitle, articleNo ? `المادة ${articleNo}` : ''].filter(Boolean).join(' — ');
    embedText = head ? `${head}\n${text}` : text;
    builtEmbedText = true;
  }
  if (embedText.length > MAX_TEXT_LEN) throw new ChunkError('long_embed_text', '`embed_text` أطول من الحدّ المسموح');

  const rawStatus = str(o.status);
  // `status` بمعنيين عبر الإصدارات — التفصيل عند `LAW_CARD_FIELDS`.
  const lawCard = LAW_CARD_FIELDS.some((k) => present(o[k])) || LAW_ONLY_STATUSES.has(normalizeArabic(rawStatus));
  let status: string;
  if (lawCard) {
    // حالُ النظام لا حالُ المادة: تُحفظ في `law_status`، وعمودُ المادة يُكتب
    // أدناه من حال الاسترجاع بعد حسابها — فلا يقول عمودان قولين.
    status = 'active';
  } else {
    status = !rawStatus
      ? 'active'
      : VALID_STATUSES.has(rawStatus)
        ? rawStatus
        : (STATUS_ALIASES.get(normalizeArabic(rawStatus)) ?? '');
    if (!status) {
      throw new ChunkError('bad_status', `\`status\` غير معروف: ${rawStatus} — المسموح: active | amended | repealed`);
    }
  }

  // منسوخٌ إن قال أيُّهما ذلك. لا يُصحَّح أحدهما بالآخر: التصفية تأخذ
  // بالاثنين، وتغيير قيمة وردت في الملف اختلاقٌ لبيانات لم تُرسَل.
  //
  // و`is_repealed` في ملفّات البطاقة للمادة أو بابها وحدهما (§3-5)، وإلغاءُ
  // النظام في `law_repealed` — فلا يُقرأ «ملغى» في `status` إلغاءً للمادة.
  const isRepealed = (!lawCard && status === 'repealed') || truthy(o.is_repealed) ? 1 : 0;

  const lawId = canonicalKey(str(o.law_id)) || null;
  const rawDocType = str(o.doc_type);
  // النوع يُقابَل كما تُقابَل الحالة: «نظام» و`law` معنىً واحد، وتركُهما
  // لغتين في عمودٍ واحد يجعل مرشّح النوع يعرض قيمتين له.
  const docType = rawDocType ? (canonicalDocType(rawDocType) ?? rawDocType) : null;
  const instrumentNo = str(o.instrument_no) || null;

  const issue = parseDate(o.issue_date ?? o.issue_date_g ?? o.date_gregorian, 'issue_date');
  // النفاذ المؤجَّل يأتي هجرياً كما يأتي تاريخ التعديل، فيُحفظ هجرياً ولا
  // يُرمى: حقلٌ يُقرأ عند العرض ليُعلم أن النصّ المطبَّق سابقٌ لأوانه.
  const effective = parseDate(o.effective_from, 'effective_from');
  const effectiveTo = parseDate(o.effective_to, 'effective_to').gregorian;
  // الهجريّ الصريح أولاً، ثم ما تبيّن أنه هجريّ في حقل الميلادي.
  const issueDateHijri = str(o.issue_date_hijri) || str(o.issue_date_h) || str(o.date_hijri) || issue.hijri || null;

  const articleLabel = str(o.article_label) || null;
  const articleTitle = str(o.article_title) || null;

  // ── حقول التعديل ──
  // تُقرأ كما وردت ولا يُستنبط بعضها من بعض: التصنيف الآلي يقترح ولا يقرّر،
  // واستنباطُنا فوقه طبقةُ ظنٍّ ثانية لا يعرف قارئ التقرير أنها وقعت.
  // والافتراض في `amendment_applied` صفرٌ — أي «النصّ أصليّ» — وهو الاتجاه
  // الآمن: الامتناع عند الشكّ أسلم من تطبيقٍ خاطئ يبدو صحيحاً.
  const amendmentsRaw = str(o.amendments_raw) || null;
  const hasAmendments = truthy(o.has_amendments) ? 1 : 0;
  const amendmentApplied = truthy(o.amendment_applied) ? 1 : 0;
  const needsReview = truthy(o.needs_review) ? 1 : 0;

  // ── الخطّ الزمني وسجلّ التعديلات ──
  const textVersions = parseTextVersions(o.text_versions, text);
  const amendmentEvents = parseAmendmentEvents(o.amendment_events);

  // ── بطاقة النظام ──
  // الحقلان المنطقيان يُقرآن كما وردا، ولا يُرجَع إلى لفظ `status` إلا حين
  // يغيبان: قرارُ صاحب البيانات (`law_status_source: قرار`) قد يخالف البطاقة،
  // والحقل الصريح هو ما كتبه.
  const lawStatus = lawCard ? rawStatus || null : null;
  const lawRepealed = lawCard && explicitOr(o.law_repealed, LAW_REPEALED_WORDS.has(normalizeArabic(rawStatus))) ? 1 : 0;
  const lawPending = lawCard && explicitOr(o.law_pending, normalizeArabic(rawStatus) === LAW_PENDING_WORD) ? 1 : 0;
  const lawEffectiveFrom = gregorianOnly(o.law_effective_from, 'law_effective_from');
  const scheduledRepealFrom = gregorianOnly(o.scheduled_repeal_from, 'scheduled_repeal_from');
  const keptAfterRepeal = truthy(o.kept_after_repeal) ? 1 : 0;

  const today = gregorianToday();
  // مادةٌ من نظامٍ لاغٍ ملغاةٌ — إلا المستبقاة (§5-5).
  const repealedByLaw = !!lawRepealed && !keptAfterRepeal;
  // والمجدول إلغاؤها ملغاةٌ متى حلّ يومها، ولو رُفعت بعده.
  const repealDue = !!scheduledRepealFrom && scheduledRepealFrom <= today;
  // والنظام الذي لم يبدأ العمل به نافذٌ بتحذير حتى يحلّ يومه.
  const lawPendingNow = !!lawPending && (!lawEffectiveFrom || lawEffectiveFrom > today);
  const amendmentUnmerged = !!hasAmendments && !amendmentApplied;

  // ── حالُ الاسترجاع ──
  // يُقرأ من الملف، فهو حقل المواصفة. وإن غاب اشتُقّ من الحقول المنطقية
  // بالقاعدة نفسها التي اشتُقّ بها هناك — وذاك سدُّ فجوةِ حقلٍ إلزاميّ غاب،
  // لا طبقةُ ظنٍّ فوق تصنيفٍ ورد.
  const rawRetrieval = str(o.retrieval_status);
  let retrievalStatus: string;
  if (!rawRetrieval) {
    retrievalStatus = isRepealed || repealedByLaw || repealDue
      ? RETRIEVAL_REPEALED
      : amendmentUnmerged || lawPendingNow
        ? RETRIEVAL_WARNING
        : RETRIEVAL_EFFECTIVE;
  } else {
    retrievalStatus = VALID_RETRIEVAL.has(rawRetrieval)
      ? rawRetrieval
      : (RETRIEVAL_ALIASES.get(normalizeArabic(rawRetrieval)) ?? '');
    if (!retrievalStatus) {
      throw new ChunkError(
        'bad_retrieval_status',
        `\`retrieval_status\` غير معروف: ${rawRetrieval} — المسموح: نافذ | نافذ_بتحذير | ملغى`
      );
    }
  }
  // وقولُ الحقلين القديمين «منسوخ» يغلب: التصفية تأخذ بالثلاثة، وحالٌ تقول
  // «نافذ» على مادةٍ `is_repealed` تناقضٌ يُحسم في الاتجاه الآمن. ومثلُه
  // إلغاءُ النظام والإلغاءُ الذي حلّ يومه — وكلاهما مطويٌّ في الحال عند
  // المُرسِل أصلاً، فهذا حارسٌ لا مصدرٌ ثانٍ.
  if (isRepealed || repealedByLaw || repealDue) retrievalStatus = RETRIEVAL_REPEALED;
  // ونظامٌ لم يبدأ العمل به لا يُعرض نصُّه نافذاً بلا تحذير.
  else if (lawPendingNow && retrievalStatus === RETRIEVAL_EFFECTIVE) retrievalStatus = RETRIEVAL_WARNING;

  // نصّ التحذير من الملف، وبديلُه المسجَّل بسببه: تعديلٌ لم يُدمج، أو نفاذٌ
  // لم يحلّ. وبديلٌ واحد للسببين يقول للقارئ ما لم يقع.
  const retrievalWarning =
    str(o.retrieval_warning) ||
    (retrievalStatus === RETRIEVAL_WARNING ? (lawPendingNow && !amendmentUnmerged ? DEFERRED_NOTICE : AMENDMENT_NOTICE) : '') ||
    null;

  // عمودُ حال المادة في ملفّات البطاقة يتبع حال الاسترجاع: هو ما يُصفّى به مع
  // أخويه، وتركُه «سارية» على مادةٍ ملغاة يجعل الشروط الثلاثة تقول قولين.
  if (lawCard) status = retrievalStatus === RETRIEVAL_REPEALED ? 'repealed' : 'active';

  // ── العطب ──
  // ثلاثةٌ تُحسب هنا لا في كل استعلام، وهي وحدها ما يحجب المادة عن البحث حتى
  // يبتّ فيها إنسان. والتحذير لا يحجب — انظر `SOUND_SQL`.
  const defect = detectDefect({
    text,
    textNorm: normalizeArabic(text),
    textSuperseded: str(o.text_superseded),
    isDuplicate: truthy(o.is_duplicate),
    needsReview: !!needsReview,
  });

  const known = new Set([
    'id', 'law_id', 'parent_law_id', 'doc_type', 'article_no', 'status', 'is_repealed',
    'law_title', 'law_name', 'title', 'instrument', 'instrument_no', 'authority',
    'captured_at', 'issue_date', 'issue_date_g',
    'date_gregorian', 'issue_date_hijri', 'issue_date_h', 'date_hijri',
    'effective_from', 'effective_to', 'source_url', 'text', 'embed_text',
    'article_label', 'article_title', 'book', 'chapter', 'section',
    'text_superseded', 'part', 'parts_total',
    'is_duplicate', 'duplicate_of', 'duplicate_index',
    'has_amendments', 'amendment_kind', 'amendment_applied', 'needs_review',
    'amendment_instrument', 'amended_on', 'amendments_count', 'amendments_raw', 'amend_note',
    'retrieval_status', 'retrieval_warning', 'text_versions', 'amendment_events',
    ...LAW_CARD_FIELDS,
    'is_attachment', 'attachment_of', 'has_attachment', 'text_from_attachment', 'amend_link',
    'former_article_no', 'is_annex',
    ...SOURCE_FIELDS,
  ]);
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (!known.has(k)) extra[k] = v;

  // ── المرفقات والملاحق ومواد «مكرر» ──
  // الحقلان الصريحان يُقرآن كما وردا، ولاحقةُ المعرّف تقوم مقامهما حين يغيبان:
  // `-attach` و`annex-01` صيغتان يسمّيهما العقد نفسه (§3-11، §3-12)، فقراءتُهما
  // قراءةٌ للعقد لا تخمين. ومادة «مكرر» لا حقلَ لها غيرُ لاحقتها.
  //
  // واللاحقة تُقرأ من المعرّف قبل `#`: جزءُ المادة المقسّمة (§3-2) يحمل لاحقةَ
  // مادته ثم `#a`، وقراءتُها من آخر المعرّف كانت تُسقطها عن الجزء.
  const baseId = articleBaseId(id);
  const isAttachment = explicitOr(o.is_attachment, /-attach\d*$/.test(baseId)) ? 1 : 0;
  const attachmentOf = str(o.attachment_of) || null;
  const isAnnex = explicitOr(o.is_annex, /\/annex-\d+$/.test(baseId)) ? 1 : 0;
  const isMukarrar = /-mukarrar\d*(?:--dup\d+)?$/.test(baseId) ? 1 : 0;
  // مرفقُ الملحق يحمل رقمه الاصطلاحيّ نفسه (§3-12)، فحكمُه في الرقم حكمُه.
  const conventionalNo =
    !!isAnnex || /\/annex-\d+-attach\d*$/.test(baseId) || /\/annex-\d+$/.test(articleBaseId(attachmentOf ?? ''));
  const formerArticleNo = str(o.former_article_no) || null;

  // مقبض المادة: ما يكتبه من يبحث عنها بعينها — اسم النظام ورقمها ورقم أداتها.
  // يُفهرس لفظياً لأن رقم المادة قد لا يرد داخل نصّها أصلاً.
  //
  // ومعها لفظُ الرقم وعنوانُ المادة: «المادة الخامسة والأربعون» هو ما يكتبه
  // من يقرأ النظام في مصدره، و«التعريفات» عنوانٌ يُبحث به ولا يرد في المتن.
  //
  // **والرقم الاصطلاحيّ لا يدخل المقبض.** «المادة 1001» لا وجود لها في أي
  // نظام، وفهرستُها تجعل من يبحث عن مادةٍ بهذا الرقم يجد جدولاً (§3-12). ويدخله
  // الرقم السابق: المادة المنقولة تُستدعى بالرقمين (§3-11).
  const handle = [
    lawTitle,
    lawId,
    docType,
    articleNo && !conventionalNo ? `المادة ${articleNo}` : '',
    formerArticleNo ? `المادة ${formerArticleNo}` : '',
    articleLabel,
    articleTitle,
    instrumentNo,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    id,
    law_id: lawId,
    parent_law_id: canonicalKey(str(o.parent_law_id)) || null,
    doc_type: docType,
    article_no: articleNo,
    article_no_norm: normalizeArticleNo(articleNo),
    article_label: articleLabel,
    article_title: articleTitle,
    book: str(o.book) || null,
    chapter: str(o.chapter) || null,
    section: str(o.section) || null,
    status,
    is_repealed: isRepealed,
    law_title: lawTitle,
    instrument: str(o.instrument) || null,
    instrument_no: instrumentNo,
    authority: str(o.authority) || null,
    captured_at: str(o.captured_at) || null,
    issue_date: issue.gregorian,
    issue_date_hijri: issueDateHijri,
    effective_from: effective.gregorian,
    effective_from_hijri: effective.hijri,
    effective_to: effectiveTo,
    source_url: str(o.source_url) || null,
    text,
    text_superseded: str(o.text_superseded) || null,
    part: str(o.part) || null,
    parts_total: num(o.parts_total),
    is_duplicate: truthy(o.is_duplicate) ? 1 : 0,
    duplicate_of: str(o.duplicate_of) || null,
    duplicate_index: num(o.duplicate_index),
    has_amendments: hasAmendments,
    amendment_kind: str(o.amendment_kind) || null,
    amendment_kind_norm: normalizeArabic(str(o.amendment_kind)) || null,
    amendment_applied: amendmentApplied,
    needs_review: needsReview,
    amendment_instrument: str(o.amendment_instrument) || null,
    amended_on: str(o.amended_on) || null,
    amendments_count: num(o.amendments_count),
    amendments_raw: amendmentsRaw,
    amend_note: str(o.amend_note) || null,
    retrieval_status: retrievalStatus,
    retrieval_warning: retrievalWarning,
    // المصفوفتان تُخزَّنان نصّاً: قراءتُهما عند فتح المادة وحدها، ولا يُصفَّى
    // بهما ولا يُرتَّب — فجدولٌ مستقلّ لكلٍّ ثمنٌ بلا مقابل.
    text_versions: JSON.stringify(textVersions),
    amendment_events: amendmentEvents.length ? JSON.stringify(amendmentEvents) : null,
    has_defect: defect.has,
    defect_kind: defect.kind,
    law_status: lawStatus,
    law_status_raw: str(o.status_raw) || null,
    law_status_source: str(o.law_status_source) || null,
    law_repealed: lawRepealed,
    law_pending: lawPending,
    law_effective_from: lawEffectiveFrom,
    scheduled_repeal_from: scheduledRepealFrom,
    kept_after_repeal: keptAfterRepeal,
    published_hijri: str(o.published_hijri) || null,
    published_gregorian: str(o.published_gregorian) || null,
    instruments: parseInstruments(o.instruments),
    is_attachment: isAttachment,
    attachment_of: attachmentOf,
    has_attachment: truthy(o.has_attachment) ? 1 : 0,
    text_from_attachment: truthy(o.text_from_attachment) ? 1 : 0,
    amend_link: str(o.amend_link) || null,
    former_article_no: formerArticleNo,
    former_article_no_norm: normalizeArticleNo(formerArticleNo),
    is_annex: isAnnex,
    is_mukarrar: isMukarrar,
    source_kind: str(o.source_kind) || null,
    source_pages: parseSourcePages(o.source_pages),
    source_version: str(o.source_version) || null,
    source_sha256: str(o.source_sha256) || null,
    ocr_confidence: num(o.ocr_confidence),
    embed_text: embedText,
    text_norm: normalizeArabic(text),
    book_norm: normalizeArabic(str(o.book)) || null,
    handle_norm: normalizeArabic(handle),
    meta_json: Object.keys(extra).length ? JSON.stringify(extra) : null,
    embed_hash: hashText(embedText),
    built_embed_text: builtEmbedText,
  };
}

function str(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v).trim();
  return '';
}

/**
 * هل ورد الحقل؟ الغائبُ والفارغ سواء (§3-9)، و`false` واردٌ لا غائب: قولٌ
 * صريحٌ بالنفي لا يُستبدل به ما يُقرأ من غيره.
 */
function present(v: unknown): boolean {
  if (v == null) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

/** الحقل المنطقيّ إن ورد، وإلا ما يُقرأ من غيره. */
function explicitOr(v: unknown, fallback: boolean): boolean {
  return present(v) ? truthy(v) : fallback;
}

/** تاريخ اليوم ميلادياً `YYYY-MM-DD` بتوقيت الرياض — لا تاريخ غرينتش الذي يعمل به الـWorker. */
function gregorianToday(now = new Date()): string {
  return riyadhToday(now);
}

/**
 * تاريخٌ ميلاديّ لا غير — لحقلين تُبنى عليهما حالُ المادة (§3-10).
 *
 * `law_effective_from` و`scheduled_repeal_from` يُقارَنان بتاريخ الخادم وقت
 * الاستعلام، والمقارنة نصّية: `1448/01/01` أصغرُ نصّاً من `2026-09-22` فتُلغى
 * المادة في غير يومها لو حُفظ هجريٌّ هنا. فيُرفض السطر برمزه ولا يُحفظ ما
 * لا يُقارَن — بخلاف `issue_date` الذي يُعرض ولا يُبنى عليه شيء.
 */
function gregorianOnly(v: unknown, field: string): string | null {
  const d = parseDate(v, field);
  if (d.hijri) {
    throw new ChunkError(`bad_date:${field}`, `\`${field}\` ميلاديٌّ بصيغة YYYY-MM-DD — ورد هجرياً: ${d.hijri}`);
  }
  return d.gregorian;
}

/**
 * أدوات الإصدار كلُّها — مرسومٌ وقرارُ مجلس وزراء معاً. للعرض وحده، فما لم
 * يكن مصفوفةً يُترك ولا يُرفض لأجله سطر.
 */
/**
 * صفحاتُ السجل في ملف الجهة (§3-13): `[من, إلى]` نصّاً، أو `null`.
 *
 * عددان صحيحان موجبان، والأوّل لا يزيد على الثاني؛ وصفحةٌ واحدة `[14]` تُقرأ
 * `[14, 14]`. وما خالف ذلك يُردّ `null` ولا يُرفض السطر لأجله — كما في `num`:
 * صفحةٌ يُستشهد بها خطأً أسوأ من غيابها، وإسقاطُ اللائحة كلِّها لأجلها أسوأ منهما.
 */
function parseSourcePages(v: unknown): string | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 2) return null;
  const pages = v.map(num);
  if (!pages.every((n): n is number => n !== null && Number.isInteger(n) && n > 0)) return null;
  const [from, to = from] = pages;
  return from <= to ? JSON.stringify([from, to]) : null;
}

function parseInstruments(v: unknown): string | null {
  if (!Array.isArray(v) || !v.length) return null;
  const out = v
    .filter((x) => x && typeof x === 'object')
    .map((x) => {
      const o = x as Record<string, unknown>;
      return {
        type: str(o.type) || null,
        no: str(o.no) || null,
        date_hijri: str(o.date_hijri) || null,
        raw: str(o.raw) || null,
      };
    });
  return out.length ? JSON.stringify(out) : null;
}

/** نوع الأداة كما يُخزَّن، أو `null` إن لم يُعرف اللفظ. */
export function canonicalDocType(v: string): string | null {
  const raw = v.trim();
  if (!raw) return null;
  if (DOC_TYPES[raw]) return raw;
  return DOC_TYPE_ALIASES.get(normalizeArabic(raw)) ?? null;
}

/** نسخةٌ في الخطّ الزمني كما وردت في الملف. */
export interface TextVersion {
  seq: number;
  text: string;
  label: string | null;
  from_instrument: string | null;
  from_date: string | null;
  current: boolean;
}

/**
 * الخطّ الزمني — بقيوده الملزمة.
 *
 * قيدان تقولهما المواصفة نصّاً، ويُفحصان هنا لا يُفترضان: العنصر `current`
 * واحدٌ لا غير، ونصُّه **مطابقٌ حرفياً** لحقل `text`. وخرقُ أيّهما يُسقط
 * السطر برمزه — لأنّ خطّاً زمنياً يقول إن النافذ غير المعروض يجعل نافذة
 * التاريخ تكذّب البطاقة، وهي أسوأ من غياب النافذة أصلاً.
 *
 * والغياب مقبول: من لا تعديل له تُبنى له نسخةٌ واحدة من نصّه.
 */
function parseTextVersions(v: unknown, text: string): TextVersion[] {
  if (v == null || v === '') {
    return [{ seq: 0, text, label: null, from_instrument: null, from_date: null, current: true }];
  }
  if (!Array.isArray(v)) throw new ChunkError('bad_text_versions', '`text_versions` ليست مصفوفة');
  if (!v.length) {
    return [{ seq: 0, text, label: null, from_instrument: null, from_date: null, current: true }];
  }

  const out: TextVersion[] = v.map((raw, i) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    const vText = str(o.text);
    if (!vText) throw new ChunkError('bad_text_versions', `نسخةٌ بلا نصّ في \`text_versions\` (${i})`);
    return {
      seq: num(o.seq) ?? i,
      text: vText,
      label: str(o.label) || null,
      from_instrument: str(o.from_instrument) || null,
      from_date: str(o.from_date) || null,
      current: truthy(o.current),
    };
  });

  const current = out.filter((x) => x.current);
  if (current.length !== 1) {
    throw new ChunkError(
      'bad_text_versions',
      `النسخ المعتمدة في ${isolate('text_versions')}: ${isolate(formatNumber(current.length))}، والمطلوب نسخة واحدة`
    );
  }
  if (current[0].text.trim() !== text.trim()) {
    throw new ChunkError(
      'bad_text_versions',
      'النسخة المعتمدة في `text_versions` تخالف `text` — ولا يصحّ خطٌّ زمنيّ يكذّب النصّ المعروض'
    );
  }
  return out.sort((a, b) => a.seq - b.seq);
}

/** حدثُ تعديلٍ مفكَّك كما ورد في الملف. */
export interface AmendmentEvent {
  seq: number;
  scope: string | null;
  op: string | null;
  targets: string[];
  instrument: string | null;
  instrument_no: string | null;
  date_hijri: string | null;
  effective_from: string | null;
  new_text: string | null;
  applied: boolean;
  text_after: string | null;
  result: string | null;
  reason: string | null;
  raw: string | null;
}

/**
 * سجلّ التعديلات مفكَّكاً.
 *
 * يُقرأ كما ورد ولا يُصحَّح: ما تخطّاه المحرّك يبقى موسوماً `applied: false`
 * بسببه، وهو بالضبط ما يحتاج المراجع أن يراه. وحقولُه كلُّها اختيارية —
 * حدثٌ ناقصُ الوصف خيرٌ من سطرٍ مرفوض لأجله.
 */
function parseAmendmentEvents(v: unknown): AmendmentEvent[] {
  if (v == null || v === '') return [];
  if (!Array.isArray(v)) throw new ChunkError('bad_amendment_events', '`amendment_events` ليست مصفوفة');

  return v
    .map((raw, i) => {
      const o = (raw ?? {}) as Record<string, unknown>;
      const targets = Array.isArray(o.targets) ? o.targets.map((t) => str(t)).filter(Boolean) : [];
      return {
        seq: num(o.seq) ?? i,
        scope: str(o.scope) || null,
        op: str(o.op) || null,
        targets,
        instrument: str(o.instrument) || null,
        instrument_no: str(o.instrument_no) || null,
        date_hijri: str(o.date_hijri) || null,
        effective_from: str(o.effective_from) || null,
        new_text: str(o.new_text) || null,
        applied: truthy(o.applied),
        text_after: str(o.text_after) || null,
        result: str(o.result) || null,
        reason: str(o.reason) || null,
        raw: str(o.raw) || null,
      };
    })
    .sort((a, b) => a.seq - b.seq);
}

/** علاماتُ تسرّب ديباجة البوابة إلى متن المادة. */
const PREAMBLE_MARKS = ['بموجب المرسوم', 'لتكون بالنص'].map((s) => normalizeArabic(s));

/**
 * العطب: ما يمنع قراءة المادة، لا ما ينقصها من دمج.
 *
 * ثلاثةٌ محصورة، وكلُّها في مادةٍ وسمها الملفُّ للمراجعة أصلاً — فلا نحجب
 * بحكمٍ من عندنا على مادةٍ قال مُعِدُّها إنها سليمة:
 *
 * - **رقمٌ مكرّر:** مادّتان بالرقم نفسه، وأيُّهما المقصودة قرارُ مراجع.
 * - **اقتطاع:** النصّ أقصر من نصف سابقه — تعديلٌ لا يُنقص المادة إلى النصف.
 * - **ديباجة:** صياغة أداة الإصدار تسرّبت إلى المتن، فالمعروض ليس المادة.
 */
function detectDefect(x: {
  text: string;
  textNorm: string;
  textSuperseded: string;
  isDuplicate: boolean;
  needsReview: boolean;
}): { has: 0 | 1; kind: string | null } {
  if (!x.needsReview) return { has: 0, kind: null };
  if (x.isDuplicate) return { has: 1, kind: 'رقم مكرّر' };
  if (x.textSuperseded && x.text.length * 2 < x.textSuperseded.length) {
    return { has: 1, kind: 'مشبوه الاقتطاع' };
  }
  if (PREAMBLE_MARKS.some((m) => x.textNorm.includes(m))) return { has: 1, kind: 'تسرّب ديباجة' };
  return { has: 0, kind: null };
}

function truthy(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return ['true', '1', 'yes', 'نعم'].includes(v.trim().toLowerCase());
  return false;
}

/**
 * عددٌ للعدّ والترتيب — `parts_total` و`duplicate_index` و`amendments_count`.
 *
 * وما ليس عدداً يُردّ `null` ولا يُرفض السطر لأجله: هذه حقول ترتيبٍ وعدّ،
 * وإسقاطُ نظامٍ كامل لأجل خانةٍ فيها خطأ مطبعيّ ضررٌ أكبر من غيابها.
 */
function num(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(normalizeArabic(String(v)));
  return Number.isFinite(n) ? n : null;
}

/**
 * سنةٌ دونها هجرية.
 *
 * لا نظام سعودي صدر قبل الألف والخمسمئة ميلادية، والسنة الهجرية اليوم دون
 * الخمسمئة والألف. فرقمٌ في هذا المدى في حقلٍ ميلاديّ خطأُ تعبئةٍ لا تاريخٌ
 * ميلاديّ — والرفض لأجله يُسقط ملفاً كاملاً على خانةٍ واحدة.
 */
const HIJRI_YEAR_CEILING = 1500;

/** تاريخٌ مقروءاً: ميلاديّ مطبَّع، أو هجريّ إن تبيّن أنه كذلك. */
interface ParsedDate {
  gregorian: string | null;
  hijri: string | null;
}

const DATE_PARTS = /^(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})$/;

/**
 * علامة التقويم في آخر التاريخ: «هـ» للهجري و«م» للميلادي.
 *
 * تُكتب في المصادر الرسمية لصيقةً بالتاريخ (`1446/05/12هـ`)، والتطويل يسقط
 * بالتطبيع فتبقى «ه». وبلا هذا يُرفض التاريخ كلُّه لأجل حرفٍ واحد، فيسقط
 * السطر ومعه المادة.
 */
const CALENDAR_MARK = /\s*(هـ|ه|م)\.?$/;

/**
 * يقرأ تاريخاً كما يكتبه الناس، ويردّه بالصيغة الواحدة.
 *
 * الملفات تأتي من مصادر شتّى: `2005-09-27` و`2005/9/27` و`27/09/2005`
 * و`2005-09-27T00:00:00Z` و`٢٠٠٥-٠٩-٢٧`. وكلُّها تاريخٌ واحد، ورفضُ ملفٍ
 * لأجل شرطةٍ مكان مائلة إتعابٌ بلا مقابل: الصيغة تُقرأ ثم تُوحَّد.
 *
 * وما التبس ترتيبه (`03/04/2005`) يُقرأ يوماً فشهراً — العرف المحلي.
 */
function parseDate(v: unknown, field: string): ParsedDate {
  const raw = normalizeArabic(str(v));
  if (!raw) return { gregorian: null, hijri: null };

  // `2005-09-27T00:00:00Z` وما شابهه: التاريخ أوّله، والوقت لا يعني شيئاً هنا.
  // وعلامةُ التقويم تُقتطع وتُحفظ: «1446/05/12هـ» هجريٌّ بنصّ صاحبه لا بحدسنا
  // من سنته، و«1500م» ميلاديٌّ كذلك.
  const marked = CALENDAR_MARK.exec(raw);
  const s = raw.replace(CALENDAR_MARK, '').split(/[T\s]/)[0];
  const markedHijri = marked ? marked[1] !== 'م' : false;
  const markedGregorian = marked ? marked[1] === 'م' : false;

  const m = DATE_PARTS.exec(s);
  if (!m) {
    throw new ChunkError(
      `bad_date:${field}`,
      `\`${field}\` تاريخٌ غير مقروء: ${raw} — المقبول YYYY-MM-DD أو DD/MM/YYYY`
    );
  }

  const [, first, middle, last] = m;
  let year: number;
  let month: number;
  let day: number;
  if (first.length === 4) {
    [year, month, day] = [Number(first), Number(middle), Number(last)];
  } else if (last.length === 4) {
    [day, month, year] = [Number(first), Number(middle), Number(last)];
  } else {
    throw new ChunkError(`bad_date:${field}`, `\`${field}\` سنةٌ غير واضحة: ${raw} — اكتبها بأربعة أرقام`);
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new ChunkError(`bad_date:${field}`, `\`${field}\` يومٌ أو شهرٌ خارج المدى: ${raw}`);
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  if (markedHijri || (year < HIJRI_YEAR_CEILING && !markedGregorian)) {
    // هجريٌّ في حقلٍ ميلاديّ. يُحفظ هجرياً ولا يُرمى: قيمةٌ صحيحة أُسيء
    // وضعها، وإسقاطها يُفقد تاريخ الأداة النظامية كلَّه.
    return { gregorian: null, hijri: `${year}/${pad(month)}/${pad(day)}` };
  }
  return { gregorian: `${year}-${pad(month)}-${pad(day)}`, hijri: null };
}

/** أسماء حقول السطر كما وردت — مقصوصةً، فهي للتشخيص لا للتخزين. */
function topLevelKeys(parsed: unknown): string[] | undefined {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
  return Object.keys(parsed as Record<string, unknown>).slice(0, SAMPLE_KEYS);
}

/** بصمة نصّ التضمين: طوله ثم FNV-1a. تكفي لمعرفة «هل تغيّر؟» ولا تُستعمل لغيرها. */
function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${text.length.toString(36)}-${h.toString(16)}`;
}

// ── المقارنة قبل الكتابة ──

/**
 * الحقول التي تُقارَن. غيرها بياناتُ عرضٍ لا تُنشئ نسخةً في السجلّ.
 *
 * و`amendment_applied` منها: مادةٌ كان نصُّها أصلياً فصار نافذاً تغيّر ما
 * يُستشهد به منها، وإن لم يتغيّر حرفٌ في `text` — وهو بالضبط ما يجب أن يظهر
 * في سجلّ التحديث.
 */
const COMPARED_FIELDS = [
  'text', 'article_no', 'status', 'is_repealed', 'instrument_no', 'issue_date', 'amendment_applied',
] as const;

/**
 * حقولٌ تظهر في المقارنة ولا تُنشئ نسخةً في السجلّ: تنبيهُ المادة وتاريخُ إلغائها
 * المجدول. يتغيّران بلا حرفٍ من النصّ ولا الحال — ربطُ نظامٍ ملغى ببديله، أو نسبةُ
 * إلغائه إلى مصدره — والاعتمادُ يكتبهما. فكانت المقارنة تقول «تتغيّر 0» والاعتماد
 * يغيّر سجلات النظام كلّها: ما سيقع لا يُعرض.
 */
const SHOWN_FIELDS = ['amend_note', 'scheduled_repeal_from'] as const;

/** صفٌّ قائم كما تحتاجه المقارنة — بلا `embed_text` كعادة كل مسار عرض. */
interface ExistingRow {
  seq: number;
  id: string;
  article_no: string | null;
  status: string;
  is_repealed: number;
  instrument_no: string | null;
  issue_date: string | null;
  issue_date_hijri: string | null;
  text: string;
  law_id: string | null;
  amendment_applied: number;
  amend_note: string | null;
  scheduled_repeal_from: string | null;
}

export interface ChunkChange {
  id: string;
  /** ما تغيّر: `text` · `article_no` · `status` … */
  fields: string[];
  old_article_no: string | null;
  new_article_no: string | null;
  old_status: string;
  new_status: string;
  old_text: string;
  new_text: string;
  /** التنبيه الجديد حين تغيّر — لا يُنشئ نسخة (`SHOWN_FIELDS`). */
  new_amend_note?: string | null;
  /** تاريخ الإلغاء المجدول الجديد حين تغيّر. */
  new_scheduled_repeal_from?: string | null;
}

export interface ImportDiff {
  /** مواد لا وجود لها في القاعدة. */
  added: number;
  /** مواد قائمة تغيّر فيها شيء — نصُّها أو حالُها، أو تنبيهُها وتاريخ إلغائها (`SHOWN_FIELDS`). */
  changed: number;
  /** مواد قائمة لم يتغيّر فيها شيء — لا تُؤرشَف ولا تُعاد فهرستها. */
  unchanged: number;
  /**
   * مواد قائمة في القاعدة لهذه الأنظمة ولا وجود لها في الملف.
   *
   * **تُحصى ولا تُحذف.** ملفٌّ جزئيّ يجعل كل ما سواه «غائباً»، والحذف على
   * هذا الظنّ يمحو نظاماً كاملاً. الحذف قرارُ إنسانٍ لا نتيجةُ استيراد.
   */
  missing: number;
  missing_ids: string[];
  changes: ChunkChange[];
  changes_truncated: number;
  law_ids: string[];
}

/** سقف ما يُفصَّل من التغييرات في التقرير — والعدّ فوقه كامل. */
const MAX_REPORTED_CHANGES = 100;
const MAX_REPORTED_MISSING = 50;

function differingFields(existing: ExistingRow, incoming: PreparedChunk): string[] {
  const fields: string[] = [];
  for (const f of COMPARED_FIELDS) {
    if ((existing as any)[f] !== (incoming as any)[f]) fields.push(f);
  }
  return fields;
}

/** ما تغيّر من `SHOWN_FIELDS` — الفارغُ والغائبُ شيءٌ واحد. */
function shownFields(existing: ExistingRow, incoming: PreparedChunk): string[] {
  return SHOWN_FIELDS.filter((f) => ((existing as any)[f] ?? null) !== ((incoming as any)[f] ?? null));
}

async function fetchExisting(env: Env, ids: string[]): Promise<Map<string, ExistingRow>> {
  const found = new Map<string, ExistingRow>();
  for (let i = 0; i < ids.length; i += DB_BATCH) {
    const slice = ids.slice(i, i + DB_BATCH);
    const marks = slice.map(() => '?').join(',');
    const rows = await env.DB.prepare(
      `SELECT seq, id, article_no, status, is_repealed, instrument_no, issue_date, issue_date_hijri, text, law_id,
              amendment_applied, amend_note, scheduled_repeal_from
       FROM legal_chunks WHERE id IN (${marks})`
    )
      .bind(...slice)
      .all<ExistingRow>();
    for (const r of rows.results ?? []) found.set(r.id, r);
  }
  return found;
}

/**
 * يقارن ملفاً بما في القاعدة قبل أن يُكتب منه شيء.
 *
 * هذا ما يجعل إعادة رفع نظامٍ قراراً مقروءاً لا كتابةً عمياء: يُعرف كم مادة
 * ستُضاف، وكم ستتغيّر وبأيّ حقل، وكم لم تتغيّر — ثم يُعتمد أو يُترك.
 */
export async function diffChunks(env: Env, fromFile: PreparedChunk[]): Promise<ImportDiff> {
  const { rows, added, changed, unchanged, changes } = await compareRows(env, fromFile, MAX_REPORTED_CHANGES);

  // الغائب عن الملف: يُحسب على مستوى النظام لا الدفعة — ولذلك تُقارَن
  // الملفات كاملةً لا مقطّعة، وإلا عُدَّ سائرُ النظام غائباً.
  const lawIds = Array.from(new Set(rows.map((r) => r.law_id).filter((l): l is string => !!l)));
  const incoming = new Set(rows.map((r) => r.id));
  const missingIds: string[] = [];
  for (const lawId of lawIds) {
    const rowsOfLaw = await env.DB.prepare('SELECT id FROM legal_chunks WHERE law_id = ?')
      .bind(lawId)
      .all<{ id: string }>();
    for (const r of rowsOfLaw.results ?? []) if (!incoming.has(r.id)) missingIds.push(r.id);
  }

  return {
    added,
    changed,
    unchanged,
    missing: missingIds.length,
    missing_ids: missingIds.slice(0, MAX_REPORTED_MISSING),
    changes,
    changes_truncated: Math.max(0, changed - changes.length),
    law_ids: lawIds,
  };
}

/**
 * مقابلةُ أسطرٍ بما في القاعدة مادةً مادة — بلا الغائب، فهو على الملف كلِّه.
 *
 * مشتركةٌ بين المقارنة على الملف كاملاً (`diffChunks`) والمقارنة على ما جُمع منه
 * (`diffStaged`)، فلا تفترق النتيجتان. و`room` كم تغييراً يُفصَّل بعد.
 */
async function compareRows(
  env: Env,
  fromFile: PreparedChunk[],
  room: number
): Promise<{
  rows: PreparedChunk[];
  added: number;
  changed: number;
  unchanged: number;
  changes: ChunkChange[];
}> {
  // المقارنة تُري ما سيقع لا ما في الملف: تحريرٌ يبقى لا يُعرض تغيّراً.
  const rows = keepEdits(fromFile, await fetchReviewed(env, fromFile.map((r) => r.id)));
  const existing = await fetchExisting(env, rows.map((r) => r.id));
  const changes: ChunkChange[] = [];
  let added = 0;
  let changed = 0;
  let unchanged = 0;

  for (const row of rows) {
    const old = existing.get(row.id);
    if (!old) {
      added++;
      continue;
    }
    // ما يُنشئ نسخةً وما يظهر وحده: المقارنة تعرض الاثنين، والأرشفة بالأول وحده.
    const shown = shownFields(old, row);
    const fields = [...differingFields(old, row), ...shown];
    if (!fields.length) {
      unchanged++;
      continue;
    }
    changed++;
    if (changes.length < room) {
      changes.push({
        id: row.id,
        fields,
        ...(shown.includes('amend_note') ? { new_amend_note: row.amend_note ?? null } : {}),
        ...(shown.includes('scheduled_repeal_from') ? { new_scheduled_repeal_from: row.scheduled_repeal_from ?? null } : {}),
        old_article_no: old.article_no,
        new_article_no: row.article_no,
        old_status: old.status,
        new_status: row.status,
        old_text: old.text,
        new_text: row.text,
      });
    }
  }
  return { rows, added, changed, unchanged, changes };
}

/** ما يلزم من مادةٍ رُوجعت لمعرفة أثر الدفعة فيها — القرارُ والتحريرُ وما بُني عليهما. */
interface ReviewedRow {
  id: string;
  text: string;
  text_original_import: string | null;
  amendments_raw: string | null;
  review_status: string;
  embed_text: string;
  embed_hash: string | null;
  text_versions: string | null;
}

/**
 * الموادّ التي وقع عليها قرارُ مراجع — والمحرَّرة منها.
 *
 * لا تُجلب الموادّ كلُّها: نافذةُ التعديل الخام قد تبلغ آلاف الأحرف، ولا حاجة
 * إليها إلا حيث يُسأل أبقي القرار أم سقط.
 */
async function fetchReviewed(env: Env, ids: string[]): Promise<Map<string, ReviewedRow>> {
  const found = new Map<string, ReviewedRow>();
  for (let i = 0; i < ids.length; i += DB_BATCH) {
    const slice = ids.slice(i, i + DB_BATCH);
    const marks = slice.map(() => '?').join(',');
    const rows = await env.DB.prepare(
      `SELECT id, text, text_original_import, amendments_raw, review_status, embed_text, embed_hash, text_versions
       FROM legal_chunks
       WHERE id IN (${marks}) AND (review_status <> '${REVIEW_PENDING}' OR text_original_import IS NOT NULL)`
    )
      .bind(...slice)
      .all<ReviewedRow>();
    for (const r of rows.results ?? []) found.set(r.id, r);
  }
  return found;
}

/**
 * التحرير البشري لا تدهسه دفعةٌ لم يتغيّر مصدرُها (§6-6).
 *
 * المراجع حرّر نصّ المادة واعتمده، وأصلُ الاستيراد محفوظٌ في
 * `text_original_import`. ثم تُرفع الدفعة التالية والمصدرُ هو هو — فكانت تكتب
 * نصَّ المصدر فوق التحرير، وتُسقط الاعتماد، وتعيد المادة إلى الطابور لتُحرَّر
 * من جديد: عملٌ يضيع مع كل دفعة ولا شيء تغيّر.
 *
 * فحين يطابق النصُّ الوارد أصلَ الاستيراد وتطابق نافذةُ التعديل ما كانت، يُكتب
 * التحريرُ بنصّه وتضمينه وخطّه الزمني مكان الوارد — فيرى الاستبدالُ نصّاً لم
 * يتغيّر ويُبقي القرار كما هو. وحين يتغيّر المصدر يُكتب الجديد، ويسقط القرار
 * بأثره محفوظاً في `prior_*`.
 */
function keepEdits(rows: PreparedChunk[], reviewed: Map<string, ReviewedRow>): PreparedChunk[] {
  if (!reviewed.size) return rows;
  return rows.map((r) => {
    const x = reviewed.get(r.id);
    if (!x?.text_original_import) return r;
    if (r.text !== x.text_original_import || (r.amendments_raw ?? null) !== (x.amendments_raw ?? null)) return r;
    return {
      ...r,
      text: x.text,
      text_norm: normalizeArabic(x.text),
      embed_text: x.embed_text,
      embed_hash: x.embed_hash ?? hashText(x.embed_text),
      text_versions: withCurrentText(r.text_versions, x.text),
    };
  });
}

/** ما يُبقي اعتماد المراجع قائماً: النصّ نفسه ونافذةُ تعديله نفسها. */
const REVIEW_UNCHANGED = `legal_chunks.text = excluded.text
                          AND legal_chunks.amendments_raw IS excluded.amendments_raw`;

/** **ما صعّده المراجع بيده.** الحالُ المخزّنة تغلب حالَ الملف في موضعٍ واحد: مادةٌ
 *  معتمدة لم يتغيّر نصّها ولا نافذتها، أسقط مراجعٌ تحذيرَها بعد أن فتحها — وقيدُ ذلك
 *  في سجلّ التدقيق (`retrieval_status` إلى `effective`). وما سواه فالملف أعلمُ بالحال:
 *  قاعدةٌ جديدة في السلسلة كشفت أن استبدالاً كاملاً لم يُدمج، والمادة معتمدةٌ جملةً
 *  قبلها، فبقيت «نافذة» بنصٍّ قديم (المنافسة م4 · المرور م7 — 25 نوفمبر 2026).
 *  والاعتماد نفسه لا يُمسّ: الحالُ وحدها تتبع الملف. */
const REVIEWER_ESCALATED = `legal_chunks.retrieval_status = '${RETRIEVAL_EFFECTIVE}'
                            AND EXISTS (SELECT 1 FROM legal_review_audit a
                                         WHERE a.chunk_id = legal_chunks.id AND a.field = 'retrieval_status'
                                           AND a.new_value = '${RETRIEVAL_EFFECTIVE}')`;

const UPSERT_SQL = `
  INSERT INTO legal_chunks (
    id, law_id, parent_law_id, doc_type, article_no, article_no_norm,
    article_label, article_title, book, chapter, section,
    status, is_repealed, law_title, instrument, instrument_no, authority, captured_at,
    issue_date, issue_date_hijri, effective_from, effective_from_hijri, effective_to,
    source_url, text, text_superseded, part, parts_total,
    is_duplicate, duplicate_of, duplicate_index,
    has_amendments, amendment_kind, amendment_kind_norm, amendment_applied, needs_review,
    amendment_instrument, amended_on, amendments_count, amendments_raw, amend_note,
    retrieval_status, retrieval_warning, text_versions, amendment_events, has_defect, defect_kind,
    law_status, law_status_raw, law_status_source, law_repealed, law_pending, law_effective_from,
    scheduled_repeal_from, kept_after_repeal, published_hijri, published_gregorian, instruments,
    is_attachment, attachment_of, has_attachment, text_from_attachment, amend_link,
    former_article_no, former_article_no_norm, is_annex, is_mukarrar,
    source_kind, source_pages, source_version, source_sha256, ocr_confidence,
    embed_text, text_norm, book_norm, handle_norm, meta_json, embed_hash, embedded_at, imported_at, updated_at
  ) VALUES (${Array(47).fill('?').join(',')},${Array(25).fill('?').join(',')},?,?,?,?,?,?,NULL,?,?)
  ON CONFLICT(id) DO UPDATE SET
    law_id = excluded.law_id,
    parent_law_id = excluded.parent_law_id,
    doc_type = excluded.doc_type,
    article_no = excluded.article_no,
    article_no_norm = excluded.article_no_norm,
    article_label = excluded.article_label,
    article_title = excluded.article_title,
    book = excluded.book,
    chapter = excluded.chapter,
    section = excluded.section,
    status = excluded.status,
    is_repealed = excluded.is_repealed,
    law_title = excluded.law_title,
    instrument = excluded.instrument,
    instrument_no = excluded.instrument_no,
    authority = excluded.authority,
    captured_at = excluded.captured_at,
    issue_date = excluded.issue_date,
    issue_date_hijri = excluded.issue_date_hijri,
    effective_from = excluded.effective_from,
    effective_from_hijri = excluded.effective_from_hijri,
    effective_to = excluded.effective_to,
    source_url = excluded.source_url,
    text = excluded.text,
    text_superseded = excluded.text_superseded,
    part = excluded.part,
    parts_total = excluded.parts_total,
    is_duplicate = excluded.is_duplicate,
    duplicate_of = excluded.duplicate_of,
    duplicate_index = excluded.duplicate_index,
    has_amendments = excluded.has_amendments,
    amendment_kind = excluded.amendment_kind,
    amendment_kind_norm = excluded.amendment_kind_norm,
    amendment_applied = excluded.amendment_applied,
    needs_review = excluded.needs_review,
    amendment_instrument = excluded.amendment_instrument,
    amended_on = excluded.amended_on,
    amendments_count = excluded.amendments_count,
    amendments_raw = excluded.amendments_raw,
    amend_note = excluded.amend_note,
    -- حالُ الاسترجاع من الملف تغلب ما في القاعدة: الدفعة الجديدة أحدثُ علماً
    -- بالمصدر. إلا تصعيدَ مراجعٍ فتح المادة فأسقط تحذيرها، ونصُّها ونافذتها كما
    -- كانا — فقراره على هذا النصّ نفسه، ويبقى. والاعتماد جملةً لا يُصعّد، فلا
    -- يحمي حالاً: مادةٌ اعتُمدت جملةً تأخذ حالَ الملف وإن لم يتغيّر نصّها.
    retrieval_status = CASE WHEN ${REVIEW_UNCHANGED} AND legal_chunks.review_status IN ('approved','edited')
                                 AND ${REVIEWER_ESCALATED}
                            THEN legal_chunks.retrieval_status ELSE excluded.retrieval_status END,
    retrieval_warning = CASE WHEN ${REVIEW_UNCHANGED} AND legal_chunks.review_status IN ('approved','edited')
                                  AND ${REVIEWER_ESCALATED}
                             THEN legal_chunks.retrieval_warning ELSE excluded.retrieval_warning END,
    text_versions = excluded.text_versions,
    amendment_events = excluded.amendment_events,
    has_defect = excluded.has_defect,
    defect_kind = excluded.defect_kind,
    law_status = excluded.law_status,
    law_status_raw = excluded.law_status_raw,
    law_status_source = excluded.law_status_source,
    law_repealed = excluded.law_repealed,
    law_pending = excluded.law_pending,
    law_effective_from = excluded.law_effective_from,
    scheduled_repeal_from = excluded.scheduled_repeal_from,
    kept_after_repeal = excluded.kept_after_repeal,
    published_hijri = excluded.published_hijri,
    published_gregorian = excluded.published_gregorian,
    instruments = excluded.instruments,
    is_attachment = excluded.is_attachment,
    attachment_of = excluded.attachment_of,
    has_attachment = excluded.has_attachment,
    text_from_attachment = excluded.text_from_attachment,
    amend_link = excluded.amend_link,
    former_article_no = excluded.former_article_no,
    former_article_no_norm = excluded.former_article_no_norm,
    is_annex = excluded.is_annex,
    is_mukarrar = excluded.is_mukarrar,
    source_kind = excluded.source_kind,
    source_pages = excluded.source_pages,
    source_version = excluded.source_version,
    source_sha256 = excluded.source_sha256,
    ocr_confidence = excluded.ocr_confidence,
    embed_text = excluded.embed_text,
    text_norm = excluded.text_norm,
    book_norm = excluded.book_norm,
    handle_norm = excluded.handle_norm,
    meta_json = excluded.meta_json,
    embedded_at = CASE WHEN legal_chunks.embed_hash = excluded.embed_hash
                       THEN legal_chunks.embedded_at ELSE NULL END,
    embed_hash = excluded.embed_hash,
    -- اعتمادُ نصٍّ لم يعد هو النصّ ليس اعتماداً: يسقط بتغيّر المتن أو بتغيّر
    -- نافذة التعديلات التي قُرئت عند الاعتماد، وتعود المادة محجوبةً حتى
    -- تُراجَع من جديد.
    reviewed_at = CASE WHEN ${REVIEW_UNCHANGED} THEN legal_chunks.reviewed_at ELSE NULL END,
    reviewed_by = CASE WHEN ${REVIEW_UNCHANGED} THEN legal_chunks.reviewed_by ELSE NULL END,
    review_status = CASE WHEN ${REVIEW_UNCHANGED} THEN legal_chunks.review_status ELSE '${REVIEW_PENDING}' END,
    review_note = CASE WHEN ${REVIEW_UNCHANGED} THEN legal_chunks.review_note ELSE NULL END,
    -- أصلُ الاستيراد يسقط مع النصّ الذي كان أصلاً له: نصٌّ جديد وصل من
    -- المصدر، فالأصل هو هو لا ما حُرِّر قبله.
    text_original_import = CASE WHEN ${REVIEW_UNCHANGED} THEN legal_chunks.text_original_import ELSE NULL END,
    -- والاعتمادُ الساقط لا يُمحى أثرُه (§6-6): يُنقل إلى أعمدته قبل أن تُصفَّر
    -- أعمدةُ القرار أعلاه — والقيمُ هنا قيمُ الصفّ قبل التحديث كلُّها، فالنقلُ
    -- يقرأ ما كان لا ما صار. وما لم يسقط يُبقي أثراً سابقاً إن كان.
    prior_review_status = CASE WHEN NOT (${REVIEW_UNCHANGED}) AND legal_chunks.review_status IN ('approved','edited')
                               THEN legal_chunks.review_status ELSE legal_chunks.prior_review_status END,
    prior_reviewed_by = CASE WHEN NOT (${REVIEW_UNCHANGED}) AND legal_chunks.review_status IN ('approved','edited')
                             THEN legal_chunks.reviewed_by ELSE legal_chunks.prior_reviewed_by END,
    prior_reviewed_at = CASE WHEN NOT (${REVIEW_UNCHANGED}) AND legal_chunks.review_status IN ('approved','edited')
                             THEN legal_chunks.reviewed_at ELSE legal_chunks.prior_reviewed_at END,
    prior_review_text = CASE WHEN NOT (${REVIEW_UNCHANGED}) AND legal_chunks.review_status IN ('approved','edited')
                             THEN legal_chunks.text ELSE legal_chunks.prior_review_text END,
    prior_review_note = CASE WHEN NOT (${REVIEW_UNCHANGED}) AND legal_chunks.review_status IN ('approved','edited')
                             THEN legal_chunks.review_note ELSE legal_chunks.prior_review_note END,
    updated_at = excluded.updated_at`;

/** حجم دفعة الكتابة إلى D1 — دون سقف العبارات والمعاملات المربوطة بمراحل. */
const DB_BATCH = 25;

/**
 * يكتب المقاطع: **استبدال لا إضافة**.
 *
 * المفتاح `id`، فإعادة رفع نظام محدَّث تستبدل مواده. بلا هذا يصير لكل مادة
 * نسختان تتنافسان في نتائج البحث، ولا يظهر الخلل إلا كإجابةٍ تستشهد بنصّ
 * قديم بلا سبب ظاهر.
 */
export async function upsertLegalChunks(
  env: Env,
  incoming: PreparedChunk[],
  opts: { importId?: string; correction?: boolean; batchId?: string; actorId?: string } = {}
): Promise<{ inserted: number; updated: number; archived: number; superseded: number }> {
  if (!incoming.length) return { inserted: 0, updated: 0, archived: 0, superseded: 0 };
  const now = Date.now();

  // ما حرّره المراجع ولم يتغيّر مصدرُه يبقى كما حُرِّر (§6-6) — انظر `keepEdits`.
  const reviewed = await fetchReviewed(env, incoming.map((r) => r.id));
  const rows = keepEdits(incoming, reviewed);

  // معرفة الجديد من المستبدَل قبل الكتابة — ليقول التقرير أيّهما وقع.
  // وفي الطريق نفسه تُؤرشَف المواد التي تغيّر نصُّها أو رقمها أو حالتها:
  // الكتابة فوق نصٍّ نظاميّ بلا أثرٍ له تُفقد ما كان معمولاً به وقت الواقعة.
  const existing = await fetchExisting(env, rows.map((r) => r.id));
  const archivedHashes = await fetchArchivedHashes(env, rows.map((r) => r.id));

  // الصورة قبل الكتابة لا بعدها — وهي كلُّ ما يجعل التراجع ممكناً.
  if (opts.batchId) await snapshotBatch(env, opts.batchId, rows.map((r) => r.id));
  let archived = 0;
  let superseded = 0;
  const archiveStatements = [];
  for (const row of rows) {
    const old = existing.get(row.id);
    if (old) {
      const fields = differingFields(old, row);
      if (fields.length) {
        archived++;
        // بصمةُ ما أُزيح تدخل المعروف في الحال: الملف الجديد يحمل غالباً
        // النصَّ المُزاح نفسه في `text_superseded`، فبلا هذا يُكتب مرّتين —
        // مرّةً لأنه أُزيح ومرّةً لأنه ورد سابقاً.
        archivedHashes.get(row.id)?.add(hashText(old.text));
        archiveStatements.push(
          archiveVersion(env, {
            chunkId: old.id,
            lawId: old.law_id,
            articleNo: old.article_no,
            status: old.status,
            isRepealed: old.is_repealed,
            instrumentNo: old.instrument_no,
            issueDate: old.issue_date,
            issueDateHijri: old.issue_date_hijri,
            text: old.text,
            changedFields: fields.join(','),
            // التاريخ من `amended_on` لا من وقت الاستيراد، والنسبة إلى أداة
            // التعديل: المادة عُدِّلت بمرسومها في تاريخه، وإنما استوردناه
            // اليوم. ووسمُ «تصحيح بيانات» يغلب حين يقول رافعُ الملف إن الفرق
            // خطأُ سحبٍ سابق لا تعديلٌ نظاميّ وقع.
            amendedOn: row.amended_on,
            amendmentInstrument: row.amendment_instrument,
            changeKind: opts.correction
              ? 'correction'
              : row.amended_on || row.amendment_instrument
                ? 'amendment'
                : null,
            origin: 'displaced',
            importId: opts.importId ?? null,
            at: now,
          })
        );
      }
    }

    // النصّ السابق الوارد في الملف نفسه.
    //
    // بعد مسح القاعدة وإعادة الرفع أساساً جديداً لا يبقى في القاعدة نصٌّ قديم
    // يُزيحه الاستيراد، فيصير سجلّ التحديث فارغاً بينما تاريخ التعديل في
    // الملف كاملاً. فيُبذر منه: نسخةٌ واحدة لكل نصٍّ سابق، تُعرف ببصمته فلا
    // تتكرّر مهما أُعيد رفع الملف.
    if (row.text_superseded) {
      const hash = hashText(row.text_superseded);
      const seen = archivedHashes.get(row.id) ?? new Set<string>();
      archivedHashes.set(row.id, seen);
      if (!seen.has(hash)) {
        superseded++;
        seen.add(hash);
        archiveStatements.push(
          archiveVersion(env, {
            chunkId: row.id,
            lawId: row.law_id,
            articleNo: row.article_no,
            status: row.status,
            isRepealed: row.is_repealed,
            instrumentNo: row.instrument_no,
            issueDate: row.issue_date,
            issueDateHijri: row.issue_date_hijri,
            text: row.text_superseded,
            changedFields: 'text',
            amendedOn: row.amended_on,
            amendmentInstrument: row.amendment_instrument,
            // نصٌّ سابق في الملف تعديلٌ نظاميّ وقع بمرسومه، ولو جاء في دفعة
            // موسومة «تصحيح بيانات»: الوسم يصف سبب تغيّر نسختنا، لا ما جرى
            // على النظام.
            changeKind: 'amendment',
            origin: 'superseded',
            importId: opts.importId ?? null,
            at: now,
          })
        );
      }
    }
  }
  for (let i = 0; i < archiveStatements.length; i += DB_BATCH) {
    await env.DB.batch(archiveStatements.slice(i, i + DB_BATCH));
  }
  const updated = rows.filter((r) => existing.has(r.id)).length;

  for (let i = 0; i < rows.length; i += DB_BATCH) {
    const slice = rows.slice(i, i + DB_BATCH);
    await env.DB.batch(
      slice.map((r) =>
        // كلُّ قيمةٍ غائبة تُربط `null`: السطر قد يكون جُمع (`legal_staging`) قبل
        // ترقيةٍ أضافت حقلاً، فيصل بلا مفتاحه — وD1 يرفض ربط `undefined`، فيتعذّر
        // الإتمام ويُردّ الملف كلُّه لأجل حقلٍ فارغ.
        env.DB.prepare(UPSERT_SQL).bind(...[
          r.id, r.law_id, r.parent_law_id, r.doc_type, r.article_no, r.article_no_norm,
          r.article_label, r.article_title, r.book, r.chapter, r.section,
          r.status, r.is_repealed, r.law_title, r.instrument, r.instrument_no, r.authority, r.captured_at,
          r.issue_date, r.issue_date_hijri, r.effective_from, r.effective_from_hijri, r.effective_to,
          r.source_url, r.text, r.text_superseded, r.part, r.parts_total,
          r.is_duplicate, r.duplicate_of, r.duplicate_index,
          r.has_amendments, r.amendment_kind, r.amendment_kind_norm, r.amendment_applied, r.needs_review,
          r.amendment_instrument, r.amended_on, r.amendments_count, r.amendments_raw, r.amend_note,
          r.retrieval_status, r.retrieval_warning, r.text_versions, r.amendment_events,
          r.has_defect, r.defect_kind,
          r.law_status, r.law_status_raw, r.law_status_source, r.law_repealed, r.law_pending, r.law_effective_from,
          r.scheduled_repeal_from, r.kept_after_repeal, r.published_hijri, r.published_gregorian, r.instruments,
          r.is_attachment, r.attachment_of, r.has_attachment, r.text_from_attachment, r.amend_link,
          r.former_article_no, r.former_article_no_norm, r.is_annex, r.is_mukarrar,
          r.source_kind, r.source_pages, r.source_version, r.source_sha256, r.ocr_confidence,
          r.embed_text, r.text_norm, r.book_norm, r.handle_norm, r.meta_json, r.embed_hash, now, now,
        ].map((v) => v ?? null))
      )
    );
  }

  // قرارُ مراجعةٍ أسقطته الدفعة يُقيَّد في سجلّ التدقيق كما يُقيَّد قرارُ المراجع:
  // تغيّرت حالُ المراجعة، ووقع التغيير بدفعةٍ لا بيد إنسان — وسجلٌّ يرى قرارَ
  // من اعتمد ولا يرى سقوطَه يقول إن المادة معتمدة وهي في الطابور.
  const resets = rows.flatMap((r) => {
    const x = reviewed.get(r.id);
    if (!x || x.review_status === REVIEW_PENDING) return [];
    if (x.text === r.text && (x.amendments_raw ?? null) === (r.amendments_raw ?? null)) return [];
    return [{ id: r.id, law_id: r.law_id, from: x.review_status }];
  });
  for (let i = 0; i < resets.length; i += DB_BATCH) {
    await env.DB.batch(
      resets.slice(i, i + DB_BATCH).map((x) =>
        env.DB.prepare(
          `INSERT INTO legal_review_audit (id, chunk_id, law_id, field, old_value, new_value, actor_id, at, via)
           VALUES (?, ?, ?, 'review_status', ?, ?, ?, ?, 'import')`
        ).bind(uuid(), x.id, x.law_id, x.from, REVIEW_PENDING, opts.actorId ?? null, now)
      )
    );
  }

  // معرّفات الدفعة تُقيَّد جزءاً بعد جزء. الملف يُرفع مقسَّماً، فبلا هذا لا
  // تُعرف الدفعة التامّة عند الختام — ويصير حذف اليتيم حذفَ ما خرج عن نافذة
  // الخمسمئة سطر الأخيرة، وهو محوُ نظامٍ لا تنظيفُ أثر.
  if (opts.batchId) {
    const at = Date.now();
    for (let i = 0; i < rows.length; i += DB_BATCH) {
      await env.DB.batch(
        rows.slice(i, i + DB_BATCH).map((r) =>
          env.DB.prepare(
            `INSERT INTO legal_batch_ids (batch_id, chunk_id, law_id, at) VALUES (?,?,?,?)
             ON CONFLICT(batch_id, chunk_id) DO NOTHING`
          ).bind(opts.batchId, r.id, r.law_id, at)
        )
      );
    }
  }

  await markLawsWithKeptRepealed(env, rows.map((r) => r.law_id));
  // ما رصده الفحص الشهري لهذه الأنظمة وعالجه هذا الاستيراد يُغلق ويُرفع تنبيهه —
  // بشرط أن يكون السحب يوم الرصد أو بعده (`resolveOnImport`). ولا يرمي.
  await resolveOnImport(env, rows.map((r) => r.law_id).filter((x): x is string => !!x), opts.batchId ?? opts.importId ?? null);

  return { inserted: rows.length - updated, updated, archived, superseded };
}

/**
 * نظامٌ فيه موادُّ «مستبقاة بعد إلغاء النظام» نظامٌ لاغٍ — بقرار صاحب المنصة:
 * «النظام يُعتبر لاغياً، والموادُّ المستبقاة لا تُعدّ لاغية». أصلُ النظام ملغى،
 * والمستبقاةُ استثناءٌ منه.
 *
 * وملفُّ الاستيراد قد لا يرفع علمَ إلغاء النظام (`law_repealed`) — لفظُ البطاقة
 * فيه يومَ السحب «ساري» — ويرفع `kept_after_repeal` على موادّه المستبقاة. فكان
 * نظام التنفيذ (م/53) يُعرض في المنصة بلا وسم «نظام لاغٍ» وموادُّه تقول إنه أُلغي.
 * فيُرفع العلمُ هنا بعد كل كتابة، على كل نظامٍ مسّته، فلا يعود بإعادة استيراد.
 *
 * **ولا يمسّ حالَ مادة.** `effectiveSql` لا يقرأ `law_repealed` عمداً، فالمستبقاةُ
 * تبقى نافذة في البحث والاستشهاد — والعلمُ وسمُ النظام وحده.
 */
export async function markLawsWithKeptRepealed(env: Env, lawIds: (string | null)[]): Promise<void> {
  const ids = [...new Set(lawIds.filter((x): x is string => !!x))];
  for (let i = 0; i < ids.length; i += DB_BATCH) {
    await env.DB.batch(
      ids.slice(i, i + DB_BATCH).map((id) =>
        env.DB.prepare(
          `UPDATE legal_chunks SET law_repealed = 1
           WHERE law_id = ?1 AND law_repealed = 0
             AND EXISTS (SELECT 1 FROM legal_chunks k WHERE k.law_id = ?1 AND k.kept_after_repeal = 1)`
        ).bind(id)
      )
    );
  }
}

/**
 * كم دفعةً تُحفظ صورُها.
 *
 * ثلاثٌ لا أكثر: تخزينٌ بلا حدٍّ ثمنٌ بلا مقابل، ومن أراد ما هو أقدم فمصدرُه
 * النسخة الاحتياطية. والثلاث تكفي لما تُبنى له الاستعادة أصلاً — دفعةٌ رُفعت
 * وتبيّن عطبُها قبل أن تليها دفعتان.
 */
export const SNAPSHOT_KEEP = 3;

/**
 * صورةُ الصفوف قبل أن تكتب الدفعة فوقها.
 *
 * الصفُّ كاملاً نصّاً واحداً — لا أعمدةً مفكَّكة: عمودٌ لكل حقل يعني هجرةً
 * جديدة مع كل حقلٍ يُضاف إلى المخطط، وهذا ما يجعل الاستعادة تشيخ صامتةً
 * فتردّ مادةً ناقصةَ الحقول التي وُلدت بعدها.
 *
 * وما لا صورة له في الدفعة مادةٌ **أدرجتها** الدفعة — تُعرف بغياب صفِّها،
 * ولا تحتاج علامةً ثانية.
 */
async function snapshotBatch(env: Env, batchId: string, ids: string[]): Promise<number> {
  const at = Date.now();
  let taken = 0;
  for (let i = 0; i < ids.length; i += DB_BATCH) {
    const slice = ids.slice(i, i + DB_BATCH);
    const marks = slice.map(() => '?').join(',');
    const rows = await env.DB.prepare(`SELECT * FROM legal_chunks WHERE id IN (${marks})`)
      .bind(...slice)
      .all<Record<string, unknown>>();
    const found = rows.results ?? [];
    if (!found.length) continue;
    await env.DB.batch(
      found.map((r) =>
        env.DB.prepare(
          `INSERT INTO legal_snapshots (batch_id, chunk_id, law_id, row_json, at) VALUES (?,?,?,?,?)
           ON CONFLICT(batch_id, chunk_id) DO NOTHING`
        ).bind(batchId, String(r.id), (r.law_id as string) ?? null, JSON.stringify(r), at)
      )
    );
    taken += found.length;
  }
  await pruneSnapshots(env);
  return taken;
}

/**
 * يُبقي صور أحدث الدفعات ويُسقط ما قبلها.
 *
 * والترتيب بالوقت ثم بترتيب الكتابة: دفعتان في المللي ثانية نفسها — وذلك يقع
 * في الفحص وفي رفعٍ آليّ متتابع — تتساويان في `at`، فلولا `rowid` لَسقطت
 * إحداهما بالقرعة. والأحدثُ كتابةً هي الأحدث وقوعاً.
 */
async function pruneSnapshots(env: Env, keep = SNAPSHOT_KEEP): Promise<void> {
  // ودفعةٌ تُكتب الآن لا تُقلَّم صورُها أيّاً كان وقتُها: عليها وحدها يقوم ردُّها
  // إن تعذّر إتمامها. والوقت وحده لا يحميها — ثلاثُ دفعاتٍ أحدث منها، أو ساعةٌ
  // متقدّمة في غيرها، تُسقط صورَها وهي في منتصف الكتابة فلا يبقى ما يُردّ منه.
  await env.DB.prepare(
    `DELETE FROM legal_snapshots WHERE batch_id NOT IN (
       SELECT batch_id FROM legal_snapshots
       GROUP BY batch_id ORDER BY MAX(at) DESC, MAX(rowid) DESC LIMIT ?
     ) AND batch_id NOT IN (SELECT batch_id FROM legal_batches WHERE state = 'committing')`
  )
    .bind(keep)
    .run();
}

/** ملفٌّ في سجلّ الاستيراد — أجزاؤه مجموعةٌ بمعرّف دفعته. */
export interface ImportRecord {
  id: string;
  actor_id: string | null;
  filename: string | null;
  lines: number;
  inserted: number;
  updated: number;
  failed: number;
  deleted: number;
  file_sha256: string | null;
  batch_id: string | null;
  created_at: number;
  kind: string | null;
  /** كم نداءً حمل الملف. */
  parts: number;
}

/**
 * سجلّ الدفعات — الملفُّ الواحد سطرٌ واحد.
 *
 * الملف يُرفع مقسَّماً، وكلُّ جزءٍ يُقيَّد وحده. فتُجمع الأجزاء بمعرّف الدفعة:
 * خمسةُ أسطر لملفٍ قُسِّم خمساً تُقرأ خمسةَ ملفات. **و`deleted` يؤخذ مرّةً ولا
 * يُجمع** — ختام الدفعة يقيّد عددَه على كل جزءٍ منها، وجمعُه يضاعف المحذوف بعدد
 * الأجزاء. وما قُيِّد قبل معرّف الدفعة يبقى سطراً لكلّ نداء كما كان.
 */
export async function listImports(env: Env, limit = 50): Promise<ImportRecord[]> {
  const rows = await env.DB.prepare(
    `SELECT MIN(id) AS id, MIN(actor_id) AS actor_id, MIN(filename) AS filename,
            SUM(lines) AS lines, SUM(inserted) AS inserted, SUM(updated) AS updated, SUM(failed) AS failed,
            MAX(deleted) AS deleted, MAX(file_sha256) AS file_sha256, batch_id,
            MIN(created_at) AS created_at, MAX(kind) AS kind, COUNT(*) AS parts
     FROM legal_imports
     GROUP BY COALESCE(batch_id, id)
     ORDER BY MAX(created_at) DESC
     LIMIT ?`
  )
    .bind(limit)
    .all<ImportRecord>();
  return rows.results ?? [];
}

/** دفعةٌ يمكن التراجع عنها، وما تمسّه من أنظمة. */
export interface RevertableBatch {
  batch_id: string;
  filename: string | null;
  file_sha256: string | null;
  created_at: number;
  reverted_at: number | null;
  laws: { law_id: string | null; law_title: string | null; updated: number; inserted: number }[];
}

/**
 * الدفعات التي بقيت صورُها — وما مسّته كلٌّ من أنظمة.
 *
 * والعدّان مفصولان لأن أثرهما في التراجع مختلف: المحدَّث يُردّ إلى صورته،
 * والمُدرَج يُحذف. ومن يرى «٣٠٠ محدَّثة و٤ مُدرَجة» يعرف ما سيقع قبل أن يقع.
 */
export async function listRevertableBatches(env: Env): Promise<RevertableBatch[]> {
  const batches = await env.DB.prepare(
    `SELECT s.batch_id,
            MAX(i.filename) AS filename, MAX(i.file_sha256) AS file_sha256,
            MIN(s.at) AS created_at, MAX(i.reverted_at) AS reverted_at
     FROM legal_snapshots s LEFT JOIN legal_imports i ON i.batch_id = s.batch_id
     GROUP BY s.batch_id ORDER BY created_at DESC, MIN(s.rowid) DESC`
  ).all<{
    batch_id: string; filename: string | null; file_sha256: string | null;
    created_at: number; reverted_at: number | null;
  }>();

  const out: RevertableBatch[] = [];
  for (const b of batches.results ?? []) {
    const laws = await env.DB.prepare(
      `SELECT b.law_id,
              MAX(c.law_title) AS law_title,
              SUM(CASE WHEN s.chunk_id IS NOT NULL THEN 1 ELSE 0 END) AS updated,
              SUM(CASE WHEN s.chunk_id IS NULL THEN 1 ELSE 0 END) AS inserted
       FROM legal_batch_ids b
       LEFT JOIN legal_snapshots s ON s.batch_id = b.batch_id AND s.chunk_id = b.chunk_id
       LEFT JOIN legal_chunks c ON c.id = b.chunk_id
       WHERE b.batch_id = ?
       GROUP BY b.law_id ORDER BY b.law_id`
    )
      .bind(b.batch_id)
      .all<{ law_id: string | null; law_title: string | null; updated: number; inserted: number }>();
    out.push({ ...b, laws: laws.results ?? [] });
  }
  return out;
}

export interface RevertPlan {
  batch_id: string;
  law_id: string;
  /** يُردّ إلى صورته قبل الدفعة. */
  restore: string[];
  /** أدرجته الدفعة، فيُحذف بردّها. */
  remove: string[];
  /** قرارُ مراجعةٍ وقع بعد الدفعة على مادةٍ ستُردّ — يسقط معها. */
  review_lost: { id: string; review_status: string; reviewed_at: number | null }[];
}

/**
 * ما سيقع لو رُدَّت الدفعة في نطاق نظام — يُعرض قبل أن يقع.
 *
 * **والنطاق نظامٌ واحد لا الدفعة كلَّها.** «أعِد نظام العمل إلى ما كان» جملةٌ
 * تُقرأ وتُفهم ويُقدَّر أثرها، و«أعِد الدفعة» تمسّ ما لا يعلمه صاحب القرار.
 *
 * و`review_lost` يُحصى ويُعرض لأنه أخطر ما في الباب: الصورة تحمل حالَ المراجعة
 * كما كانت قبل الدفعة، فردُّها يردّ معها قراراتٍ وقعت بعدها. وذلك صحيحٌ
 * منطقاً — الصفُّ يعود إلى لحظةٍ بعينها — وخطيرٌ إن وقع صامتاً: عملُ مراجعٍ
 * يُمحى ولا يعلم أنه مُحي.
 */
export async function planRevert(env: Env, batchId: string, lawId: string): Promise<RevertPlan> {
  const rows = await env.DB.prepare(
    `SELECT b.chunk_id, s.chunk_id IS NOT NULL AS has_snapshot,
            c.review_status, c.reviewed_at
     FROM legal_batch_ids b
     LEFT JOIN legal_snapshots s ON s.batch_id = b.batch_id AND s.chunk_id = b.chunk_id
     LEFT JOIN legal_chunks c ON c.id = b.chunk_id
     WHERE b.batch_id = ? AND b.law_id = ?
     ORDER BY b.chunk_id`
  )
    .bind(batchId, lawId)
    .all<{ chunk_id: string; has_snapshot: number; review_status: string | null; reviewed_at: number | null }>();

  const batchAt = await env.DB.prepare('SELECT MIN(at) AS at FROM legal_snapshots WHERE batch_id = ?')
    .bind(batchId)
    .first<{ at: number | null }>();

  const restore: string[] = [];
  const remove: string[] = [];
  const review_lost: RevertPlan['review_lost'] = [];
  for (const r of rows.results ?? []) {
    if (r.has_snapshot) {
      restore.push(r.chunk_id);
      // قرارٌ وقع بعد الدفعة: وقتُه بعد وقت أخذ الصورة.
      if (r.reviewed_at && batchAt?.at && r.reviewed_at >= batchAt.at) {
        review_lost.push({ id: r.chunk_id, review_status: r.review_status ?? '', reviewed_at: r.reviewed_at });
      }
    } else {
      remove.push(r.chunk_id);
    }
  }
  return { batch_id: batchId, law_id: lawId, restore, remove, review_lost };
}

/**
 * يردّ نظاماً إلى ما كان عليه قبل دفعة.
 *
 * والصورة تُكتب صفّاً كاملاً لا حقولاً مختارة: كتابةُ بعض الحقول تترك مادةً
 * نصفُها من قبل الدفعة ونصفُها من بعدها — وهي حالٌ لم تقع قطّ، ولا يعرف
 * قارئُها أنها مركَّبة.
 *
 * وما أدرجته الدفعة يُحذف بنصِّه محفوظاً في سجلّ التحديث، كما يُحذف اليتيم.
 */
export async function revertLaw(
  env: Env,
  batchId: string,
  lawId: string,
  opts: { actorId?: string } = {}
): Promise<{ restored: number; removed: number }> {
  const plan = await planRevert(env, batchId, lawId);

  let restored = 0;
  for (let i = 0; i < plan.restore.length; i += DB_BATCH) {
    const slice = plan.restore.slice(i, i + DB_BATCH);
    const marks = slice.map(() => '?').join(',');
    const snaps = await env.DB.prepare(
      `SELECT chunk_id, row_json FROM legal_snapshots WHERE batch_id = ? AND chunk_id IN (${marks})`
    )
      .bind(batchId, ...slice)
      .all<{ chunk_id: string; row_json: string }>();

    const statements = [];
    for (const s of snaps.results ?? []) {
      let row: Record<string, unknown>;
      try {
        row = JSON.parse(s.row_json);
      } catch {
        continue; // صورةٌ لا تُقرأ لا تُردّ نصفَ مادة
      }
      // `seq` يبقى كما هو: عليه يقوم الفهرس اللفظي ومعرّف المتجه، وتغييرُه
      // يقطع الفهرس عن صاحبه. و`embedded_at` يُصفَّر ليُعاد بناء المتجه على
      // النصّ المستعاد — نصٌّ عاد ومتجهٌ لم يعد يطابقه أسوأ من غيابهما.
      const cols = Object.keys(row).filter((k) => k !== 'seq' && k !== 'embedded_at');
      const sets = [...cols.map((c) => `${c} = ?`), 'embedded_at = NULL'].join(', ');
      statements.push(
        env.DB.prepare(`UPDATE legal_chunks SET ${sets} WHERE id = ?`).bind(
          ...cols.map((c) => row[c] ?? null),
          s.chunk_id
        )
      );
      restored++;
    }
    if (statements.length) await env.DB.batch(statements);
  }

  // والمُدرَج يُحذف كما يُحذف اليتيم: نصُّه إلى سجلّ التحديث، ثم متجهُه معه.
  const removed = await deleteOrphans(env, plan.remove, { actorId: opts.actorId });

  // ويُقيَّد في سجلّ الدفعات أنّ هذه الدفعة رُدَّ منها شيء، فلا تُقرأ لاحقاً
  // كأنها قائمةٌ بأثرها كلِّه. والقيد على الدفعة لا على النظام — والتفصيل
  // (أيُّ نظامٍ ومتى وبأيّ يد) في سجلّ التدقيق.
  //
  // وليس قفلاً: الدفعة تحمل أنظمةً، وردُّ أحدها لا يمنع ردَّ الآخر، وصورُها
  // باقيةٌ حتى يُقلّمها ما بعدها.
  if (restored || removed) {
    await env.DB.prepare('UPDATE legal_imports SET reverted_at = ?, reverted_by = ? WHERE batch_id = ?')
      .bind(Date.now(), opts.actorId ?? null, batchId)
      .run();
    // وما أغلقته الدفعة من بنود الفحص الشهري لهذا النظام يُفتح ثانيةً بتنبيهاته.
    await reopenForBatch(env, batchId, lawId);
  }

  return { restored, removed };
}

/** مادةٌ في القاعدة غابت عن دفعةٍ تامّة تحمل نظامها. */
export interface OrphanChunk {
  id: string;
  law_id: string | null;
  article_no: string | null;
  law_title: string | null;
  review_status: string;
  was_edited: boolean;
}

/**
 * أيتام الدفعة: ما بقي في القاعدة من أنظمةٍ حملتها الدفعة ولم ترد فيها.
 *
 * **والحصر على أنظمة الدفعة وحدها.** `upsert` تُحدّث وتُضيف ولا تحذف ما اختفى،
 * فمادةٌ أُسقطت من المصدر تبقى في النتائج إلى الأبد. لكنّ القياس يكون على ما
 * وردت الدفعة به: نظامٌ لم تحمله لا يُقاس عليه شيء، وإلا محا رفعُ نظامٍ واحد
 * كلَّ ما عداه.
 */
export async function listBatchOrphans(env: Env, batchId: string): Promise<OrphanChunk[]> {
  const rows = await env.DB.prepare(
    `SELECT c.id, c.law_id, c.article_no, c.law_title, c.review_status,
            c.text_original_import IS NOT NULL AS was_edited
     FROM legal_chunks c
     WHERE c.law_id IN (SELECT DISTINCT law_id FROM legal_batch_ids WHERE batch_id = ? AND law_id IS NOT NULL)
       AND c.id NOT IN (SELECT chunk_id FROM legal_batch_ids WHERE batch_id = ?)
     ORDER BY c.law_id, c.seq`
  )
    .bind(batchId, batchId)
    .all<{
      id: string; law_id: string | null; article_no: string | null;
      law_title: string | null; review_status: string; was_edited: number;
    }>();

  return (rows.results ?? []).map((r) => ({
    id: r.id,
    law_id: r.law_id,
    article_no: r.article_no,
    law_title: r.law_title,
    review_status: r.review_status,
    was_edited: r.was_edited === 1,
  }));
}

/**
 * يحذف أيتام الدفعة — السجلّ ومتجهه معاً.
 *
 * ولا يُمحى نصُّها: يدخل `legal_chunk_versions` بوسم «حُذفت من المصدر» قبل
 * الحذف. فمن استشهد بها أمسِ يجد أثرها اليوم، ومن أراد ردَّها وجد نصَّها.
 */
export async function deleteOrphans(
  env: Env,
  ids: string[],
  opts: { importId?: string; actorId?: string } = {}
): Promise<number> {
  if (!ids.length) return 0;
  const existing = await fetchExisting(env, ids);
  const now = Date.now();
  let deleted = 0;

  for (let i = 0; i < ids.length; i += DB_BATCH) {
    const slice = ids.slice(i, i + DB_BATCH);
    const statements = [];
    for (const id of slice) {
      const old = existing.get(id);
      if (!old) continue;
      statements.push(
        archiveVersion(env, {
          chunkId: old.id,
          lawId: old.law_id,
          articleNo: old.article_no,
          status: old.status,
          isRepealed: old.is_repealed,
          instrumentNo: old.instrument_no,
          issueDate: old.issue_date,
          issueDateHijri: old.issue_date_hijri,
          text: old.text,
          changedFields: 'deleted',
          importId: opts.importId ?? null,
          amendedOn: null,
          amendmentInstrument: null,
          changeKind: 'deleted',
          origin: 'deleted',
          at: now,
        })
      );
      statements.push(env.DB.prepare('DELETE FROM legal_chunks WHERE id = ?').bind(id));
      deleted++;
    }
    if (statements.length) await env.DB.batch(statements);
    // ومتجهاتها معها: سجلٌّ حُذف ومتجهُه باقٍ يُرجع نتيجةً لا صفَّ لها.
    if (env.VECTORIZE) {
      const seqs = slice.map((id) => existing.get(id)?.seq).filter((n): n is number => typeof n === 'number');
      if (seqs.length) await deleteVectors(env, seqs.map(vectorId), 'deleted');
    }
  }
  return deleted;
}

// ── الدفعة تُكتب كاملةً أو لا تُكتب (§4-٦، §8) ──
//
// الأجزاء تُجمع في `legal_staging` حتى يكتمل الملف، فلا يمسّ القاعدةَ منها شيء
// والرفعُ جارٍ — وانقطاعُه لا يترك أثراً. ثم يُكتب الملف نظاماً نظاماً بمسار
// الاستيراد نفسه (`upsertLegalChunks`)، وكلُّ نظامٍ مجمَّدٌ وهو يُكتب: لا يراه
// الاسترجاع حتى يعود كاملاً (`UNLOCKED_SQL`). وإن تعذّر الإتمام رُدَّ ما كُتب من
// صوره، فالقاعدة إمّا على ما كانت أو على ما في الملف كلِّه.
//
// ولماذا لا معاملةٌ واحدة؟ D1 يكتب في دفعاتٍ صغيرة (`DB_BATCH`)، ونظامٌ واحد قد
// يتجاوزها بمراحل. فالذرّية هنا من التصميم لا من المعاملة: الجمعُ قبل الكتابة،
// والتجميدُ أثناءها، والردُّ عند تعذّرها.

/** كم سطراً يُكتب في النداء الواحد عند الإتمام — كجزء الرفع نفسه. */
export const COMMIT_SLICE = 500;
/** دفعةٌ تُكتب وسكتت هذا القدر متروكة: تُردّ ويُفكّ تجميد أنظمتها. */
export const BATCH_STALE_MS = 15 * 60 * 1000;
/** وما جُمع ولم تبدأ كتابتُه يسقط بعد يوم. */
export const STAGING_TTL_MS = 24 * 60 * 60 * 1000;
/**
 * كم صورةً تُردّ في النداء الواحد. النداء لا يتجاوز ألفَ استعلامٍ لـ D1، والصفحةُ
 * ثلاثةُ استعلامات لكل `DB_BATCH` صورة — فأربعة آلاف نحو خمسمئة استعلام، ومعها
 * تجميدُ الأنظمة وحذفُ المُدرَج وختامُ الدفعة دون السقف بهامشٍ واسع.
 */
export const ROLLBACK_BUDGET = 4000;
/** وما يُردّ من المتروك في مسار الرفع والإتمام قبل عمله — النداء نفسه يكتب بعده. */
export const ROUTE_ROLLBACK_BUDGET = 1000;
/** أعمدة الصفّ المستعاد في العبارة الواحدة — دون سقف المعاملات المربوطة في D1 (مئة). */
const RESTORE_COLS = 60;

/** جملُ المسار كما سُجّلت في `naf-terms.md` تحت «ختامُ دفعة المواد». */
export const BATCH_MESSAGES = {
  missing: 'انقطع رفع الملف قبل اكتماله، ولم يُكتب منه شيء — أعد رفعه',
  locked: 'نظامٌ في هذا الملف قيد الاستيراد في دفعةٍ أخرى — أعد رفعه بعد انتهائها',
  skipped: 'لم يُعرض حذف ما غاب عن الملف: تُخطّيت منه أسطر، والغائب قد يكون ما تُخطّي',
  rolledBack: 'تعذّر إتمام الاستيراد، وأُعيدت أنظمة الملف إلى ما كانت عليه — أعد رفعه',
} as const;

export type BatchErrorCode = 'missing' | 'locked' | 'skipped';

/** رفضٌ معلومُ السبب قبل أن يُكتب شيء — أو في أثناء الكتابة، فيُردّ ما كُتب. */
export class BatchError extends Error {
  constructor(
    public code: BatchErrorCode,
    message: string
  ) {
    super(message);
  }
}

export interface BatchRow {
  batch_id: string;
  import_id: string | null;
  filename: string | null;
  file_sha256: string | null;
  actor_id: string | null;
  kind: string;
  partial: number;
  state: 'staging' | 'committing' | 'committed' | 'rolled_back' | 'abandoned';
  prune: number;
  lines: number;
  failed: number;
  inserted: number;
  updated: number;
  archived: number;
  superseded: number;
  deleted: number;
  created_at: number;
  updated_at: number;
  commit_started_at: number | null;
  committed_at: number | null;
  error: string | null;
  /** آخرُ صورةٍ رُدّت إن بدأ ردُّ الدفعة — NULL: لم يبدأ (`0047`). */
  rollback_after?: number | null;
}

export async function getBatch(env: Env, batchId: string): Promise<BatchRow | null> {
  return env.DB.prepare('SELECT * FROM legal_batches WHERE batch_id = ?').bind(batchId).first<BatchRow>();
}

/**
 * يجمع جزءاً من الملف جانباً — ولا يمسّ القاعدة.
 *
 * الفحص وقع قبله (`parseJsonl`)، فما يُجمع مُعدٌّ للكتابة كما هو. ودفعةٌ بدأت
 * كتابتُها لا يُضاف إليها: ما يصل بعد ذلك ليس من الملف الذي فُحص.
 */
export async function stageChunks(
  env: Env,
  batchId: string,
  rows: PreparedChunk[],
  meta: {
    filename?: string | null;
    sha256?: string | null;
    actorId?: string | null;
    correction?: boolean;
    partial?: boolean;
    lines: number;
    failed: number;
  }
): Promise<{ staged: number }> {
  const now = Date.now();
  const batch = await getBatch(env, batchId);
  if (batch && batch.state !== 'staging') throw new BatchError('missing', BATCH_MESSAGES.missing);
  if (!batch) {
    await env.DB.prepare(
      `INSERT INTO legal_batches (batch_id, filename, file_sha256, actor_id, kind, partial, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'staging', ?, ?)
       ON CONFLICT(batch_id) DO NOTHING`
    )
      .bind(
        batchId, meta.filename ?? null, meta.sha256 ?? null, meta.actorId ?? null,
        meta.correction ? 'correction' : 'import', meta.partial ? 1 : 0, now, now
      )
      .run();
  }

  // ترتيبُ السطر في الملف: الأجزاء تصل متتابعة، فما بعد آخر ما جُمع.
  const offset =
    (
      await env.DB.prepare('SELECT COALESCE(MAX(seq), -1) + 1 AS n FROM legal_staging WHERE batch_id = ?')
        .bind(batchId)
        .first<{ n: number }>()
    )?.n ?? 0;
  for (let i = 0; i < rows.length; i += DB_BATCH) {
    const slice = rows.slice(i, i + DB_BATCH);
    await env.DB.batch(
      slice.map((r, j) =>
        env.DB.prepare(
          `INSERT INTO legal_staging (batch_id, seq, id, law_id, row_json) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(batch_id, id) DO UPDATE SET
             seq = excluded.seq, law_id = excluded.law_id, row_json = excluded.row_json`
        ).bind(batchId, offset + i + j, r.id, r.law_id, JSON.stringify(r))
      )
    );
  }

  await env.DB.prepare(
    `UPDATE legal_batches SET lines = lines + ?, failed = failed + ?, updated_at = ?
     WHERE batch_id = ? AND state = 'staging'`
  )
    .bind(meta.lines, meta.failed, now, batchId)
    .run();
  return { staged: rows.length };
}

/** مادةٌ ليست في الملف — لا فيما كُتب منه ولا فيما ينتظر. معاملان: الدفعة مرّتين. */
const NOT_IN_FILE_SQL = `c.id NOT IN (SELECT chunk_id FROM legal_batch_ids WHERE batch_id = ?)
       AND c.id NOT IN (SELECT id FROM legal_staging WHERE batch_id = ?)`;

/** ما في القاعدة من أنظمة الملف ولم يرد فيه — أربعة معاملات: الدفعة أربع مرّات. */
const BATCH_ORPHANS_SQL = `FROM legal_chunks c
     WHERE c.law_id IN (SELECT law_id FROM legal_staging WHERE batch_id = ? AND law_id IS NOT NULL
                        UNION SELECT law_id FROM legal_batch_ids WHERE batch_id = ? AND law_id IS NOT NULL)
       AND ${NOT_IN_FILE_SQL}`;

/** ما سيقع إن كُتبت الدفعة — يُعرض قبل الكتابة، ومنه سؤالُ الحذف. */
export interface CommitPlan {
  batch_id: string;
  state: BatchRow['state'];
  staged: number;
  laws: number;
  /** أسطرٌ تُخطّيت عند الرفع — ولا حذفَ معها لما غاب. */
  failed: number;
  /** ما في القاعدة من أنظمة الملف ولم يرد فيه. */
  orphans: number;
  /** أنظمةٌ في الملف تكتبها الآن دفعةٌ أخرى. */
  locked: string[];
}

export async function planCommit(env: Env, batchId: string): Promise<CommitPlan | null> {
  const batch = await getBatch(env, batchId);
  if (!batch) return null;
  const staged = await env.DB.prepare(
    'SELECT COUNT(*) AS n, COUNT(DISTINCT law_id) AS laws FROM legal_staging WHERE batch_id = ?'
  )
    .bind(batchId)
    .first<{ n: number; laws: number }>();
  // الغائبُ عن الملف كلِّه لا عن نظامه وحده: مادةٌ انتقلت إلى نظامٍ آخر في الملف
  // حاضرةٌ فيه، وحذفُها مع نظامها القديم ثم إدراجُها مع الجديد يبدّل معرّفَ متجهها.
  // والملفُّ ما كُتب منه (`legal_batch_ids`) وما لم يُكتب بعد (`legal_staging`).
  const orphans = await env.DB.prepare(`SELECT COUNT(*) AS n ${BATCH_ORPHANS_SQL}`)
    .bind(batchId, batchId, batchId, batchId)
    .first<{ n: number }>();
  const locked = await env.DB.prepare(
    `SELECT law_id FROM legal_law_locks
     WHERE batch_id <> ? AND law_id IN (SELECT DISTINCT law_id FROM legal_staging WHERE batch_id = ?)`
  )
    .bind(batchId, batchId)
    .all<{ law_id: string }>();
  return {
    batch_id: batchId,
    state: batch.state,
    staged: staged?.n ?? 0,
    laws: staged?.laws ?? 0,
    failed: batch.failed,
    orphans: orphans?.n ?? 0,
    locked: (locked.results ?? []).map((r) => r.law_id),
  };
}

/** كم سطراً مجموعاً يُقارَن في النداء الواحد — كخطوة الكتابة نفسها. */
export const DIFF_SLICE = COMMIT_SLICE;

/**
 * خطوةٌ من المقارنة على ما جُمع — والمقارنةُ كلُّها مجموعُ خطواتها.
 *
 * كانت المقارنة تقرأ الملف كاملاً في طلبٍ واحد، فملفٌّ يتجاوز حدَّ جسم الطلب في
 * Cloudflare أو ذاكرةَ الـWorker لا يصل أبداً، والشاشة تنتظر ردّاً لا يأتي.
 * والملف مجموعٌ في `legal_staging` قبل الكتابة على أجزاء صغيرة، فتُقابَل أسطره
 * بالقاعدة من هناك: `DIFF_SLICE` سطراً في كل نداء، بترتيبها في الملف.
 *
 * والغائبُ يُقال في الخطوة الأخيرة وحدها: يُقاس على الملف كلِّه لا على شريحة.
 * و`room` كم تغييراً يُفصَّل بعد — المُرسِل يجمع حتى سقف التقرير ثم يكفّ.
 */
export interface StagedDiffStep {
  /** أسطرٌ قوبلت في هذه الخطوة. */
  rows: number;
  added: number;
  changed: number;
  unchanged: number;
  changes: ChunkChange[];
  /** آخر `seq` قوبل — منه تبدأ الخطوة التالية. */
  after: number;
  /** ما بقي بعده. */
  remaining: number;
  done: boolean;
  /** في الخطوة الأخيرة وحدها. */
  missing?: number;
  missing_ids?: string[];
  law_ids?: string[];
}

export async function diffStaged(
  env: Env,
  batchId: string,
  opts: { after?: number; room?: number; limit?: number } = {}
): Promise<StagedDiffStep> {
  const batch = await getBatch(env, batchId);
  // المقارنة قبل الكتابة: دفعةٌ بدأت كتابتُها أو رُدّت لا يُقارَن ما فيها.
  if (!batch || batch.state !== 'staging') throw new BatchError('missing', BATCH_MESSAGES.missing);
  const after = opts.after ?? -1;
  const room = Math.max(0, Math.min(opts.room ?? MAX_REPORTED_CHANGES, MAX_REPORTED_CHANGES));
  const limit = Math.max(1, opts.limit ?? DIFF_SLICE);

  const staged = await env.DB.prepare(
    'SELECT seq, row_json FROM legal_staging WHERE batch_id = ? AND seq > ? ORDER BY seq LIMIT ?'
  )
    .bind(batchId, after, limit)
    .all<{ seq: number; row_json: string }>();
  const slice = staged.results ?? [];
  const { added, changed, unchanged, changes } = slice.length
    ? await compareRows(env, slice.map((r) => JSON.parse(r.row_json) as PreparedChunk), room)
    : { added: 0, changed: 0, unchanged: 0, changes: [] };
  const last = slice.length ? slice[slice.length - 1].seq : after;
  const remaining =
    (
      await env.DB.prepare('SELECT COUNT(*) AS n FROM legal_staging WHERE batch_id = ? AND seq > ?')
        .bind(batchId, last)
        .first<{ n: number }>()
    )?.n ?? 0;

  const step: StagedDiffStep = { rows: slice.length, added, changed, unchanged, changes, after: last, remaining, done: remaining === 0 };
  if (!step.done) return step;

  // الغائبُ عن الملف كلِّه — بالشرط نفسه الذي يُسأل به عن الحذف (`planCommit`).
  const missing =
    (
      await env.DB.prepare(`SELECT COUNT(*) AS n ${BATCH_ORPHANS_SQL}`)
        .bind(batchId, batchId, batchId, batchId)
        .first<{ n: number }>()
    )?.n ?? 0;
  const missingIds = await env.DB.prepare(`SELECT c.id ${BATCH_ORPHANS_SQL} ORDER BY c.id LIMIT ?`)
    .bind(batchId, batchId, batchId, batchId, MAX_REPORTED_MISSING)
    .all<{ id: string }>();
  const lawIds = await env.DB.prepare(
    'SELECT DISTINCT law_id FROM legal_staging WHERE batch_id = ? AND law_id IS NOT NULL ORDER BY law_id'
  )
    .bind(batchId)
    .all<{ law_id: string }>();
  return {
    ...step,
    missing,
    missing_ids: (missingIds.results ?? []).map((r) => r.id),
    law_ids: (lawIds.results ?? []).map((r) => r.law_id),
  };
}

/** أين بلغت الكتابة — وما أثرُها حتى الآن. */
export interface CommitProgress {
  done: boolean;
  remaining: number;
  inserted: number;
  updated: number;
  archived: number;
  superseded: number;
  deleted: number;
  import_id: string | null;
}

function progressOf(b: BatchRow, remaining: number): CommitProgress {
  return {
    done: b.state === 'committed',
    remaining,
    inserted: b.inserted,
    updated: b.updated,
    archived: b.archived,
    superseded: b.superseded,
    deleted: b.deleted,
    import_id: b.import_id,
  };
}

/** يجمّد نظاماً للدفعة — ويرفض إن كان مجمَّداً لغيرها. */
async function lockLaw(env: Env, lawId: string, batchId: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO legal_law_locks (law_id, batch_id, since) VALUES (?, ?, ?) ON CONFLICT(law_id) DO NOTHING`
  )
    .bind(lawId, batchId, Date.now())
    .run();
  const holder = await env.DB.prepare('SELECT batch_id FROM legal_law_locks WHERE law_id = ?')
    .bind(lawId)
    .first<{ batch_id: string }>();
  if (holder?.batch_id !== batchId) throw new BatchError('locked', BATCH_MESSAGES.locked);
}

async function unlockLaw(env: Env, lawId: string, batchId: string): Promise<void> {
  await env.DB.prepare('DELETE FROM legal_law_locks WHERE law_id = ? AND batch_id = ?').bind(lawId, batchId).run();
}

/**
 * يحذف ما غاب عن الملف من نظامٍ كُتب — ونظامُه ما زال مجمَّداً.
 *
 * وصورتُه قبل ذهابه: إن رُدَّت الدفعة عاد من صورته كما كان.
 */
async function pruneLaw(env: Env, batchId: string, lawId: string, importId: string): Promise<number> {
  const found = await env.DB.prepare(`SELECT c.id FROM legal_chunks c WHERE c.law_id = ? AND ${NOT_IN_FILE_SQL}`)
    .bind(lawId, batchId, batchId)
    .all<{ id: string }>();
  const ids = (found.results ?? []).map((r) => r.id);
  if (!ids.length) return 0;
  await snapshotBatch(env, batchId, ids);
  return deleteOrphans(env, ids, { importId });
}

/**
 * خطوةٌ من كتابة الدفعة — نظاماً نظاماً، بترتيب ورودها في الملف.
 *
 * النظامُ يُجمَّد قبل أن يُكتب منه سطر، ويُفكّ حين يُكتب آخرُ سطوره ويُحذف ما
 * غاب منه. ونظامٌ أطول من خطوةٍ يبقى مجمَّداً بين النداءين — لا يُقرأ نصفُه.
 * ويُرمى ما يُرمى، ومن استدعاها يردّ الدفعة (`rollbackBatch`).
 */
export async function commitStep(
  env: Env,
  batchId: string,
  opts: { prune?: boolean; actorId?: string; budget?: number } = {}
): Promise<CommitProgress> {
  let batch = await getBatch(env, batchId);
  if (!batch) throw new BatchError('missing', BATCH_MESSAGES.missing);
  if (batch.state === 'committed') return progressOf(batch, 0);
  if (batch.state !== 'staging' && batch.state !== 'committing') {
    throw new BatchError('missing', BATCH_MESSAGES.missing);
  }
  // دفعةٌ بدأ ردُّها لا تُكمَل كتابتها: الردُّ يمضي من موضعه حتى يتمّ.
  if (batch.rollback_after != null) throw new BatchError('missing', BATCH_MESSAGES.missing);

  if (batch.state === 'staging') {
    // الحذف لا يُعرض على ملفٍّ تُخطّيت منه أسطر، ولا يُكتب نظامٌ تكتبه دفعةٌ أخرى.
    if (opts.prune && batch.failed > 0) throw new BatchError('skipped', BATCH_MESSAGES.skipped);
    const plan = await planCommit(env, batchId);
    if (plan?.locked.length) throw new BatchError('locked', BATCH_MESSAGES.locked);
    const now = Date.now();
    await env.DB.prepare(
      `UPDATE legal_batches SET state = 'committing', import_id = ?, prune = ?, commit_started_at = ?, updated_at = ?
       WHERE batch_id = ? AND state = 'staging'`
    )
      .bind(uuid(), opts.prune ? 1 : 0, now, now, batchId)
      .run();
    batch = await getBatch(env, batchId);
    if (batch?.state !== 'committing') throw new BatchError('missing', BATCH_MESSAGES.missing);
  }

  const importId = batch.import_id as string;
  let budget = Math.max(1, opts.budget ?? COMMIT_SLICE);
  while (budget > 0) {
    const next = await env.DB.prepare(
      `SELECT law_id, MIN(seq) AS first FROM legal_staging WHERE batch_id = ?
       GROUP BY law_id ORDER BY first LIMIT 1`
    )
      .bind(batchId)
      .first<{ law_id: string | null; first: number }>();
    if (!next) break;
    const lawId = next.law_id;
    if (lawId !== null) await lockLaw(env, lawId, batchId);

    const staged = await env.DB.prepare(
      `SELECT id, row_json FROM legal_staging WHERE batch_id = ? AND law_id IS ?
       ORDER BY seq LIMIT ?`
    )
      .bind(batchId, lawId, budget)
      .all<{ id: string; row_json: string }>();
    const rows = (staged.results ?? []).map((r) => JSON.parse(r.row_json) as PreparedChunk);
    if (!rows.length) break;

    const written = await upsertLegalChunks(env, rows, {
      importId,
      correction: batch.kind === 'correction',
      batchId,
      actorId: opts.actorId ?? batch.actor_id ?? undefined,
    });
    // ما كُتب يُسقط ممّا جُمع — قيدُه الآن في `legal_batch_ids`.
    for (let i = 0; i < rows.length; i += DB_BATCH) {
      const slice = rows.slice(i, i + DB_BATCH);
      await env.DB.batch(
        slice.map((r) => env.DB.prepare('DELETE FROM legal_staging WHERE batch_id = ? AND id = ?').bind(batchId, r.id))
      );
    }
    budget -= rows.length;

    // آخرُ سطور النظام كُتب: يُحذف ما غاب منه ثم يُفكّ — ونظامٌ بلا معرّف لا يُجمَّد
    // ولا يُقاس غائبُه، كما في ختام الدفعة المباشرة.
    let deleted = 0;
    const left = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM legal_staging WHERE batch_id = ? AND law_id IS ?'
    )
      .bind(batchId, lawId)
      .first<{ n: number }>();
    if (!left?.n && lawId !== null) {
      if (batch.prune) deleted = await pruneLaw(env, batchId, lawId, importId);
      await unlockLaw(env, lawId, batchId);
    }

    await env.DB.prepare(
      `UPDATE legal_batches SET inserted = inserted + ?, updated = updated + ?, archived = archived + ?,
         superseded = superseded + ?, deleted = deleted + ?, updated_at = ?
       WHERE batch_id = ?`
    )
      .bind(written.inserted, written.updated, written.archived, written.superseded, deleted, Date.now(), batchId)
      .run();
  }

  const remaining =
    (
      await env.DB.prepare('SELECT COUNT(*) AS n FROM legal_staging WHERE batch_id = ?')
        .bind(batchId)
        .first<{ n: number }>()
    )?.n ?? 0;
  batch = (await getBatch(env, batchId)) as BatchRow;
  if (remaining > 0) return progressOf(batch, remaining);

  // الختام في معاملةٍ واحدة: قيدُ سجلّ الدفعات وحالُها وإسقاطُ ما جُمع وفكُّ ما بقي.
  // ونداءٌ يُعاد بعده يجد الدفعة «معتمدة» فلا يكتب شيئاً.
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO legal_imports (id, actor_id, filename, lines, inserted, updated, failed, report_json, created_at,
                                  kind, file_sha256, batch_id, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`
    ).bind(
      importId, batch.actor_id, batch.filename, batch.lines, batch.inserted, batch.updated, batch.failed,
      JSON.stringify({
        mode: batch.partial ? 'partial' : 'strict', kind: batch.kind, staged: true,
        inserted: batch.inserted, updated: batch.updated, archived: batch.archived,
        superseded: batch.superseded, deleted: batch.deleted, failed: batch.failed,
      }),
      now, batch.kind, batch.file_sha256, batchId, batch.deleted
    ),
    env.DB.prepare(
      `UPDATE legal_batches SET state = 'committed', committed_at = ?, updated_at = ? WHERE batch_id = ?`
    ).bind(now, now, batchId),
    env.DB.prepare('DELETE FROM legal_staging WHERE batch_id = ?').bind(batchId),
    env.DB.prepare('DELETE FROM legal_law_locks WHERE batch_id = ?').bind(batchId),
  ]);
  return progressOf({ ...batch, state: 'committed' }, 0);
}

/**
 * عبارات إعادة صفٍّ من صورته — والأعمدة أجزاءً دون سقف المعاملات المربوطة.
 *
 * صفٌّ قائم يُحدَّث إلا `seq` (عليه يقوم الفهرس اللفظي ومعرّف المتجه)، وصفٌّ ذهب
 * يُدرَج بـ`seq` نفسه فيعود إلى موضعه. و`embedded_at` يُصفَّر ليُبنى متجهُه على
 * النصّ المستعاد.
 */
function restoreStatements(env: Env, row: Record<string, unknown>, exists: boolean) {
  const cols = Object.keys(row).filter((k) => k !== 'id' && k !== 'embedded_at' && (!exists || k !== 'seq'));
  const statements = [];
  for (let i = 0; i < cols.length; i += RESTORE_COLS) {
    const part = cols.slice(i, i + RESTORE_COLS);
    if (!exists && i === 0) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO legal_chunks (id, ${part.join(', ')}) VALUES (?, ${part.map(() => '?').join(', ')})`
        ).bind(row.id, ...part.map((c) => row[c] ?? null))
      );
    } else {
      const sets = part.map((c) => `${c} = ?`).join(', ');
      statements.push(
        env.DB.prepare(`UPDATE legal_chunks SET ${sets}${i === 0 ? ', embedded_at = NULL' : ''} WHERE id = ?`).bind(
          ...part.map((c) => row[c] ?? null),
          row.id
        )
      );
    }
  }
  return statements;
}

/**
 * يردّ دفعةً لم تتمّ — كأنها لم تُكتب — على أجزاءٍ إن طالت.
 *
 * ما كتبته فوق قائمٍ يعود من صورته، وما حذفته من الغائب يعود من صورته، وما
 * أدرجته يُحذف بلا أثرٍ في سجلّ التحديث — لم يقع ما يُؤرَّخ له. وكلُّ نظامٍ
 * مجمَّدٌ وهو يُردّ، فلا يُقرأ نصفُ ردّ.
 *
 * والنداء الواحد يردّ `budget` صورةً على الأكثر، ويحفظ موضعه في
 * `rollback_after`، ويعود `done: false` إن بقي شيء — فيكمله النداء التالي من
 * موضعه: الإلغاء يُنادى حتى يتمّ، والمؤقّت يكمل ما تُرك. وكان يردّ الدفعة كلَّها
 * في نداءٍ واحد فيتجاوز سقف الاستعلامات في ملفٍّ كبير، فيتعذّر عند الموضع نفسه
 * في كل محاولة. وكلُّ خطوةٍ تُعاد بلا أثرٍ ثانٍ، وآثارُ الدفعة لا تُمحى إلا في آخره.
 */
export async function rollbackBatch(
  env: Env,
  batchId: string,
  reason?: string,
  opts: { budget?: number } = {}
): Promise<{ restored: number; removed: number; done: boolean }> {
  const batch = await getBatch(env, batchId);
  if (!batch || batch.state === 'committed' || batch.state === 'rolled_back') return { restored: 0, removed: 0, done: true };
  const now = Date.now();
  if (batch.state !== 'committing') {
    // جُمع ولم يُكتب منه شيء: يُسقط ما جُمع وحده.
    await env.DB.batch([
      env.DB.prepare('DELETE FROM legal_staging WHERE batch_id = ?').bind(batchId),
      env.DB.prepare(`UPDATE legal_batches SET state = 'abandoned', error = ?, updated_at = ? WHERE batch_id = ?`).bind(
        reason ?? null, now, batchId
      ),
    ]);
    return { restored: 0, removed: 0, done: true };
  }
  let budget = Math.max(1, opts.budget ?? ROLLBACK_BUDGET);

  // أوّلَ الردّ: الأنظمة التي مسّتها تُجمَّد كلُّها قبل أن يُردّ منها سطر — في
  // دفعاتٍ لا عبارةً عبارة، فملفٌّ بخمسمئة نظام لا يستنفد سقف الاستعلامات بالتجميد.
  // ثم يُكتب الموضع، فما بعده إكمالٌ لا بدءٌ جديد، والسببُ الأول هو المحفوظ.
  let after: number | null = batch.rollback_after ?? null;
  if (after == null) {
    const laws = await env.DB.prepare(
      `SELECT law_id FROM legal_batch_ids WHERE batch_id = ? AND law_id IS NOT NULL
       UNION SELECT law_id FROM legal_snapshots WHERE batch_id = ? AND law_id IS NOT NULL
       UNION SELECT law_id FROM legal_law_locks WHERE batch_id = ?`
    )
      .bind(batchId, batchId, batchId)
      .all<{ law_id: string }>();
    const lawIds = (laws.results ?? []).map((l) => l.law_id);
    for (let i = 0; i < lawIds.length; i += DB_BATCH) {
      await env.DB.batch(
        lawIds.slice(i, i + DB_BATCH).map((lawId) =>
          env.DB.prepare(
            `INSERT INTO legal_law_locks (law_id, batch_id, since) VALUES (?, ?, ?)
             ON CONFLICT(law_id) DO UPDATE SET batch_id = excluded.batch_id, since = excluded.since`
          ).bind(lawId, batchId, now)
        )
      );
    }
    after = 0;
    await env.DB.prepare('UPDATE legal_batches SET rollback_after = 0, error = ?, updated_at = ? WHERE batch_id = ?')
      .bind(reason ?? null, now, batchId)
      .run();
  }

  // ١) ما كان قائماً قبلها يعود — كتبت فوقه أو حذفته. والموضع يتقدّم مع آخر
  //    عبارات الصفحة في معاملتها، فانقطاعٌ في وسطها يُعيدها كلَّها ولا يتخطّاها.
  let restored = 0;
  for (;;) {
    if (budget <= 0) return { restored, removed: 0, done: false };
    const page = await env.DB.prepare(
      `SELECT rowid AS r, chunk_id, row_json FROM legal_snapshots WHERE batch_id = ? AND rowid > ?
       ORDER BY rowid LIMIT ?`
    )
      .bind(batchId, after, Math.min(DB_BATCH, budget))
      .all<{ r: number; chunk_id: string; row_json: string }>();
    const snaps: { r: number; chunk_id: string; row_json: string }[] = page.results ?? [];
    if (!snaps.length) break;
    const last: number = snaps[snaps.length - 1].r;
    const marks = snaps.map(() => '?').join(',');
    const present = await env.DB.prepare(`SELECT id FROM legal_chunks WHERE id IN (${marks})`)
      .bind(...snaps.map((s) => s.chunk_id))
      .all<{ id: string }>();
    const exists = new Set((present.results ?? []).map((p) => p.id));
    let pending: ReturnType<typeof restoreStatements> = [];
    for (const s of snaps) {
      let row: Record<string, unknown>;
      try {
        row = JSON.parse(s.row_json);
      } catch {
        continue; // صورةٌ لا تُقرأ لا تُردّ نصفَ مادة
      }
      const statements = restoreStatements(env, row, exists.has(s.chunk_id));
      // عباراتُ الصفّ الواحد في معاملةٍ واحدة: لا يُردّ نصفُ صفّ.
      if (pending.length + statements.length > DB_BATCH) {
        await env.DB.batch(pending);
        pending = [];
      }
      pending.push(...statements);
      restored++;
    }
    pending.push(
      env.DB.prepare('UPDATE legal_batches SET rollback_after = ?, updated_at = ? WHERE batch_id = ?').bind(
        last, Date.now(), batchId
      )
    );
    await env.DB.batch(pending);
    after = last;
    budget -= snaps.length;
  }

  // ٢) ما أدرجته يُحذف: معرّفاتُ الملف بلا صورة — قيدُها في `legal_batch_ids`، أو
  //    إدراجُها بعد بدء الكتابة إن فاتها القيد. والمحذوفُ يخرج من الاستعلام نفسه،
  //    فما بقي منه يُقرأ في النداء التالي بلا موضع.
  const inserted = await env.DB.prepare(
    `SELECT c.id, c.seq FROM legal_chunks c
     WHERE NOT EXISTS (SELECT 1 FROM legal_snapshots s WHERE s.batch_id = ? AND s.chunk_id = c.id)
       AND (c.id IN (SELECT chunk_id FROM legal_batch_ids WHERE batch_id = ?)
            OR (c.id IN (SELECT id FROM legal_staging WHERE batch_id = ?) AND c.imported_at >= ?))
     LIMIT ?`
  )
    .bind(batchId, batchId, batchId, batch.commit_started_at ?? now, Math.max(1, budget) + 1)
    .all<{ id: string; seq: number }>();
  const found = inserted.results ?? [];
  const removedRows = found.slice(0, Math.max(1, budget));
  for (let i = 0; i < removedRows.length; i += DB_BATCH) {
    const slice = removedRows.slice(i, i + DB_BATCH);
    await env.DB.batch(slice.map((r) => env.DB.prepare('DELETE FROM legal_chunks WHERE id = ?').bind(r.id)));
    await deleteVectors(env, slice.map((r) => vectorId(r.seq)), 'rollback');
  }
  if (found.length > removedRows.length) {
    await env.DB.prepare('UPDATE legal_batches SET updated_at = ? WHERE batch_id = ?').bind(Date.now(), batchId).run();
    return { restored, removed: removedRows.length, done: false };
  }

  // ٣) آثارُها تُمحى أخيراً — ما أرّخته في سجلّ التحديث، وقيودُها، وما جُمع — ثم يُفكّ
  //    التجميد في المعاملة نفسها. والسببُ ما كُتب أوّلَ الردّ، لا سببُ النداء الأخير.
  const first = (await getBatch(env, batchId))?.error ?? reason ?? null;
  await env.DB.batch([
    ...(batch.import_id
      ? [env.DB.prepare('DELETE FROM legal_chunk_versions WHERE import_id = ?').bind(batch.import_id)]
      : []),
    env.DB.prepare('DELETE FROM legal_batch_ids WHERE batch_id = ?').bind(batchId),
    env.DB.prepare('DELETE FROM legal_snapshots WHERE batch_id = ?').bind(batchId),
    env.DB.prepare('DELETE FROM legal_staging WHERE batch_id = ?').bind(batchId),
    env.DB.prepare(`UPDATE legal_batches SET state = 'rolled_back', error = ?, updated_at = ? WHERE batch_id = ?`).bind(
      first, Date.now(), batchId
    ),
    env.DB.prepare('DELETE FROM legal_law_locks WHERE batch_id = ?').bind(batchId),
  ]);
  // ما أغلقته الدفعة من بنود الفحص الشهري يُفتح ثانيةً: ما كتبته رُدّ.
  await reopenForBatch(env, batchId);
  return { restored, removed: removedRows.length, done: true };
}

/**
 * الدفعاتُ المتروكة: ما سكت وهو يُكتب يُردّ، وما جُمع ولم يُكتب يُسقط.
 *
 * يُستدعى مع كل رفعٍ وكل إتمام، ومن مؤقّتٍ قصير — فنظامٌ مجمَّدٌ لمتصفّحٍ أُغلق
 * في منتصف الكتابة لا يبقى غائباً عن البحث أكثر من دقائق.
 */
export async function recoverStaleBatches(
  env: Env,
  now = Date.now(),
  opts: { budget?: number } = {}
): Promise<{ rolledBack: number; abandoned: number }> {
  // ما سكت وهو يُكتب، وما بدأ ردُّه أيّاً كان وقتُه: يُكمَل من موضعه.
  const stale = await env.DB.prepare(
    `SELECT batch_id FROM legal_batches
     WHERE state = 'committing' AND (updated_at < ? OR rollback_after IS NOT NULL)`
  )
    .bind(now - BATCH_STALE_MS)
    .all<{ batch_id: string }>();
  // والميزانية واحدةٌ للنداء كلِّه: ما يُردّ هنا من سقف استعلامات النداء الذي استدعاه.
  // ودفعةٌ لم يتمّ ردُّها يكملها النداء التالي، ولا تُعدّ حتى تتمّ.
  let budget = Math.max(1, opts.budget ?? ROLLBACK_BUDGET);
  let rolledBack = 0;
  for (const { batch_id } of stale.results ?? []) {
    const r = await rollbackBatch(env, batch_id, 'stale', { budget });
    if (!r.done) break;
    rolledBack++;
    budget -= r.restored + r.removed;
    if (budget <= 0) break;
  }

  const old = await env.DB.prepare(`SELECT batch_id FROM legal_batches WHERE state = 'staging' AND updated_at < ?`)
    .bind(now - STAGING_TTL_MS)
    .all<{ batch_id: string }>();
  for (const { batch_id } of old.results ?? []) await rollbackBatch(env, batch_id, 'stale');

  return { rolledBack, abandoned: old.results?.length ?? 0 };
}

/** بصمات ما أُرشِف لهذه المواد — بها لا يتكرّر النصّ السابق عند إعادة الرفع. */
async function fetchArchivedHashes(env: Env, ids: string[]): Promise<Map<string, Set<string>>> {
  const found = new Map<string, Set<string>>();
  for (const id of ids) found.set(id, new Set());
  for (let i = 0; i < ids.length; i += DB_BATCH) {
    const slice = ids.slice(i, i + DB_BATCH);
    const marks = slice.map(() => '?').join(',');
    const rows = await env.DB.prepare(
      `SELECT chunk_id, text_hash FROM legal_chunk_versions
       WHERE chunk_id IN (${marks}) AND text_hash IS NOT NULL`
    )
      .bind(...slice)
      .all<{ chunk_id: string; text_hash: string }>();
    for (const r of rows.results ?? []) found.get(r.chunk_id)?.add(r.text_hash);
  }
  return found;
}

interface ArchivedVersion {
  chunkId: string;
  lawId: string | null;
  articleNo: string | null;
  status: string;
  isRepealed: number;
  instrumentNo: string | null;
  issueDate: string | null;
  issueDateHijri: string | null;
  text: string;
  changedFields: string;
  amendedOn: string | null;
  amendmentInstrument: string | null;
  changeKind: string | null;
  /**
   * من أين جاء النصّ المؤرشَف:
   * `displaced` أزاحته دفعةٌ جديدة · `superseded` ورد في `text_superseded`
   * · `deleted` حُذفت مادتُه من المصدر فحُفظ نصُّها قبل ذهابها.
   */
  origin: 'displaced' | 'superseded' | 'deleted';
  importId: string | null;
  at: number;
}

function archiveVersion(env: Env, v: ArchivedVersion) {
  return env.DB.prepare(
    `INSERT INTO legal_chunk_versions
     (id, chunk_id, law_id, article_no, status, is_repealed, instrument_no, issue_date, issue_date_hijri,
      text, changed_fields, import_id, archived_at, amended_on, amendment_instrument, change_kind, origin, text_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    uuid(),
    v.chunkId,
    v.lawId,
    v.articleNo,
    v.status,
    v.isRepealed,
    v.instrumentNo,
    v.issueDate,
    v.issueDateHijri,
    v.text,
    v.changedFields,
    v.importId,
    v.at,
    v.amendedOn,
    v.amendmentInstrument,
    v.changeKind,
    v.origin,
    hashText(v.text)
  );
}

// ── سجلّ تحديث النظام ──

export interface ChunkVersion {
  id: string;
  chunk_id: string;
  article_no: string | null;
  status: string;
  text: string;
  changed_fields: string;
  archived_at: number;
  /** تاريخ التعديل الهجري كما ورد — لا وقتُ اكتشافنا له. */
  amended_on: string | null;
  amendment_instrument: string | null;
  /** `amendment` تعديلٌ نظاميّ · `correction` تصحيحُ خطأٍ في سحبٍ سابق. */
  change_kind: string | null;
  /** `displaced` أزاحه استيراد · `superseded` نصٌّ سابق ورد في الملف. */
  origin: string | null;
  /** النصّ الجاري اليوم — به تُقرأ النسخة المؤرشفة مقارنةً لا مفردة. */
  current_text: string | null;
  current_article_no: string | null;
}

/**
 * ما أُزيح من مواد نظامٍ بعينه، أحدثه أولاً.
 *
 * الترتيب بوقت الأرشفة لا بتاريخ التعديل: التواريخ الهجرية تصل بصيغٍ شتّى
 * وبعضها غائب، وترتيبُ نصوصٍ متفاوتة الصيغة يُنتج قائمةً تبدو مرتّبة وليست
 * كذلك. والمعروض في كل سطر تاريخُ تعديله — وهو المقصود من §٦.
 */
export async function listLawChanges(
  env: Env,
  lawId: string,
  opts: { offset?: number; limit?: number } = {}
): Promise<{ changes: ChunkVersion[]; total: number }> {
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);

  lawId = canonicalKey(lawId);
  const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM legal_chunk_versions WHERE law_id = ?')
    .bind(lawId)
    .first<{ n: number }>();

  const rows = await env.DB.prepare(
    `SELECT v.id, v.chunk_id, v.article_no, v.status, v.text, v.changed_fields, v.archived_at,
            v.amended_on, v.amendment_instrument, v.change_kind, v.origin,
            c.text AS current_text, c.article_no AS current_article_no
     FROM legal_chunk_versions v
     LEFT JOIN legal_chunks c ON c.id = v.chunk_id
     WHERE v.law_id = ?
     ORDER BY v.archived_at DESC, v.rowid DESC
     LIMIT ? OFFSET ?`
  )
    .bind(lawId, limit, offset)
    .all<ChunkVersion>();

  return { changes: rows.results ?? [], total: total?.n ?? 0 };
}

// ── ٢) الفهرسة: `embed_text` وحده يصير متجهاً ──

/** معرّف المتجه من المفتاح الداخلي — قصير وثابت مهما طال `id` في الملف. */
// ── حذف المتجهات: ما فشل يُعاد، وما بقي بلا سجلّ يُكنس (هجرة 0049) ──

/** أقصى ما يُرسل في `deleteByIds` الواحد — ما يحذفه `purgeRepealedVectors` في دورته منذ بدء الفهرس. */
export const VECTOR_DELETE_MAX = 500;

/** كم `seq` يُكنس في النبضة الواحدة — عشرةُ نداءات حذف، ودون سقف طلبات النداء الفرعية بمريح. */
export const VECTOR_SWEEP_STEP = 5000;

/**
 * يحذف متجهاتٍ من الفهرس — ولا يبتلع فشله.
 *
 * كان كلُّ حذفٍ يُختم بـ`.catch(() => {})`: يفشل مرّةً فيبقى المتجه بلا سجلّ ولا
 * يعلم به أحد (178 قبل 19 نوفمبر 2026). فما فشل يُقال في السجلّ ويُحفظ في
 * `legal_vector_deletes`، وتعيده كلُّ نبضة (`drainVectorDeletes`). ولا يرمي: الحذفُ
 * يلحق كتابةً تمّت، وفشلُه لا يُبطلها.
 */
export async function deleteVectors(env: Env, ids: string[], reason: string): Promise<void> {
  if (!env.VECTORIZE || !ids.length) return;
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += VECTOR_DELETE_MAX) {
    const slice = unique.slice(i, i + VECTOR_DELETE_MAX);
    try {
      await env.VECTORIZE.deleteByIds(slice);
    } catch (e: any) {
      console.warn('legal vector delete failed — queued:', reason, slice.length, e?.message ?? e);
      await queueVectorDeletes(env, slice, reason);
    }
  }
}

async function queueVectorDeletes(env: Env, ids: string[], reason: string): Promise<void> {
  const now = Date.now();
  try {
    for (let i = 0; i < ids.length; i += DB_BATCH) {
      await env.DB.batch(
        ids.slice(i, i + DB_BATCH).map((id) =>
          env.DB.prepare(
            `INSERT INTO legal_vector_deletes (vector_id, reason, tries, first_at, last_at) VALUES (?, ?, 1, ?, ?)
             ON CONFLICT(vector_id) DO UPDATE SET tries = tries + 1, last_at = excluded.last_at`
          ).bind(id, reason, now, now)
        )
      );
    }
  } catch (e: any) {
    console.error('legal vector delete queue failed:', e?.message ?? e);
  }
}

/** يعيد حذفَ ما فشل حذفُه — أقدمه أوّلاً. ويُرجع كم حُذف. */
export async function drainVectorDeletes(env: Env, limit = VECTOR_DELETE_MAX): Promise<number> {
  if (!env.VECTORIZE) return 0;
  const rows = await env.DB.prepare('SELECT vector_id FROM legal_vector_deletes ORDER BY first_at LIMIT ?')
    .bind(Math.min(limit, VECTOR_DELETE_MAX))
    .all<{ vector_id: string }>();
  const ids = (rows.results ?? []).map((r) => r.vector_id);
  if (!ids.length) return 0;
  const now = Date.now();
  try {
    await env.VECTORIZE.deleteByIds(ids);
  } catch (e: any) {
    console.warn('legal vector delete retry failed:', ids.length, e?.message ?? e);
    for (let i = 0; i < ids.length; i += DB_BATCH) {
      await env.DB.batch(
        ids.slice(i, i + DB_BATCH).map((id) =>
          env.DB.prepare('UPDATE legal_vector_deletes SET tries = tries + 1, last_at = ? WHERE vector_id = ?').bind(now, id)
        )
      );
    }
    return 0;
  }
  for (let i = 0; i < ids.length; i += DB_BATCH) {
    await env.DB.batch(
      ids.slice(i, i + DB_BATCH).map((id) => env.DB.prepare('DELETE FROM legal_vector_deletes WHERE vector_id = ?').bind(id))
    );
  }
  return ids.length;
}

/**
 * يبدأ كنسَ الفهرس بـ`seq` إن لم يكن جارياً — يبدؤه الفحص الليلي حين يجد يتيماً.
 *
 * و`until` أعلى `seq` اليوم: `seq` بـ`AUTOINCREMENT` لا يُعاد استعماله بعد حذف، فما
 * غاب دونه سجلٌّ حُذف لا يحمل متجهُه سجلاً آخر، وما يُكتب بعد البدء فوقه لا يُكنس.
 */
export async function startVectorSweep(env: Env, now = Date.now()): Promise<boolean> {
  // يبدؤه الفحص الليلي وحده — نداءٌ واحد في الليلة — فالقراءةُ قبل الكتابة تكفي.
  const running = await env.DB.prepare('SELECT cursor FROM legal_vector_sweep WHERE id = 1').first<{ cursor: number | null }>();
  if (running && running.cursor !== null) return false;
  const top = await env.DB.prepare('SELECT MAX(seq) AS n FROM legal_chunks').first<{ n: number | null }>();
  if (!top?.n) return false;
  await env.DB.prepare(
    `INSERT INTO legal_vector_sweep (id, cursor, until, sent, started_at, updated_at) VALUES (1, 0, ?, 0, ?, ?)
     ON CONFLICT(id) DO UPDATE SET cursor = 0, until = excluded.until, sent = 0,
       started_at = excluded.started_at, updated_at = excluded.updated_at`
  )
    .bind(top.n, now, now)
    .run();
  return true;
}

/**
 * جزءٌ من الكنس — `span` من `seq` بعد موضعه.
 *
 * يُحذف متجهُ كلِّ `seq` غاب سجلُّه، أو حضر وهو لا يستحقّ متجهاً ولا يحمله (`embedded_at`
 * فارغ): متجهٌ هناك يتيم. ويبقى ما ضُمِّن وما ينتظر التضمين — متجهُه القديم يُكتب فوقه.
 * وحذفُ ما لا وجود له في الفهرس لا يضرّ، فلا يُسأل الفهرس قبل الحذف.
 *
 * ولا يمضي والتضمين جارٍ: سجلٌّ صار يستحقّ متجهاً بعد قراءة هذا الجزء قد يُضمَّن قبل
 * الحذف فيُحذف متجهُه الجديد. والتضمين الجاري علامةُ استيرادٍ قريب.
 */
export async function stepVectorSweep(
  env: Env,
  now = Date.now(),
  span = VECTOR_SWEEP_STEP
): Promise<{ active: boolean; sent: number; done: boolean }> {
  const today = riyadhToday(new Date(now));
  const row = await env.DB.prepare('SELECT cursor, until, sent FROM legal_vector_sweep WHERE id = 1').first<{
    cursor: number | null; until: number | null; sent: number;
  }>();
  if (!row || row.cursor === null || row.until === null || !env.VECTORIZE) return { active: false, sent: 0, done: false };
  if ((await pendingEmbeddings(env, today)) > 0) return { active: true, sent: 0, done: false };

  const from = row.cursor + 1;
  const to = Math.min(row.cursor + Math.max(1, span), row.until);
  let sent = 0;
  if (from <= to) {
    const keep = await env.DB.prepare(
      `SELECT seq FROM legal_chunks WHERE seq BETWEEN ? AND ? AND (embedded_at IS NOT NULL OR (${embeddableSql(today)}))`
    )
      .bind(from, to)
      .all<{ seq: number }>();
    const kept = new Set((keep.results ?? []).map((r) => r.seq));
    const ids: string[] = [];
    for (let seq = from; seq <= to; seq++) if (!kept.has(seq)) ids.push(vectorId(seq));
    await deleteVectors(env, ids, 'sweep');
    sent = ids.length;
  }
  const total = row.sent + sent;
  if (to >= row.until) {
    await env.DB.prepare('UPDATE legal_vector_sweep SET cursor = NULL, until = NULL, sent = ?, updated_at = ? WHERE id = 1')
      .bind(total, now)
      .run();
    console.warn('legal vector sweep done:', JSON.stringify({ until: row.until, sent: total }));
    return { active: false, sent, done: true };
  }
  await env.DB.prepare('UPDATE legal_vector_sweep SET cursor = ?, sent = ?, updated_at = ? WHERE id = 1')
    .bind(to, total, now)
    .run();
  return { active: true, sent, done: false };
}

function vectorId(seq: number): string {
  return `legal:${seq}`;
}

/** يستخرج المفتاح الداخلي من معرّف متجه، أو null إن لم يكن متجه مقطع نظامي. */
export function seqFromVectorId(id: string): number | null {
  const m = /^legal:(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
}

export interface EmbedResult {
  embedded: number;
  remaining: number;
  /** متجهاتٌ حُذفت لأن مادتها صارت ملغاة. */
  purged?: number;
  /** سبب التخطّي إن لم يُنفَّذ التضمين — الفهرس المتجهي غير مهيّأ. */
  skipped?: string;
  /** مقاطعُ تعثّرت دفعتُها فبقيت بلا متجه — تُعاد في الشوط التالي. */
  failed?: number;
  /** سببُ أوّل دفعةٍ تعثّرت. يُقال ولا يُخمَّن. */
  error?: string;
}

/**
 * ما يستحقّ متجهاً: كلُّ مادة غير ملغاة.
 *
 * والملغاة لا تُفهرَس أصلاً — لا تُفهرَس ثم تُصفّى. فهرستُها تُنفق حصّة
 * التضمين على ما لا يُسترجَع، وتُبقي متجهاً يطابق نصّاً خرج من النظام.
 */
const embeddableSql = (today: string) => `retrieval_status <> '${RETRIEVAL_REPEALED}' AND is_repealed = 0
  AND NOT (scheduled_repeal_from IS NOT NULL AND scheduled_repeal_from <= ${sqlDay(today)})`;

/**
 * الشرط نفسه مؤهَّلاً باسم الجدول — لاستعلامٍ يجمع أعمدةً من `c`.
 *
 * والإلغاء المجدول الذي حلّ يومه منه: مادةٌ صارت ملغاةً بتاريخها لا تستحقّ
 * متجهاً، فيحذفه التنظيف في أوّل دورة بعد يومها ولا ينتظر دفعةً تقول ذلك.
 */
const embeddableSqlC = (today: string) =>
  `c.retrieval_status <> '${RETRIEVAL_REPEALED}' AND c.is_repealed = 0 AND NOT ${repealDueSql(today)}`;

/**
 * يحوّل `embed_text` للمقاطع التي تنتظر، دفعةً بعد دفعة.
 *
 * ولا يمسّ `text`: هو للعرض والاستشهاد ولا يدخل نموذج التضمين.
 *
 * **ويبدأ بالتنظيف قبل البناء.** مادةٌ انقلبت حالها إلى «ملغى» في دفعةٍ لاحقة
 * يبقى متجهُها يطابق نصّها في البحث الدلاليّ، وتحديثُ الحال وحده لا يكفي:
 * التصفية في SQL تُسقط الصفّ بعد استرجاعه، فتضيع خانةٌ من `topK` على مادةٍ
 * لا تُعرض — وكلَّما كثرت الملغاة ضعف البحث بلا سبب ظاهر.
 */
export async function embedPending(env: Env, limit = 200): Promise<EmbedResult> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const pendingCount = async () => {
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM legal_chunks WHERE embedded_at IS NULL AND ${embeddableSql(today)}`
    ).first<{ n: number }>();
    return row?.n ?? 0;
  };

  if (!env.VECTORIZE) {
    // بلا فهرس متجهي يبقى البحث اللفظي عاملاً وحده — استرجاعٌ أضعف، لا معطَّل.
    return { embedded: 0, remaining: await pendingCount(), skipped: 'الفهرس المتجهي غير مهيّأ' };
  }

  const purged = await purgeRepealedVectors(env, limit, today);

  const rows = await env.DB.prepare(
    `SELECT seq, embed_text, law_id, doc_type, status, is_repealed, article_no_norm
     FROM legal_chunks WHERE embedded_at IS NULL AND ${embeddableSql(today)} ORDER BY seq LIMIT ?`
  )
    .bind(limit)
    .all<{
      seq: number; embed_text: string; law_id: string | null; doc_type: string | null;
      status: string; is_repealed: number; article_no_norm: string | null;
    }>();

  const pending = rows.results ?? [];
  let embedded = 0;
  let failed = 0;
  let firstError: string | undefined;

  for (let i = 0; i < pending.length; i += AI_BATCH) {
    const slice = pending.slice(i, i + AI_BATCH);
    /* الدفعة معزولة: تعثّرها يُحصى ولا يُسقط ما بعدها.

       وكانت الحلقة بلا حرس، فرميةٌ واحدة — حدُّ معدّل من Workers AI، أو نصٌّ
       يرفضه النموذج — تخرج من `embedPending` كلِّها. فيقف الـCron وتقف
       «تضمين الآن» عند أوّل عثرة، ويبقى الباقي معلَّقاً بلا سبب ظاهر. */
    try {
      // القصّ هنا يمسّ **مدخل المتجه وحده** — المقطع يبقى مقطعاً واحداً،
      // ونصّه المعروض كاملاً كما ورد. ويُحصى في تقرير الاستيراد ليُرى.
      const vectors = await embedBatch(env, slice.map((r) => r.embed_text.slice(0, EMBED_MAX_CHARS)));
      await env.VECTORIZE.upsert(
        slice.map((r, j) => ({
          id: vectorId(r.seq),
          values: vectors[j],
          // بيانات وصفية للاطّلاع ولتصفيةٍ مستقبلية على مستوى الفهرس. وصحّة
          // التصفية لا تعتمد عليها: الشرط يُطبَّق في SQL بعد الاسترجاع.
          metadata: {
            kind: 'legal',
            law_id: r.law_id ?? '',
            doc_type: r.doc_type ?? '',
            status: r.status,
            is_repealed: r.is_repealed,
            article_no: r.article_no_norm ?? '',
          },
        }))
      );
      /* الوسم **بعد** نجاح الرفع لا قبله ولا بمعزلٍ عنه.

         وكان يقع في كل حال: تُرفع الدفعة أو تفشل، ثم تُوسم صفوفُها
         `embedded_at` على أي حال. فمقطعٌ بلا متجه — أو بمتجهٍ `undefined`
         مرّره العقدُ القديم بلا فحص — يخرج من عدّ المنتظر ولا يعود إليه
         أبداً. عطبٌ صامت لا يُصلحه إلا إعادة تضمينٍ يدوية لا يعرف أحد
         أنها لازمة. */
      const now = Date.now();
      await env.DB.batch(
        slice.map((r) => env.DB.prepare('UPDATE legal_chunks SET embedded_at = ? WHERE seq = ?').bind(now, r.seq))
      );
      embedded += slice.length;
    } catch (e: any) {
      // بلا وسم: الصفوف تبقى منتظرة فيلتقطها الشوط التالي أو الـCron.
      failed += slice.length;
      firstError ??= String(e?.message ?? e);
    }
  }

  return { embedded, remaining: await pendingCount(), purged, failed, error: firstError };
}

/**
 * يحذف متجهات ما صار ملغىً.
 *
 * والعلامة أن الصفّ يحمل `embedded_at` وحالُه «ملغى»: كان له متجه ولم يعد
 * يستحقّه. ويُصفَّر الطابع بعد الحذف فيخرج من عدّ المنتظر أيضاً — شرطُ
 * `embeddableSql` يمنع عودته إلى الطابور، فلا يدور بين حذفٍ وبناء.
 */
async function purgeRepealedVectors(env: Env, limit: number, today: string): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT seq FROM legal_chunks
     WHERE embedded_at IS NOT NULL AND NOT (${embeddableSql(today)}) ORDER BY seq LIMIT ?`
  )
    .bind(limit)
    .all<{ seq: number }>();

  const stale = rows.results ?? [];
  if (!stale.length) return 0;

  // الحذف أوّلاً ثم التصفير: لو انقطع الشوط بينهما بقي الصفّ موسوماً
  // بمتجهٍ حُذف، فيُعاد الحذف في الشوط التالي بلا ضرر. والعكس يترك متجهاً
  // لا يعرف أحدٌ أنه بقي.
  // وما فشل حذفُه يُحفظ ليُعاد (`deleteVectors`): التصفيرُ بعده لا يترك متجهاً لا يعرفه أحد.
  await deleteVectors(env, stale.map((r) => vectorId(r.seq)), 'repealed');
  await env.DB.batch(
    stale.map((r) => env.DB.prepare('UPDATE legal_chunks SET embedded_at = NULL WHERE seq = ?').bind(r.seq))
  );
  return stale.length;
}

// ── ٤) البيانات الوصفية: تصفية قبل البحث ──

export interface LegalFilters {
  /** حصر البحث في نظام — ويشمل لوائحه افتراضياً عبر `parent_law_id`. */
  lawId?: string | null;
  docType?: string | null;
  articleNo?: string | null;
  /** جلب اللائحة مع نظامها. الافتراضي: نعم. */
  withRegulations?: boolean;
  /**
   * تجاوز التصفية على السريان.
   *
   * للأرشيف والمقارنة التاريخية وحدهما، ولا يُمرَّر من مسار استشهاد. الافتراضي
   * `false` دائماً — وهو ما يجعل التصفية إلزامية بحقّ.
   */
  includeRepealed?: boolean;
  /**
   * تجاوز الحجب المشروط: إظهار المعطوب الذي لم يُبتّ فيه.
   *
   * لشاشة المراجعة وتصفّح النظام وحدهما. والاسترجاع الآلي — محادثةً كان أو
   * تقريراً أو أتمتة — لا يمرّره أبداً: نصٌّ تسرّبت إليه واجهةُ البوابة أو
   * اقتُطع نصفُه لا يُستشهد به قبل أن يراه إنسان.
   */
  includeDefective?: boolean;

  /** حصر البحث في بابٍ من النظام — `book` كما ورد في الملف. */
  book?: string | null;

  /** حصر البحث في الموادّ الموسومة بمسألةٍ معتمدة (`legal_issue_vocab`). */
  issueKey?: string | null;

  /**
   * طلبُ المادة محلولاً بعلامات وثيقته (`resolveArticleRequest`) — يُقدَّم على
   * `articleNo` حين يُمرَّر. داخليّ: يملؤه مسار الاستدعاء لا المستدعي.
   */
  articleRequest?: ArticleRequest | null;

  /**
   * «اليوم» بتوقيت الرياض `YYYY-MM-DD` تُقارَن به حالُ الإلغاء والسريان.
   * داخليّ: تملؤه العمليةُ مرّةً (`riyadhToday()`) فيسري على استعلاماتها كلِّها.
   */
  today?: string;
}

/**
 * نظامٌ يُكتب الآن لا يُقرأ (§4-٦، §8): «ولا تفتح الاسترجاع على قاعدةٍ نصف
 * مستوردة». وليس خياراً في المرشّح: الأرشيفُ المفتوح بـ«تشمل الملغاة» وصفحةُ
 * النظام كلاهما يقرأ نصفَ نظامٍ لو قُرئ وهو يُكتب.
 */
const UNLOCKED_SQL = 'NOT EXISTS (SELECT 1 FROM legal_law_locks k WHERE k.law_id = c.law_id)';

function buildFilters(f: LegalFilters): { sql: string; binds: unknown[] } {
  const clauses: string[] = [UNLOCKED_SQL];
  const binds: unknown[] = [];

  if (!f.includeRepealed) clauses.push(effectiveSql(f.today ?? riyadhToday()));
  if (!f.includeDefective) clauses.push(SOUND_SQL);

  if (f.lawId) {
    const lawId = canonicalKey(f.lawId);
    if (f.withRegulations === false) {
      clauses.push('c.law_id = ?');
      binds.push(lawId);
    } else {
      clauses.push('(c.law_id = ? OR c.parent_law_id = ?)');
      binds.push(lawId, lawId);
    }
  }
  if (f.docType) {
    // النوع يُقابَل كما يُقابَل عند الاستيراد، فمن رشّح بـ«نظام» أصاب ما
    // خُزِّن `law`: لغةُ المرشِّح ليست لغة المخزَّن، ولا يُطالَب بمعرفتها.
    clauses.push('c.doc_type = ?');
    binds.push(canonicalDocType(f.docType) ?? f.docType);
  }
  if (f.book) {
    // الباب يُطابَق مطبَّعاً: «الباب الثالث» و«الباب الثّالث» بابٌ واحد.
    clauses.push('c.book_norm = ?');
    binds.push(normalizeArabic(f.book));
  }
  if (f.issueKey) {
    // الوسمُ بمسألةٍ معتمدة اليوم: مسألةٌ أُلغي اعتمادها بعد التوسيم لا تحصر شيئاً.
    clauses.push(`c.seq IN (SELECT ai.seq FROM legal_article_issues ai
      JOIN legal_issue_vocab v ON v.key = ai.issue_key AND v.status = 'approved' WHERE ai.issue_key = ?)`);
    binds.push(f.issueKey);
  }
  if (f.articleNo) {
    const byNo = articleNoClause(f.articleRequest ?? articleRequest(f.articleNo));
    clauses.push(byNo.sql);
    binds.push(...byNo.binds);
  }

  return { sql: clauses.length ? ` AND ${clauses.join(' AND ')}` : '', binds };
}

/** رقمُ مادةٍ مطلوب: الرقم مطبَّعاً، وهل طُلبت مادة «مكرر» بعينها. */
export interface ArticleRequest {
  no: string;
  mukarrar: boolean;
  /**
   * مقاطعُ المادة بعلامتها في وثيقةٍ مرقّمةٍ بعلاماتها (`resolveArticleRequest`).
   * حين تُعرف يُستدعى بها لا بالرقم — ومصفوفةٌ فارغة: لا بند بهذه العلامة.
   */
  seqs?: number[];
}

/** «مكرر» و«مكرراً» و«مكرّر» بعد التطبيع — والتشكيل والتنوين يسقطان به. */
const MUKARRAR_WORD = /مكرر/;

/** يقرأ رقمَ مادةٍ كما كُتب: «15» · «(٧٤)» · «15 مكرر». */
function articleRequest(raw: string): ArticleRequest {
  return { no: normalizeArticleNo(raw) ?? '', mukarrar: MUKARRAR_WORD.test(normalizeArabic(raw)) };
}

/**
 * رقمُ المادة من استعلامٍ حرّ — ومعه «مكرر» إن تلته.
 *
 * «ما نصّ المادة (15) مكرر من النظام؟» تطلب مادة «مكرر» لا المادة 15.
 */
function articleFromQuery(query: string): ArticleRequest | null {
  const no = extractArticleNo(query);
  if (!no) return null;
  const mukarrar = new RegExp(`${no}\\s*\\)?\\s*مكرر`).test(normalizeArabic(query));
  return { no, mukarrar };
}

/**
 * الاستدعاء برقم المادة — بالرقمين، وبلا ما لا يُستدعى برقمه.
 *
 * - **المنقولة** تُستدعى بالحالي والسابق (§3-11): «المادة 240» يُصيب ما صار 231.
 * - **الملحق** لا يُستدعى برقمه (§3-12): رقمُه اصطلاحيّ، و«المادة 1001» لا وجود
 *   لها في نظام.
 * - **المرفق** يُضمّ إلى مادته بـ`attachment_of` لا برقمه (§5-6)، فمرفقٌ لم يُعرف
 *   موضعه لا يلتصق بمادةٍ تحمل رقمه مصادفةً.
 * - **مادة «مكرر»** مستقلّة: «المادة 15» لا تُرجعها، و«المادة 15 مكرر» تُرجعها
 *   وحدها — ولا تُرجَع مع الأصل إلا بما يأتي به البحث.
 */
function articleNoClause(r: ArticleRequest): { sql: string; binds: unknown[] } {
  if (r.seqs) {
    if (!r.seqs.length) return { sql: '0 = 1', binds: [] };
    return {
      sql: `c.seq IN (${r.seqs.map(() => '?').join(',')}) AND c.is_annex = 0 AND c.is_attachment = 0`,
      binds: [...r.seqs],
    };
  }
  return {
    sql: `(c.article_no_norm = ? OR c.former_article_no_norm = ?)
          AND c.is_annex = 0 AND c.is_attachment = 0 AND c.is_mukarrar = ${r.mukarrar ? 1 : 0}`,
    binds: [r.no, r.no],
  };
}

/** هل تقع النتيجة على الرقم المطلوب؟ بالشرط نفسه الذي يُستدعى به. */
function matchesArticle(h: LegalHit, r: ArticleRequest): boolean {
  if (r.seqs) return !h.isAnnex && !h.isAttachment && r.seqs.includes(h.seq);
  if (h.isAnnex || h.isAttachment || h.isMukarrar !== r.mukarrar) return false;
  return normalizeArticleNo(h.articleNo) === r.no || normalizeArticleNo(h.formerArticleNo) === r.no;
}

/** أقصى ما يُردّ بعلامةٍ واحدة — بنودُ مادةٍ واحدة من النظام لا تبلغه، وهو دون سقف معاملات العبارة. */
const LABEL_SEQS_MAX = 60;

/** العلامة نصّاً بلا لفظ وحدتها: «القاعدة التاسعة» و«التاسعة» شيءٌ واحد، و«أولاً» و«أولا». */
function labelText(label: string): string {
  return normalizeArabic(label)
    .replace(/[:：]\s*$/, '')
    .replace(/^(?:الماده رقم|الماده|القاعده|البند)\s+/, '')
    .replace(/\s*مكرر[اً]*\s*$/, '')
    .trim();
}

/**
 * يحلّ طلبَ المادة بعلامات وثيقته — لوثيقةٍ لا تُعنون وحدتها «المادة» (§3-١٣ في
 * دليل الاستيراد): بنودٌ برقم مادة النظام «١/٣» (البند 1 من المادة 3)، أو «أولاً»،
 * أو «القاعدة التاسعة». فيها `article_label` العلامة و`article_no` تسلسلُها لا
 * العلامة: البند «٥/٣» رقمه 6.
 *
 * - **وثيقة البنود برقم مادة النظام:** «5/3» يُصيب البند بعلامته، و«3» وحده بنودَ
 *   المادة الثالثة كلَّها (١/٣، ٢/٣…) — لا السجلَّ الثالث في التسلسل، فذاك بندٌ
 *   لم يُطلب ويُستشهد به على غير وجهه. وما لا بند له بالعلامة لا يُرَدّ بالرقم.
 * - **علامةٌ نصّاً** («أولاً» · «التاسعة»): تُطابَق بالعلامة، فالرقم لا يحملها.
 * - **وغير ذلك** — الأنظمة كلّها تقريباً — يبقى الطلب كما هو، بلا استعلامٍ زائد
 *   إلا سؤالاً واحداً مفهرساً عن وجود علامةٍ فيها «/».
 */
export async function resolveArticleRequest(
  env: Env,
  lawId: string | null | undefined,
  raw: string
): Promise<ArticleRequest> {
  const base = articleRequest(raw);
  if (!lawId || !base.no) return base;
  const numeric = /^\d+(?:\/\d+)*$/.test(base.no);
  if (numeric) {
    const probe = await env.DB.prepare(
      `SELECT 1 FROM legal_chunks WHERE law_id = ? AND is_annex = 0 AND is_attachment = 0
         AND instr(article_label, '/') > 0 LIMIT 1`
    )
      .bind(lawId)
      .first();
    if (!probe) return base;
  }
  const rows = await env.DB.prepare(
    `SELECT seq, article_no_norm, article_label, is_mukarrar FROM legal_chunks
     WHERE law_id = ? AND is_annex = 0 AND is_attachment = 0 AND article_label IS NOT NULL
       AND (part IS NULL OR part <= 1)
     ORDER BY seq`
  )
    .bind(lawId)
    .all<{ seq: number; article_no_norm: string | null; article_label: string; is_mukarrar: number }>();
  const list = rows.results ?? [];
  const pick = (ok: (r: (typeof list)[number]) => boolean) =>
    list.filter((r) => (r.is_mukarrar ? 1 : 0) === (base.mukarrar ? 1 : 0) && ok(r)).map((r) => r.seq).slice(0, LABEL_SEQS_MAX);

  if (numeric) {
    // وثيقةُ بنودٍ برقم مادة النظام: علامةٌ فيها «/» لا تساوي الرقم المخزّن.
    const slashDoc = list.some((r) => {
      const n = normalizeArticleNo(r.article_label);
      return !!n && n.includes('/') && n !== r.article_no_norm;
    });
    if (!slashDoc) return base;
    const want = base.no;
    const seqs = want.includes('/')
      ? pick((r) => normalizeArticleNo(r.article_label) === want)
      : pick((r) => {
          const parts = (normalizeArticleNo(r.article_label) ?? '').split('/');
          return parts.length === 2 && parts[1] === want;
        });
    return { ...base, seqs };
  }

  const want = labelText(raw);
  if (!want) return base;
  const seqs = pick((r) => labelText(r.article_label) === want);
  return seqs.length ? { ...base, seqs } : base;
}

/**
 * يضمّ إلى كل مادةٍ مرفقاتها — مرتّبةً بعدها (§5-6).
 *
 * المرفق قد يكون الجدول الذي تحيل إليه المادة: «تُفرض الرسوم المبيّنة في
 * الجدول المرفق»، واستدعاءُ المادة بلا جدولها يُرجع حكماً بلا مقداره. والضمّ
 * بـ`attachment_of` وحده، وبالتصفية نفسها: مرفقٌ ملغى لا يدخل من هذا الباب.
 */
export async function withAttachments(env: Env, hits: LegalHit[], filters: LegalFilters): Promise<LegalHit[]> {
  const parents = hits.filter((h) => !h.isAttachment).map((h) => h.id);
  if (!parents.length) return hits;
  const built = buildFilters({ ...filters, articleNo: null });
  const marks = parents.map(() => '?').join(',');
  const rows = await env.DB.prepare(
    `SELECT ${HIT_COLUMNS} FROM legal_chunks c WHERE c.attachment_of IN (${marks})${built.sql} ORDER BY c.seq`
  )
    .bind(...parents, ...built.binds)
    .all<HitRow>();

  const present = new Set(hits.map((h) => h.id));
  const byParent = new Map<string, LegalHit[]>();
  for (const r of rows.results ?? []) {
    if (present.has(r.id) || !r.attachment_of) continue;
    const list = byParent.get(r.attachment_of) ?? [];
    list.push(toHit(r));
    byParent.set(r.attachment_of, list);
  }
  if (!byParent.size) return hits;
  return hits.flatMap((h) => [h, ...(byParent.get(h.id) ?? [])]);
}

/** جزءٌ من مادةٍ مقسّمة: لاحقةُ `#` في المعرّف ورقمُ جزءٍ معه (§3-2). */
function isArticlePart(h: LegalHit): boolean {
  return !!h.part && h.id.includes('#');
}

/**
 * ترتيب أجزاء المادة بـ`part` (§5-8) — عدداً إن كان عدداً، فـ`10` بعد `9` لا
 * قبل `2`. وما تساوى فيه يُرتَّب بترتيب الملف.
 */
function byPartOrder(a: LegalHit, b: LegalHit): number {
  const an = Number(a.part);
  const bn = Number(b.part);
  if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
  if ((a.part ?? '') !== (b.part ?? '')) return (a.part ?? '') < (b.part ?? '') ? -1 : 1;
  return a.seq - b.seq;
}

/**
 * يُتمّ كلَّ جزءٍ جاءت به النتائج بأجزاء مادته كلِّها، مرتّبةً (§5-8).
 *
 * الجزء مقطعٌ من مادة لا مادة: بحثٌ أصاب `#b` وحده يعرض نصفَ حكمٍ على أنه
 * الحكم، واستدعاءُ الرقم بسقفٍ يقطع المادة الطويلة عند جزئها الخامس. فالأجزاء
 * تُضمّ في طبقة الاسترجاع — والشاشة والمساعد وكل مسارٍ آخر يتلقّاها كاملة.
 *
 * والأجزاء تأخذ موضعَ أعلاها في النتائج ودرجتَه: مادةٌ واحدة لا تتفرّق في
 * الترتيب. والتصفية نفسها تسري على المضموم، فجزءٌ محجوب لا يدخل من هنا — وتقول
 * الشاشة حينئذٍ أيَّ جزءٍ بين يدي القارئ.
 *
 * والبحث عن الأجزاء بمدى المفتاح لا بـ`LIKE`: كلُّ معرّفٍ يبدأ بـ`base#` يقع بين
 * `base#` و`base$` (`$` تلي `#` في الترميز)، فلا يُهرَّب `%` و`_` في المعرّف
 * ويُقرأ الفهرس الأساسيّ كما هو.
 */
export async function withParts(env: Env, hits: LegalHit[], filters: LegalFilters): Promise<LegalHit[]> {
  const bases = Array.from(new Set(hits.filter(isArticlePart).map((h) => articleBaseId(h.id))));
  if (!bases.length) return hits;

  const built = buildFilters({ ...filters, articleNo: null });
  const byBase = new Map<string, LegalHit[]>();
  for (let i = 0; i < bases.length; i += DB_BATCH) {
    const slice = bases.slice(i, i + DB_BATCH);
    const ranges = slice.map(() => '(c.id >= ? AND c.id < ?)').join(' OR ');
    const rows = await env.DB.prepare(
      `SELECT ${HIT_COLUMNS} FROM legal_chunks c WHERE (${ranges})${built.sql}`
    )
      .bind(...slice.flatMap((b) => [`${b}#`, `${b}$`]), ...built.binds)
      .all<HitRow>();
    for (const r of rows.results ?? []) {
      const base = articleBaseId(r.id);
      byBase.set(base, [...(byBase.get(base) ?? []), toHit(r)]);
    }
  }

  const out: LegalHit[] = [];
  const done = new Set<string>();
  for (const h of hits) {
    if (!isArticlePart(h)) {
      out.push(h);
      continue;
    }
    const base = articleBaseId(h.id);
    if (done.has(base)) continue;
    done.add(base);
    // ما جاءت به النتائج يبقى بدرجته وإشاراته، وما ضُمّ يأخذهما من أعلاه.
    const group = new Map((byBase.get(base) ?? []).map((p) => [p.id, { ...p, score: h.score, signals: [...h.signals] }]));
    for (const x of hits) if (isArticlePart(x) && articleBaseId(x.id) === base) group.set(x.id, x);
    out.push(...Array.from(group.values()).sort(byPartOrder));
  }
  return out;
}

interface HitRow {
  seq: number; id: string; law_id: string | null; parent_law_id: string | null;
  doc_type: string | null; article_no: string | null; article_no_norm: string | null;
  article_label: string | null; article_title: string | null;
  book: string | null; chapter: string | null; section: string | null;
  instrument: string | null; instrument_no: string | null; authority: string | null;
  status: string; is_repealed: number; law_title: string | null;
  issue_date: string | null; issue_date_hijri: string | null; effective_from: string | null;
  effective_from_hijri: string | null; effective_to: string | null; source_url: string | null;
  text: string; part: string | null; parts_total: number | null;
  is_duplicate: number; duplicate_of: string | null; duplicate_index: number | null;
  has_amendments: number; amendment_kind: string | null; amendment_applied: number;
  needs_review: number; reviewed_at: number | null;
  retrieval_status: string; retrieval_warning: string | null;
  has_defect: number; defect_kind: string | null;
  review_status: string; review_note: string | null; was_edited: number;
  amendment_instrument: string | null; amended_on: string | null;
  amendments_count: number | null; amend_note: string | null;
  law_status: string | null; law_status_source: string | null; law_repealed: number; law_pending: number;
  law_effective_from: string | null; scheduled_repeal_from: string | null; kept_after_repeal: number;
  is_attachment: number; attachment_of: string | null; has_attachment: number; text_from_attachment: number;
  former_article_no: string | null; former_article_no_norm: string | null; is_annex: number; is_mukarrar: number;
  source_kind: string | null; source_pages: string | null; source_version: string | null;
  meta_json: string | null;
  pending_update: string | null;
}

/** الصفحاتُ كما خُزِّنت — وما لم يُقرأ منها عددين يُردّ `null` لا يُعرض خطأً. */
function readSourcePages(v: string | null): [number, number] | null {
  if (!v) return null;
  try {
    const p = JSON.parse(v);
    return Array.isArray(p) && p.length === 2 && p.every((n) => Number.isInteger(n)) ? [p[0], p[1]] : null;
  } catch {
    return null;
  }
}

function toHit(r: HitRow): LegalHit {
  let meta: Record<string, unknown> | null = null;
  if (r.meta_json) {
    try {
      meta = JSON.parse(r.meta_json);
    } catch {
      meta = null;
    }
  }

  /* ── تقييم التواريخ وقت الاستعلام (§6-8) ──
   *
   * حالُ النفاذ المؤجَّل والإلغاء المجدول تتبدّل حين تُرفع دفعةٌ بعد التاريخ،
   * فإن تأخّر الرفع بقي النظام الجديد «لم يبدأ العمل به» والقديم «نافذ» بعد
   * أن انعكس الأمر قانوناً. فيُقيَّم التاريخان هنا عند كل قراءة، ولا تتوقّف
   * صحّة الإجابة على توقيت الرفع. والإلغاء الذي حلّ يومه يُسقطه البحث في SQL
   * أصلاً (`repealDueSql`)؛ وهذا لما يُقرأ من الأرشيف والاستدعاء المباشر.
   *
   * وتحذيرُ النفاذ يسقط وحده حين يحلّ يومه: مادةٌ عليها تعديلٌ لم يُدمج تبقى
   * بتحذيرها المسجَّل. وقد يبقى تحذيرُ التعديل على مادةٍ اعتمدها مراجعٌ وهو
   * ينتظر نفاذ نظامها — تحذيرٌ زائد في حالٍ نادرة، وهو الاتجاه الآمن. */
  const today = gregorianToday();
  const repealDue = !!r.scheduled_repeal_from && r.scheduled_repeal_from <= today;
  const lawStarted = r.law_pending === 1 && !!r.law_effective_from && r.law_effective_from <= today;
  let retrievalStatus = r.retrieval_status;
  let retrievalWarning = r.retrieval_warning;
  if (repealDue) {
    retrievalStatus = RETRIEVAL_REPEALED;
  } else if (lawStarted && retrievalStatus === RETRIEVAL_WARNING) {
    if (r.has_amendments === 1 && r.amendment_applied === 0) {
      retrievalWarning = AMENDMENT_NOTICE;
    } else {
      retrievalStatus = RETRIEVAL_EFFECTIVE;
      retrievalWarning = null;
    }
  }

  return {
    seq: r.seq,
    id: r.id,
    lawId: r.law_id,
    parentLawId: r.parent_law_id,
    docType: r.doc_type,
    articleNo: r.article_no,
    articleLabel: r.article_label,
    articleTitle: r.article_title,
    book: r.book,
    chapter: r.chapter,
    section: r.section,
    instrument: r.instrument,
    instrumentNo: r.instrument_no,
    authority: r.authority,
    lawTitle: r.law_title,
    status: r.status,
    isRepealed: r.is_repealed === 1,
    issueDate: r.issue_date,
    issueDateHijri: r.issue_date_hijri,
    effectiveFrom: r.effective_from,
    effectiveFromHijri: r.effective_from_hijri,
    effectivePending: isEffectivePending(r.effective_from, r.effective_from_hijri),
    effectiveTo: r.effective_to,
    sourceUrl: r.source_url,
    text: r.text,
    part: r.part,
    partsTotal: r.parts_total,
    isDuplicate: r.is_duplicate === 1,
    duplicateOf: r.duplicate_of,
    duplicateIndex: r.duplicate_index,
    hasAmendments: r.has_amendments === 1,
    amendmentKind: r.amendment_kind,
    amendmentApplied: r.amendment_applied === 1,
    needsReview: r.needs_review === 1,
    retrievalStatus,
    retrievalWarning,
    hasDefect: r.has_defect === 1,
    defectKind: r.defect_kind,
    reviewedAt: r.reviewed_at,
    reviewStatus: r.review_status,
    reviewNote: r.review_note,
    wasEdited: r.was_edited === 1,
    amendmentInstrument: r.amendment_instrument,
    amendedOn: r.amended_on,
    amendmentsCount: r.amendments_count,
    amendNote: r.amend_note,
    lawStatus: r.law_status,
    lawStatusSource: r.law_status_source,
    lawRepealed: r.law_repealed === 1,
    lawPending: r.law_pending === 1 && !lawStarted,
    lawEffectiveFrom: r.law_effective_from,
    scheduledRepealFrom: r.scheduled_repeal_from,
    keptAfterRepeal: r.kept_after_repeal === 1,
    isAttachment: r.is_attachment === 1,
    attachmentOf: r.attachment_of,
    hasAttachment: r.has_attachment === 1,
    textFromAttachment: r.text_from_attachment === 1,
    formerArticleNo: r.former_article_no,
    isAnnex: r.is_annex === 1,
    isMukarrar: r.is_mukarrar === 1,
    sourceKind: r.source_kind,
    sourcePages: readSourcePages(r.source_pages),
    sourceVersion: r.source_version,
    pendingUpdate: r.pending_update ?? null,
    meta,
    score: 0,
    signals: [],
  };
}

/**
 * يضمّ إلى النتائج أخواتِ كل مادةٍ تحمل رقمها.
 *
 * المرسوم المعدِّل يُدخل مادةً جديدة برقم مادةٍ قائمة، فيصير في النظام موضعان
 * بالرقم نفسه ونصّاهما مختلفان. واستدعاءُ الرقم لا يجوز أن يردّ أوّلهما وحده:
 * المادة المضافة تختفي حينئذٍ من النتائج ولا شيء يدلّ على غيابها.
 *
 * والتصفية نفسها تسري على المضموم — منسوخٌ أو محجوبٌ للمراجعة لا يدخل من هنا.
 */
async function expandDuplicates(env: Env, hits: LegalHit[], filters: LegalFilters): Promise<LegalHit[]> {
  const groups = Array.from(new Set(hits.map((h) => h.duplicateOf).filter((g): g is string => !!g)));
  if (!groups.length) return hits;

  const built = buildFilters(filters);
  const marks = groups.map(() => '?').join(',');
  const rows = await env.DB.prepare(
    `SELECT ${HIT_COLUMNS} FROM legal_chunks c
     WHERE c.duplicate_of IN (${marks})${built.sql}
     ORDER BY c.duplicate_of, c.duplicate_index, c.seq`
  )
    .bind(...groups, ...built.binds)
    .all<HitRow>();

  const merged = new Map(hits.map((h) => [h.id, h]));
  for (const r of rows.results ?? []) if (!merged.has(r.id)) merged.set(r.id, toHit(r));
  return Array.from(merged.values()).sort(byDuplicateOrder);
}

/**
 * هل تاريخ نفاذ المادة لم يحلّ بعد؟
 *
 * يُقارَن كلُّ تقويم بنظيره: الميلاديّ بالميلاديّ نصّاً (`YYYY-MM-DD` يترتّب
 * نصّياً كما يترتّب زمنياً)، والهجريّ بهجريّ اليوم. والتحويل بين التقويمين
 * لكل مادة أثقل من أن يُحتمل، ولا حاجة إليه: المقارنة داخل التقويم الواحد.
 *
 * ويُحسب هجريُّ اليوم مرّةً في اليوم لا مرّةً لكل صفّ.
 */
let todayHijriCache: { on: string; value: string } | null = null;

function hijriToday(now: Date): string {
  const on = riyadhToday(now);
  if (todayHijriCache?.on !== on) todayHijriCache = { on, value: riyadhHijriToday(now) };
  return todayHijriCache.value;
}

/** أرقام تاريخٍ هجريّ للمقارنة: «1448/01/01هـ» ⇦ 14480101. */
function hijriKey(value: string | null): number | null {
  if (!value) return null;
  const m = /(\d{3,4})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{1,2})/.exec(normalizeArabic(value));
  if (!m) return null;
  return Number(m[1]) * 10_000 + Number(m[2]) * 100 + Number(m[3]);
}

export function isEffectivePending(gregorian: string | null, hijri: string | null, now = new Date()): boolean {
  if (gregorian) return gregorian > riyadhToday(now);
  const from = hijriKey(hijri);
  const today = hijriKey(hijriToday(now));
  return from !== null && today !== null && from > today;
}

/** ترتيب أخوات الرقم الواحد: `duplicate_index` ثم ترتيب الملف. */
function byDuplicateOrder(a: LegalHit, b: LegalHit): number {
  if (a.duplicateOf && a.duplicateOf === b.duplicateOf) {
    const ai = a.duplicateIndex ?? Number.MAX_SAFE_INTEGER;
    const bi = b.duplicateIndex ?? Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
  }
  return a.seq - b.seq;
}

// ── ٣) البحث الهجين ──

/**
 * أبعدُ ما يرتّبه البحث الواحد: مئة نتيجة.
 *
 * وهو سقفُ الفهرس المتجهي نفسه — `topK` في Vectorize مئةٌ حين لا تُطلب القيم
 * ولا البيانات الوصفية (وهكذا يُستدعى هنا). وكان السقف خمسين، فما رُتّب بعدها
 * لا يصل إليه نداءٌ ولا صفحةٌ تالية. وما وراء المئة طريقُه التضييقُ بالنظام أو
 * تصفّحُه كاملاً، لا بحثٌ أعمق.
 */
export const SEARCH_DEPTH = 100;

/** معرّفاتٌ في عبارة `IN` الواحدة — دون سقف D1 للمعاملات المربوطة (مئة) مع شروط النطاق. */
const IN_CHUNK = 50;

export interface LegalSearchOptions extends LegalFilters {
  limit?: number;
  /**
   * بحثٌ لفظيّ وحده — بلا تضمينٍ ولا نداءِ نموذج.
   *
   * لشاشات البحث المباشر: يبحث المستخدم بكلماته في محتوىً مفهرس، ولا حاجة
   * فيه إلى نموذج ولا كلفةَ نداءٍ ولا تأخيرَه. والاسترجاع للمحادثة يبقى
   * هجيناً كما هو.
   */
  lexicalOnly?: boolean;
  /**
   * متجه الاستعلام محسوباً سلفاً.
   *
   * للنداء الذي يبحث في المصدرين بالاستعلام نفسه (`retrieve`): تضمينه مرّة
   * وتمريره أرخص من حسابه في كل مسار — وهو استدعاء شبكة لا حساب محلي.
   */
  queryVector?: number[];
  /** يُبلَّغ بما رجع من كل مسار وبما تعطّل منه — لأثر الاسترجاع (`lib/research/trace.ts`). */
  onSignal?: (signal: { stage: string; count?: number; error?: string }) => void;
}

/**
 * بحث هجين: دلاليّ على المتجهات + لفظيّ على النصّ المطبَّع، ثم دمج الرتب.
 *
 * الدمج بـRRF لا بجمع الدرجات: درجة التشابه الجيبي ودرجة bm25 مقياسان
 * مختلفان لا يُجمعان، وتطبيعهما يدوياً يتغيّر بتغيّر التوزيع. أما الرتب
 * فمقارنتها صحيحة دائماً.
 *
 * وكل مسار من المسارين يحمل شرط السريان في SQL نفسه — لا بعده.
 */
export async function searchLegal(env: Env, query: string, opts: LegalSearchOptions = {}): Promise<LegalHit[]> {
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), SEARCH_DEPTH);
  // رقمُ المادة محلولاً بعلامات وثيقته قبل كل مسار (§3-١٣): التصفيةُ والاستدعاءُ والترجيح بشرطٍ واحد.
  if (opts.articleNo && opts.lawId && !opts.articleRequest) {
    opts = { ...opts, articleRequest: await resolveArticleRequest(env, opts.lawId, opts.articleNo) };
  }
  // «اليوم» مرّةً للبحث كلِّه: يمرّ في `opts` إلى الأجزاء والأخوات والمرفقات.
  opts = { ...opts, today: opts.today ?? riyadhToday() };
  const filters = buildFilters(opts);
  // أربعةُ أضعاف المطلوب مرشّحين حتى خمسين — كما كان لكل نداءٍ في المنصة. وما
  // طلب أكثر من خمسين (خادم MCP) فمرشّحوه بعدده: لا يُرتَّب ما لم يُسترجع.
  const candidates = Math.max(Math.min(limit * 4, 50), limit);

  const lists: { name: string; hits: LegalHit[] }[] = [];

  // استعلامٌ بلا نصّ: تصفّحٌ بالبيانات الوصفية وحدها (مادة بعينها، نظام بعينه).
  if (!query.trim()) {
    if (!opts.lawId && !opts.articleNo && !opts.docType && !opts.issueKey) return [];
    const rows = await env.DB.prepare(
      `SELECT ${HIT_COLUMNS} FROM legal_chunks c WHERE 1 = 1${filters.sql}
       ORDER BY c.law_id, c.seq LIMIT ?`
    )
      .bind(...filters.binds, limit)
      .all<HitRow>();
    const hits = (rows.results ?? []).map((r, i) => ({ ...toHit(r), score: 1 / (RRF_K + i), signals: ['metadata'] }));
    return withParts(env, hits, opts);
  }

  const articleInQuery = opts.articleNo
    ? (opts.articleRequest ?? articleRequest(opts.articleNo))
    : articleFromQuery(query);

  // ── المسار اللفظي ──
  const match = ftsMatchExpression(query);
  if (match) {
    try {
      const rows = await env.DB.prepare(
        `SELECT ${HIT_COLUMNS}, bm25(legal_fts) AS lex
         FROM legal_fts JOIN legal_chunks c ON c.seq = legal_fts.rowid
         WHERE legal_fts MATCH ?${filters.sql}
         ORDER BY lex ASC LIMIT ?`
      )
        .bind(match, ...filters.binds, candidates)
        .all<HitRow>();
      lists.push({ name: 'lexical', hits: (rows.results ?? []).map(toHit) });
      opts.onSignal?.({ stage: 'lexical', count: rows.results?.length ?? 0 });
    } catch (e: any) {
      // فهرس لفظي غير مهيّأ (هجرة لم تُطبَّق بعد) — يبقى الدلاليّ وحده.
      opts.onSignal?.({ stage: 'lexical', error: String(e?.message ?? e) });
    }
  }

  // ── المسار اللفظي على الجذوع ──
  // «العامل» لا يطابق «للعامل» في الفهرس الأول. ونتائجُ هذا الفهرس تُلحق بقائمة
  // الأول بعد آخرها: ما وجده الأول يبقى في ترتيبه، والجذوعُ تزيد ما فاته وحده.
  const stemMatch = stemMatchExpression(query);
  if (stemMatch) {
    try {
      const rows = await env.DB.prepare(
        `SELECT ${HIT_COLUMNS}, bm25(legal_fts_stem) AS lex
         FROM legal_fts_stem JOIN legal_chunks c ON c.seq = legal_fts_stem.rowid
         WHERE legal_fts_stem MATCH ?${filters.sql}
         ORDER BY lex ASC LIMIT ?`
      )
        .bind(stemMatch, ...filters.binds, candidates)
        .all<HitRow>();
      const extra = (rows.results ?? []).map(toHit);
      const lexical = lists.find((l) => l.name === 'lexical');
      const have = new Set((lexical?.hits ?? []).map((h) => h.seq));
      const added = extra.filter((h) => !have.has(h.seq));
      if (lexical) lexical.hits.push(...added);
      else if (added.length) lists.push({ name: 'lexical', hits: added });
      opts.onSignal?.({ stage: 'stem', count: added.length });
    } catch (e: any) {
      // الهجرة 0037 لم تُطبَّق بعد — يبقى الفهرس الأول وحده.
      opts.onSignal?.({ stage: 'stem', error: String(e?.message ?? e) });
    }
  }

  // ── المسار الدلالي ──
  if (!env.VECTORIZE && !opts.lexicalOnly) opts.onSignal?.({ stage: 'semantic', error: 'VECTORIZE غير مربوط' });
  if (env.VECTORIZE && !opts.lexicalOnly) {
    try {
      // الاستعلام يُضمَّن كما كتبه صاحبه لا مطبَّعاً: النموذج يفهم الصرف
      // العربي، والتطبيع يمحو منه ما يستفيد منه. التطبيع للفظيّ وحده.
      const vector = opts.queryVector ?? (await embed(env, query));
      const res = await env.VECTORIZE.query(vector, { topK: candidates, returnMetadata: 'none' });
      const seqs: number[] = [];
      for (const m of res.matches ?? []) {
        const seq = seqFromVectorId(m.id);
        if (seq !== null) seqs.push(seq);
      }
      if (seqs.length) {
        // على دفعات: مئةُ مرشّحٍ مع شروط النطاق تتجاوز سقف المعاملات في العبارة الواحدة.
        const bySeq = new Map<number, LegalHit>();
        for (let i = 0; i < seqs.length; i += IN_CHUNK) {
          const slice = seqs.slice(i, i + IN_CHUNK);
          const rows = await env.DB.prepare(
            `SELECT ${HIT_COLUMNS} FROM legal_chunks c WHERE c.seq IN (${slice.map(() => '?').join(',')})${filters.sql}`
          )
            .bind(...slice, ...filters.binds)
            .all<HitRow>();
          for (const r of rows.results ?? []) bySeq.set(r.seq, toHit(r));
        }
        // الترتيب من الفهرس المتجهي، والتصفية من SQL: ما سقط بالشرط لا يعود.
        const ordered: LegalHit[] = [];
        for (const seq of seqs) {
          const hit = bySeq.get(seq);
          if (hit) ordered.push(hit);
        }
        lists.push({ name: 'semantic', hits: ordered });
      }
      opts.onSignal?.({ stage: 'semantic', count: seqs.length });
    } catch (e: any) {
      // الفهرس المتجهي أو نموذج التضمين غير متاح — يبقى اللفظيّ وحده.
      opts.onSignal?.({ stage: 'semantic', error: String(e?.message ?? e) });
    }
  }

  // ── استدعاء مادة بعينها ──
  // «المادة 74 من نظام العمل» مع حصر النظام: المطلوب معروف بلا ترجيح.
  if (articleInQuery && opts.lawId) {
    // الاستدعاء بالرقم بشرطه نفسه في كل مسار: بالرقمين، وبلا ملحقٍ ولا مرفقٍ
    // ولا «مكرر» لم يُطلب — انظر `articleNoClause`.
    const scope = buildFilters({ ...opts, articleNo: null });
    const byNo = articleNoClause(articleInQuery);
    const exact = await env.DB.prepare(
      `SELECT ${HIT_COLUMNS} FROM legal_chunks c WHERE ${byNo.sql}${scope.sql} ORDER BY c.seq LIMIT ${articleInQuery.seqs ? LABEL_SEQS_MAX : 20}`
    )
      .bind(...byNo.binds, ...scope.binds)
      .all<HitRow>();
    if (exact.results?.length) {
      // استدعاءُ رقمٍ يردّ كل من يحمله: أخواتُ المادة تُضمّ هنا لا في الواجهة،
      // وإلا اختفت المادة المضافة بمرسومٍ معدِّل من نتائج كل مسار آخر.
      //
      // والضمّ بنطاق النظام لا بنطاق الرقم: أختُ المادة قد تُكتب «233 مكرر»
      // فلا تطابق الرقم، وإنما يجمعها `duplicate_of` وحده. ومعها مرفقاتُها.
      const siblings = await expandDuplicates(env, exact.results.map(toHit), { ...opts, articleNo: null });
      const hits = await withAttachments(env, siblings, { ...opts, articleNo: null });
      lists.push({ name: 'article', hits });
    }
  }

  // وجزءُ المادة لا يُعرض وحده (§5-8): يُتمّ بعد الدمج بأجزاء مادته في موضعه.
  return withParts(env, fuse(lists, articleInQuery, limit), opts);
}

/** دمج القوائم المرتّبة بـRRF، مع ترجيح مطابقة رقم المادة. */
function fuse(lists: { name: string; hits: LegalHit[] }[], article: ArticleRequest | null, limit: number): LegalHit[] {
  const merged = new Map<number, LegalHit>();

  for (const list of lists) {
    list.hits.forEach((hit, rank) => {
      const existing = merged.get(hit.seq);
      const target = existing ?? hit;
      if (!existing) merged.set(hit.seq, target);
      target.score += 1 / (RRF_K + rank);
      target.signals.push(list.name);
    });
  }

  if (article) {
    // الترجيحُ بالشرط الذي يُستدعى به: الملحق لا يُرجَّح برقمه الاصطلاحيّ،
    // والمرفق يرتفع مع مادته لا برقمها، ومادة «مكرر» لا ترتفع برقم أصلها.
    for (const hit of merged.values()) {
      if (matchesArticle(hit, article)) {
        hit.score += ARTICLE_BOOST;
        if (!hit.signals.includes('article')) hit.signals.push('article');
      }
    }
  }

  return Array.from(merged.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

// ── استدعاءات مباشرة بالبيانات الوصفية ──

/**
 * مادة بعينها في نظام بعينه — **وكلُّ من يحمل رقمها**.
 *
 * المواد المضافة بمراسيم معدِّلة تحمل أرقام موادّ قائمة، فيصير في النظام
 * موضعان بالرقم نفسه. وردُّ الأول وحده يُخفي الثاني بلا أثر — وهو مادةٌ
 * نظامية سارية لا تكرارٌ يُهمَل.
 */
export async function getArticle(
  env: Env,
  opts: {
    lawId: string;
    articleNo: string;
    includeRepealed?: boolean;
    includeDefective?: boolean;
    docType?: string | null;
  }
): Promise<LegalHit[]> {
  const scope: LegalFilters = {
    lawId: opts.lawId,
    docType: opts.docType ?? null,
    withRegulations: false,
    includeRepealed: opts.includeRepealed,
    includeDefective: opts.includeDefective,
    today: riyadhToday(),
  };
  const request = await resolveArticleRequest(env, opts.lawId, opts.articleNo);
  const filters = buildFilters({ ...scope, articleNo: opts.articleNo, articleRequest: request });
  // بنودُ مادةٍ كاملة بعلاماتها قد تتجاوز العشرة (§3-١٣) — وما سواها يبقى بسقفه.
  const cap = request.seqs ? LABEL_SEQS_MAX : 10;
  const rows = await env.DB.prepare(
    `SELECT ${HIT_COLUMNS} FROM legal_chunks c WHERE 1 = 1${filters.sql} ORDER BY c.seq LIMIT ${cap}`
  )
    .bind(...filters.binds)
    .all<HitRow>();
  // الضمّ بنطاق النظام لا بنطاق الرقم: أخوات المادة قد تحمل أرقاماً مختلفة
  // في `article_no` وتجمعها `duplicate_of` وحدها. ومرفقاتُها معها بعدها.
  const siblings = await expandDuplicates(env, (rows.results ?? []).map(toHit), scope);
  // وأجزاءُ المادة المقسّمة كلُّها مرتّبةً بـ`part` (§5-8) — لا ما بلغه السقف.
  return withAttachments(env, await withParts(env, siblings, scope), scope);
}

/**
 * مقاطعُ بمفاتيحها الداخلية، بترتيبها — بالتصفية الافتراضية نفسها، وبأجزاء موادّها.
 * لتتبّع الإحالات (`legal_article_links.to_seq`): المحال إليه الملغى لا يعود منها.
 */
export async function getHitsBySeqs(env: Env, seqs: number[]): Promise<LegalHit[]> {
  const unique = [...new Set(seqs)].slice(0, 90);
  if (!unique.length) return [];
  const today = riyadhToday();
  const filters = buildFilters({ today });
  const rows = await env.DB.prepare(
    `SELECT ${HIT_COLUMNS} FROM legal_chunks c WHERE c.seq IN (${unique.map(() => '?').join(',')})${filters.sql}`
  )
    .bind(...unique, ...filters.binds)
    .all<HitRow>();
  const bySeq = new Map((rows.results ?? []).map((r) => [r.seq, toHit(r)]));
  const ordered = unique.map((s) => bySeq.get(s)).filter((h): h is LegalHit => !!h);
  return withParts(env, ordered, { today });
}

/**
 * مادةُ التعريفات في نظام — «يُقصد بالألفاظ والعبارات الآتية…».
 *
 * الحكم يُقرأ بمعاني ألفاظه، والمعاني في مادة التعريفات لا في مادة الحكم.
 */
export async function getDefinitionsArticle(env: Env, lawId: string): Promise<LegalHit | null> {
  const today = riyadhToday();
  const filters = buildFilters({ lawId, withRegulations: false, today });
  const row = await env.DB.prepare(
    `SELECT ${HIT_COLUMNS} FROM legal_chunks c
     WHERE (c.text_norm LIKE '%يقصد بالالفاظ%' OR c.text_norm LIKE '%يقصد بالكلمات%'
            OR c.text_norm LIKE '%يقصد بالعبارات%' OR c.text_norm LIKE '%يقصد بالمصطلحات%')${filters.sql}
     ORDER BY c.seq LIMIT 1`
  )
    .bind(...filters.binds)
    .first<HitRow>();
  if (!row) return null;
  return (await withParts(env, [toHit(row)], { lawId, today }))[0] ?? null;
}

/** مقطع بمعرّفه. التصفية سارية هنا أيضاً — الاستشهاد لا يستثنى من الشرط. */
export async function getChunkById(
  env: Env,
  id: string,
  includeRepealed = false,
  includeDefective = false
): Promise<LegalHit | null> {
  const filters = buildFilters({ includeRepealed, includeDefective });
  const row = await env.DB.prepare(
    `SELECT ${HIT_COLUMNS} FROM legal_chunks c WHERE c.id = ?${filters.sql} LIMIT 1`
  )
    .bind(canonicalKey(id), ...filters.binds)
    .first<HitRow>();
  return row ? toHit(row) : null;
}

/**
 * مقاطعُ بمعرّفاتها في نداءاتٍ قليلة لا نداءٍ لكلٍّ — بترتيب المعرّفات، وما حُجب
 * أو لم يوجد يسقط. بشرط `getChunkById` نفسه.
 */
export async function getChunksByIds(env: Env, ids: string[], includeRepealed = false): Promise<LegalHit[]> {
  const unique = [...new Set(ids.map(canonicalKey))];
  const filters = buildFilters({ includeRepealed });
  const byId = new Map<string, LegalHit>();
  for (let i = 0; i < unique.length; i += IN_CHUNK) {
    const slice = unique.slice(i, i + IN_CHUNK);
    const rows = await env.DB.prepare(
      `SELECT ${HIT_COLUMNS} FROM legal_chunks c WHERE c.id IN (${slice.map(() => '?').join(',')})${filters.sql}`
    )
      .bind(...slice, ...filters.binds)
      .all<HitRow>();
    for (const r of rows.results ?? []) byId.set(r.id, toHit(r));
  }
  return unique.map((id) => byId.get(id)).filter((h): h is LegalHit => !!h);
}

/**
 * لماذا غابت مادةٌ عن استدعائها بمعرّفها — ليُقال السبب لا «غير موجودة».
 *
 * بالشرط نفسه الذي يحجبها لا بأعمدةٍ تُقرأ من جديد: مادةٌ حلّ تاريخ إلغائها
 * المجدول (§6-8) ملغاةٌ اليوم وعمودُها يقول «نافذ»، فقراءةُ العمود وحده كانت
 * تقول عنها «بانتظار المراجعة». وما ليس ملغى فحجبُه للمراجعة.
 */
export async function hiddenReason(env: Env, id: string): Promise<'missing' | 'repealed' | 'review'> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const row = await env.DB.prepare(`SELECT NOT (${effectiveSql(today)}) AS repealed FROM legal_chunks c WHERE c.id = ?`)
    .bind(canonicalKey(id))
    .first<{ repealed: number }>();
  if (!row) return 'missing';
  return row.repealed ? 'repealed' : 'review';
}

/**
 * معرّف النظام من عنوانه — لاستشهادٍ لا يحمل إلا العنوان.
 *
 * استشهادات المحادثات القديمة حُفظت بعنوان النظام ورقم المادة وحدهما، بلا
 * معرّف يفتح المادة. وهذا يردّ المعرّف من العنوان **بمطابقةٍ تامّة لا
 * تقريبية**: نظامان يتشابه عنوانهما ولا يتطابق مادتان مختلفتان، وفتحُ
 * الأقرب شكلاً استشهادٌ بغير ما استُند إليه — وهو أسوأ من ألّا يُفتح شيء.
 */
export async function resolveLawByTitle(
  env: Env,
  title: string
): Promise<{ lawId: string | null; ambiguous: boolean }> {
  const clean = canonicalKey(title);
  if (!clean) return { lawId: null, ambiguous: false };
  const rows = await env.DB.prepare(
    'SELECT DISTINCT law_id FROM legal_chunks WHERE law_title = ? AND law_id IS NOT NULL LIMIT 2'
  )
    .bind(clean)
    .all<{ law_id: string }>();
  const found = rows.results ?? [];
  /* ونظامان باسمٍ واحد لا يُختار أحدهما (§7-2): النظام اللاغي وخلفُه قد
     يجتمعان بالاسم نفسه، والفرق بينهما أداةُ الإصدار وتاريخه — ولا يحملهما
     استشهادٌ حُفظ بالاسم وحده. فيُقال إن الاسم يطابق نظامين، ولا يُفتح أيٌّ. */
  if (found.length > 1) return { lawId: null, ambiguous: true };
  return { lawId: found[0]?.law_id ?? null, ambiguous: false };
}

/**
 * نافذة التعديلات ونصُّ المادة السابق — بطلبٍ صريح وحده.
 *
 * التصنيف الآلي يقترح ولا يقرّر، وهذا ما يرجع إليه المراجع البشري: النصّ
 * الخام كما ورد في المصدر بلا إعادة سحب. وهو خارج نتائج البحث عمداً — حملُه
 * في كل نتيجة ثمنٌ بلا مقابل، وعرضُه مكان النصّ النافذ خطأ.
 */
export interface ChunkAmendment {
  id: string;
  amendment_kind: string | null;
  amendment_applied: number;
  amendment_instrument: string | null;
  amended_on: string | null;
  amendments_count: number | null;
  amendments_raw: string | null;
  amend_note: string | null;
  text_superseded: string | null;
  source_url: string | null;
  /** الخطّ الزمني: نسخُ النصّ مرتَّبةً، وآخرها المعتمد. */
  versions: TextVersion[];
  /** سجلّ التعديلات مفكَّكاً: عمليةٌ لكل حدث بما طُبِّق وما تُخطّي وسببه. */
  events: AmendmentEvent[];
  /** كيف رُبطت نوافذ التعديل: رقم · عنوان · ترتيب — للتدقيق لا للعرض (§3-11). */
  amend_link: string | null;
  /** أدوات إصدار النظام كلُّها: مرسومٌ وقرارُ مجلس وزراء معاً (§3-10). */
  instruments: { type: string | null; no: string | null; date_hijri: string | null; raw: string | null }[];
  /**
   * الاعتماد الذي أسقطته دفعةٌ غيّرت النصّ (§6-6) — ومعه النصُّ الذي اعتُمد.
   * `null` إن لم يسقط اعتمادٌ عن هذه المادة.
   */
  prior_review: {
    status: string;
    by: string | null;
    at: number | null;
    text: string | null;
    note: string | null;
  } | null;
}

export async function getChunkAmendment(env: Env, id: string): Promise<ChunkAmendment | null> {
  const row = await env.DB.prepare(
    `SELECT id, amendment_kind, amendment_applied, amendment_instrument, amended_on,
            amendments_count, amendments_raw, amend_note, text_superseded, source_url,
            text_versions, amendment_events, amend_link, instruments,
            prior_review_status, prior_reviewed_by, prior_reviewed_at, prior_review_text, prior_review_note
     FROM legal_chunks WHERE id = ? LIMIT 1`
  )
    .bind(canonicalKey(id))
    .first<
      Omit<ChunkAmendment, 'versions' | 'events' | 'instruments' | 'prior_review'> & {
        text_versions: string | null;
        amendment_events: string | null;
        instruments: string | null;
        prior_review_status: string | null;
        prior_reviewed_by: string | null;
        prior_reviewed_at: number | null;
        prior_review_text: string | null;
        prior_review_note: string | null;
      }
    >();
  if (!row) return null;

  // نصٌّ محفوظٌ لا يُفكّ إلا هنا: المصفوفتان تُقرآن عند فتح المادة وحدها،
  // ولا تُصفّى بهما ولا تُرتَّب. وما تعذّر فكُّه يعود فارغاً لا يُسقط النافذة:
  // بطاقةٌ بلا خطٍّ زمنيّ خيرٌ من مادةٍ لا تُفتح.
  const parse = <T>(raw: string | null): T[] => {
    if (!raw) return [];
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? (v as T[]) : [];
    } catch {
      return [];
    }
  };

  const {
    text_versions, amendment_events, instruments,
    prior_review_status, prior_reviewed_by, prior_reviewed_at, prior_review_text, prior_review_note,
    ...rest
  } = row;
  return {
    ...rest,
    versions: parse<TextVersion>(text_versions),
    events: parse<AmendmentEvent>(amendment_events),
    instruments: parse<ChunkAmendment['instruments'][number]>(instruments),
    prior_review: prior_review_status
      ? {
          status: prior_review_status,
          by: prior_reviewed_by,
          at: prior_reviewed_at,
          text: prior_review_text,
          note: prior_review_note,
        }
      : null,
  };
}

// ── وحدة المراجعة ──
//
// **الفصل التام.** المواد الجاهزة تدخل الاسترجاع فور الاستيراد، والموسومة
// تنتظر هنا. والمراجعة لا توقف شيئاً: خمسة آلاف مادة تعمل بينما الطابور
// ممتلئ، وهو جوهر هذه الوحدة لا أثرٌ جانبيّ لها.

/**
 * الطوابير — كلٌّ يُعرَّف بشرطه على الحقول لا بقائمة موادّ ثابتة.
 *
 * ولذلك يتوسّع بلا حدّ: نظامٌ يُستورد غداً تدخل مواده الموسومة طوابيرها
 * تلقائياً، وعدّادُ كل طابور استعلامٌ حيّ يُحسب عند فتح الصفحة لا رقمٌ
 * مكتوب. والترتيب هنا هو ترتيب الأولوية: ما يُفسد الاسترجاع أوّلاً.
 *
 * والطوابير غير متنافية: مادةٌ مكرّرة الرقم قد تكون «غير مصنَّفة» أيضاً،
 * فتظهر في الطابورين وتخرج منهما معاً بأوّل قرار. وحصرُها في طابورٍ واحد
 * يُخفي عن المراجع أحدَ سببَي إحالتها.
 */
export const REVIEW_QUEUES = [
  { key: 'duplicate', sql: 'c.is_duplicate = 1' },
  {
    key: 'truncated',
    // نصٌّ أقصر من نصف سابقه: اقتطاعٌ في السحب غالباً لا اختصارٌ بمرسوم.
    sql: 'c.text_superseded IS NOT NULL AND LENGTH(c.text) * 2 < LENGTH(c.text_superseded)',
  },
  {
    key: 'preamble',
    // ديباجةُ المرسوم تسرّبت إلى متن المادة. تُطابَق على النصّ المطبَّع، فما
    // كُتب مشكولاً يُطابَق كما يُطابَق المجرَّد.
    sql: `(c.text_norm LIKE '%بموجب المرسوم%' OR c.text_norm LIKE '%لتكون بالنص%')`,
  },
  { key: 'partial', sql: 'c.amendment_kind_norm = ?', bind: normalizeArabic('تعديل جزئي') },
  { key: 'collective', sql: 'c.amendment_kind_norm = ?', bind: normalizeArabic('تعديل جماعي') },
  { key: 'addition', sql: 'c.amendment_kind_norm = ?', bind: normalizeArabic('إضافة') },
  { key: 'unclassified', sql: 'c.amendment_kind_norm = ?', bind: normalizeArabic('غير مصنَّف') },
] as const;

export type ReviewQueueKey = (typeof REVIEW_QUEUES)[number]['key'];

/**
 * شرط دخول الطابور أصلاً.
 *
 * **والملغاة لا تدخله.** الإلغاء قرارٌ نظاميّ موثَّق في نافذة التعديلات لا
 * اجتهادٌ يُراجَع، وإدخالُ مئةٍ وخمسٍ وسبعين مادةً ملغاة يُغرق المراجع بما
 * لا فائدة في مراجعته — ويُخفي تحته ما يستحقّها.
 */
const inQueueSql = (today: string) =>
  `c.needs_review = 1 AND c.review_status = '${REVIEW_PENDING}' AND (${effectiveSql(today)})`;

/** ما خرج من الطابور بقرار: منجَزُ العدّاد. */
const queueDoneSql = (today: string) =>
  `c.needs_review = 1 AND c.review_status <> '${REVIEW_PENDING}' AND (${effectiveSql(today)})`;

/**
 * المادة خارج الاسترجاع بإلغائها — نقيضُ `effectiveSql` بعينه.
 *
 * عدُّ الملغاة يقرأ الشرط نفسه الذي يُصفّى به، لا حقلاً واحداً من ثلاثة: مادةٌ
 * من نظامٍ لاغٍ حالُها «ملغى» و`is_repealed` فيها صفر، وعدٌّ على الثاني وحده
 * يقول «لا ملغاة» والبحث لا يجدها.
 */
const repealedSql = (today: string) => `NOT (${effectiveSql(today)})`;

export interface ReviewFilters {
  /** حصر المراجعة في نظامٍ واحد — أسرع وأدقّ، فالذهن يبقى في موضوع واحد. */
  lawId?: string | null;
  /** دفعة الاستيراد: مراجعة ما استُورد حديثاً وحده. */
  capturedAt?: string | null;
  docType?: string | null;
  /**
   * نوع التعديل كما ورد في الملف (§6-3) — مرشّحٌ تشغيليّ فوق الطوابير.
   *
   * مفرداتُ الأنواع تتغيّر بين إصدارات الوثيقة («تعديل فقرة» و«إضافة مادة» في
   * السادس لم تكن)، والطوابير مسمّاةٌ بأنواعٍ بعينها. فالمرشّح يقرأ الأنواع من
   * القاعدة، فلا يبقى نوعٌ جديد بلا طريقٍ إليه.
   */
  amendmentKind?: string | null;
}

function reviewFilterSql(f: ReviewFilters): { sql: string; binds: unknown[] } {
  const clauses: string[] = [];
  const binds: unknown[] = [];
  if (f.lawId) {
    clauses.push('c.law_id = ?');
    binds.push(f.lawId);
  }
  if (f.capturedAt) {
    clauses.push('c.captured_at = ?');
    binds.push(f.capturedAt);
  }
  if (f.docType) {
    clauses.push('c.doc_type = ?');
    binds.push(f.docType);
  }
  if (f.amendmentKind) {
    // مطبَّعاً كالطوابير: «غير مصنَّف» تُكتب بالشدّة وبدونها.
    clauses.push('c.amendment_kind_norm = ?');
    binds.push(normalizeArabic(f.amendmentKind));
  }
  return { sql: clauses.length ? ` AND ${clauses.join(' AND ')}` : '', binds };
}

/**
 * أنواعُ التعديل في الطابور — حيّةً من القاعدة، لقائمة المرشّح.
 *
 * بعددِ ما ينتظر من كلٍّ، وباللفظ كما ورد: التصنيف تصنيفُ المصدر لا تصنيفُنا.
 */
export async function listReviewKinds(
  env: Env,
  filters: ReviewFilters = {}
): Promise<{ kind: string; pending: number }[]> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const f = reviewFilterSql({ ...filters, amendmentKind: null });
  const rows = await env.DB.prepare(
    `SELECT MAX(c.amendment_kind) AS kind, COUNT(*) AS pending
     FROM legal_chunks c
     WHERE ${inQueueSql(today)} AND c.amendment_kind_norm IS NOT NULL AND c.amendment_kind_norm <> ''${f.sql}
     GROUP BY c.amendment_kind_norm
     ORDER BY pending DESC, kind`
  )
    .bind(...f.binds)
    .all<{ kind: string; pending: number }>();
  return rows.results ?? [];
}

function queueClause(key: ReviewQueueKey): { sql: string; binds: unknown[] } {
  const q = REVIEW_QUEUES.find((x) => x.key === key);
  if (!q) return { sql: '', binds: [] };
  return { sql: ` AND ${q.sql}`, binds: 'bind' in q && q.bind ? [q.bind] : [] };
}

export interface QueueCount {
  key: string;
  pending: number;
  done: number;
}

/** عدّادات الطوابير — استعلامٌ حيّ عند كل فتح، لا رقمٌ محفوظ. */
export async function reviewQueueCounts(env: Env, filters: ReviewFilters = {}): Promise<QueueCount[]> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const f = reviewFilterSql(filters);
  const out: QueueCount[] = [];
  for (const q of REVIEW_QUEUES) {
    const binds = 'bind' in q && q.bind ? [q.bind] : [];
    const row = await env.DB.prepare(
      `SELECT SUM(CASE WHEN ${inQueueSql(today)} THEN 1 ELSE 0 END) AS pending,
              SUM(CASE WHEN ${queueDoneSql(today)} THEN 1 ELSE 0 END) AS done
       FROM legal_chunks c WHERE ${q.sql}${f.sql}`
    )
      .bind(...binds, ...f.binds)
      .first<{ pending: number | null; done: number | null }>();
    out.push({ key: q.key, pending: row?.pending ?? 0, done: row?.done ?? 0 });
  }
  return out;
}

/**
 * مواد طابورٍ بعينه، أو الطابور كلَّه إن لم يُسمَّ.
 *
 * وأخوات الرقم الواحد تُجلب معاً: الحكم عليها لا يصحّ إلا مجتمعة — أهي مادةٌ
 * مضافة مشروعة أم خطأ تقطيع؟ لا يُعرف إلا بقراءة الاثنتين.
 */
export async function listReviewQueue(
  env: Env,
  opts: ReviewFilters & { queue?: ReviewQueueKey | null; offset?: number; limit?: number } = {}
): Promise<{ articles: LegalHit[]; total: number }> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const limit = Math.min(Math.max(opts.limit ?? 25, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);
  const f = reviewFilterSql(opts);
  const q = opts.queue ? queueClause(opts.queue) : { sql: '', binds: [] };
  const where = `${inQueueSql(today)}${f.sql}${q.sql}`;
  const binds = [...f.binds, ...q.binds];

  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM legal_chunks c WHERE ${where}`)
    .bind(...binds)
    .first<{ n: number }>();

  const rows = await env.DB.prepare(
    /* الترتيب بالخطورة قبل الترتيب بالموضع.
     *
     * المعطوب أوّلاً — نصٌّ لا يُقرأ محجوبٌ عن الباحث حتى يُبتّ فيه، فكلُّ
     * يومٍ يبقى فيه يومٌ تغيب فيه المادة. ثم الموسوم بتحذير — نصُّه قائم
     * والباحث يراه، فتأخيرُه أهون. ثم البقيّة بترتيب النظام.
     *
     * ولولا هذا لبقي الطابور مرتَّباً بالمعرّف، فيقضي المراجع جلسته في
     * تعديلاتٍ جماعية بينما مادةٌ تسرّبت إليها ديباجةٌ تنتظر في آخره. */
    `SELECT ${HIT_COLUMNS} FROM legal_chunks c WHERE ${where}
     ORDER BY c.has_defect DESC,
              CASE WHEN c.retrieval_status = '${RETRIEVAL_WARNING}' THEN 0 ELSE 1 END,
              c.law_id, c.seq
     LIMIT ? OFFSET ?`
  )
    .bind(...binds, limit, offset)
    .all<HitRow>();

  // أخوات الرقم تُضمّ بلا تصفية الطابور: أختُ المادة قد تكون معتمَدةً سلفاً،
  // والحكم على أختها لا يصحّ بغيابها.
  const articles = await expandDuplicates(env, (rows.results ?? []).map(toHit), {
    includeRepealed: true,
    includeDefective: true,
    today,
  });

  return { articles, total: total?.n ?? 0 };
}

/**
 * سقف ما يُجلب من معرّفات الطابور في نداءٍ واحد.
 *
 * لا لحماية الخادم — المعرّفات صفٌّ واحد لكلٍّ — بل لأن ما فوقه لا يُقرأ عدداً
 * في شاشة: من حدّد عشرة آلاف مادة لم يعد يقرّر، وإنما ضغط زرّاً.
 */
export const QUEUE_IDS_MAX = 5000;

/**
 * معرّفات الطابور كلِّه — لتحديدٍ يشمله لا يشمل صفحته.
 *
 * ويُجلب صريحاً ليعود إلى الخادم صريحاً: القرار يقع على معرّفاتٍ بأعيانها في
 * كل حال، فيبقى كلُّ اعتماد مقيَّداً وحده في سجلّ التدقيق، ويبقى العدد الذي
 * يراه المراجع قبل التأكيد هو العدد الذي يقع عليه القرار.
 *
 * والبديل — أن يقبل المسار «كل ما يطابق الشرط» — يُخفي العدد حتى بعد وقوعه.
 */
export async function listReviewQueueIds(
  env: Env,
  opts: ReviewFilters & { queue?: ReviewQueueKey | null } = {}
): Promise<{ ids: string[]; total: number; truncated: number }> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const f = reviewFilterSql(opts);
  const q = opts.queue ? queueClause(opts.queue) : { sql: '', binds: [] };
  const where = `${inQueueSql(today)}${f.sql}${q.sql}`;
  const binds = [...f.binds, ...q.binds];

  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM legal_chunks c WHERE ${where}`)
    .bind(...binds)
    .first<{ n: number }>();

  const rows = await env.DB.prepare(
    `SELECT c.id FROM legal_chunks c WHERE ${where} ORDER BY c.law_id, c.seq LIMIT ?`
  )
    .bind(...binds, QUEUE_IDS_MAX)
    .all<{ id: string }>();

  const ids = (rows.results ?? []).map((r) => r.id);
  return { ids, total: total?.n ?? 0, truncated: Math.max(0, (total?.n ?? 0) - ids.length) };
}

/**
 * نصّ التضمين المبنيّ من بنية المادة.
 *
 * صيغةٌ واحدة للمستورَد وللمحرَّر: لو بُني المحرَّر بصيغةٍ أخرى لصار جارُه في
 * الفهرس المتجهي مقيساً بمسطرةٍ ثانية، فتتغيّر رتبتُه لسببٍ لا علاقة له بنصّه.
 */
export function buildEmbedText(a: {
  law_title: string | null; instrument: string | null; book: string | null;
  chapter: string | null; article_title: string | null; article_no: string | null; text: string;
  article_label?: string | null; is_annex?: number; is_attachment?: number; is_mukarrar?: number;
}): string {
  // الملحق والمرفق ومادة «مكرر» بعناوينها لا بأرقامها: رقمُ الملحق اصطلاحيّ لا
  // مادةَ به (§3-12)، ورقمُ المرفق و«مكرر» رقمُ مادةٍ أخرى — ومتجهٌ يحمل «المادة
  // 1001» يقرّب الجدول ممّن يبحث عن مادةٍ لا وجود لها.
  const byLabel = !!(a.is_annex || a.is_attachment || a.is_mukarrar);
  const place = byLabel ? a.article_label : a.article_no ? `المادة ${a.article_no}` : '';
  const head = [
    a.law_title,
    a.instrument ? `(${a.instrument})` : '',
    a.book,
    a.chapter,
    a.article_title,
    place,
  ]
    .filter(Boolean)
    .join(' — ');
  return head ? `${head}: ${a.text}` : a.text;
}

export type ReviewAction = 'approve' | 'edit' | 'exclude' | 'defer' | 'note' | 'undo';

const ACTION_STATUS: Record<Exclude<ReviewAction, 'note' | 'undo'>, string> = {
  approve: 'approved',
  edit: 'edited',
  exclude: 'rejected',
  defer: 'deferred',
};

/** صفٌّ يحتاجه قرار المراجعة — ببنيته التي يُبنى منها نصّ التضمين. */
interface ReviewRow {
  id: string; law_id: string | null; law_title: string | null; instrument: string | null;
  book: string | null; chapter: string | null; article_title: string | null; article_no: string | null;
  article_label: string | null; is_annex: number; is_attachment: number; is_mukarrar: number;
  text: string; text_original_import: string | null; review_status: string; review_note: string | null;
  needs_review: number;
  retrieval_status: string; retrieval_warning: string | null;
  has_amendments: number; amendment_applied: number;
  law_pending: number; law_effective_from: string | null;
  text_versions: string | null;
}

/**
 * الخطّ الزمني بعد تحرير النصّ — النسخة المعتمدة تحمل ما يُعرض.
 *
 * القيد الملزم (§3-6): نصُّ النسخة `current` مطابقٌ حرفياً لـ`text`. والتحرير
 * يغيّر `text`، فلو بقي الخطّ الزمني كما ورد لقالت نافذته إن النافذ غير
 * المعروض — وهي بعينها الحال التي يرفض الاستيراد لأجلها السطر. والنصّ الوارد
 * من المصدر محفوظٌ في `text_original_import` لا يضيع.
 */
function withCurrentText(versionsJson: string | null, text: string): string {
  let versions: TextVersion[] = [];
  try {
    const parsed = versionsJson ? JSON.parse(versionsJson) : [];
    if (Array.isArray(parsed)) versions = parsed as TextVersion[];
  } catch {
    versions = [];
  }
  if (!versions.some((v) => v.current)) {
    return JSON.stringify([{ seq: 0, text, label: null, from_instrument: null, from_date: null, current: true }]);
  }
  return JSON.stringify(versions.map((v) => (v.current ? { ...v, text } : v)));
}

export interface ReviewResult {
  ok: boolean;
  error?: string;
  status?: string;
  /** أُعيد بناء نصّ التضمين فصار المقطع ينتظر تضميناً جديداً. */
  reembedded?: boolean;
}

/**
 * قرارُ المراجع على مادة.
 *
 * كل تغيير يُقيَّد في سجلّ التدقيق بقيمته قبل وبعد وصاحبه ووقته: في منتجٍ
 * قانوني يُسأل المرء لاحقاً من أين جاء نصّ مادةٍ في استشارة ومن اعتمده.
 *
 * **والتحرير يُعيد بناء نصّ التضمين ومتجهه.** لولا ذلك لطابق البحثُ النصَّ
 * القديم بينما العرض يُظهر الجديد — وهو عيبٌ خبيث لا يظهر إلا في نتائج بحثٍ
 * غريبة يصعب تفسيرها.
 */
export async function reviewChunk(
  env: Env,
  id: string,
  action: ReviewAction,
  actorId: string,
  opts: { text?: string; note?: string; via?: 'single' | 'bulk' } = {}
): Promise<ReviewResult> {
  const row = await env.DB.prepare(
    `SELECT id, law_id, law_title, instrument, book, chapter, article_title, article_no,
            article_label, is_annex, is_attachment, is_mukarrar,
            text, text_original_import, review_status, review_note, needs_review,
            retrieval_status, retrieval_warning, has_amendments, amendment_applied,
            law_pending, law_effective_from, text_versions
     FROM legal_chunks WHERE id = ?`
  )
    .bind(id)
    .first<ReviewRow>();
  if (!row) return { ok: false, error: 'المادة غير موجودة' };

  const now = Date.now();
  const audit: { field: string; from: string | null; to: string | null }[] = [];
  const sets: string[] = [];
  const binds: unknown[] = [];
  let reembedded = false;

  const setText = (text: string) => {
    const embed = buildEmbedText({ ...row, text });
    sets.push(
      'text = ?', 'text_norm = ?', 'embed_text = ?', 'embed_hash = ?', 'text_versions = ?',
      // `embedded_at = NULL` يعيد المقطع إلى طابور التضمين، ويصرّفه النداء
      // الذي يلي الحفظ أو الـCron. وتحديث `text_norm` يُشغّل محفّز الفهرس
      // اللفظي من تلقائه — فالمساران يتجدّدان معاً.
      'embedded_at = NULL'
    );
    binds.push(text, normalizeArabic(text), embed, hashText(embed), withCurrentText(row.text_versions, text));
    audit.push({ field: 'text', from: row.text, to: text });
    reembedded = true;
  };

  if (action === 'note') {
    const note = opts.note?.trim() ?? '';
    sets.push('review_note = ?');
    binds.push(note || null);
    audit.push({ field: 'review_note', from: row.review_note, to: note || null });
  } else if (action === 'undo') {
    // التراجع يُرجع نصّ الاستيراد إن كان قد حُرِّر، ويُعيد المادة إلى الطابور.
    if (row.text_original_import && row.text_original_import !== row.text) {
      setText(row.text_original_import);
      sets.push('text_original_import = NULL');
    }
    sets.push('review_status = ?', 'reviewed_at = NULL', 'reviewed_by = NULL');
    binds.push(REVIEW_PENDING);
    audit.push({ field: 'review_status', from: row.review_status, to: REVIEW_PENDING });
    // وما صُعِّد يعود: التراجع عن الاعتماد تراجعٌ عن دعوى أن النصّ نافذ.
    // والحال التي يعود إليها تُشتقّ من الملف كما اشتُقّت عند الاستيراد — لا
    // من عمودٍ ثانٍ يحفظ ما كانت عليه، فمصدرا حقيقةٍ للحال الواحدة يفترقان.
    if (row.retrieval_status === RETRIEVAL_EFFECTIVE && row.has_amendments && !row.amendment_applied) {
      sets.push('retrieval_status = ?', 'retrieval_warning = ?');
      binds.push(RETRIEVAL_WARNING, AMENDMENT_NOTICE);
      audit.push({ field: 'retrieval_status', from: RETRIEVAL_EFFECTIVE, to: RETRIEVAL_WARNING });
    }
  } else {
    if (action === 'edit') {
      const text = opts.text?.trim() ?? '';
      if (!text) return { ok: false, error: 'نصّ المادة مطلوب' };
      if (text.length > MAX_TEXT_LEN) return { ok: false, error: 'نصّ المادة أطول من الحدّ المسموح' };
      if (text !== row.text) {
        // أصلُ الاستيراد يُكتب مرّةً واحدة: تحريرٌ ثانٍ لا يجعل الأصلَ آخرَ ما
        // حُرِّر، وإلا ضاع ما جاء من المصدر عند ثاني تصحيح.
        if (!row.text_original_import) {
          sets.push('text_original_import = ?');
          binds.push(row.text);
        }
        setText(text);
      }
    }
    const status = ACTION_STATUS[action];
    sets.push('review_status = ?', 'reviewed_at = ?', 'reviewed_by = ?');
    binds.push(status, now, actorId);
    audit.push({ field: 'review_status', from: row.review_status, to: status });

    /* **وتصعيدُ الحال لمن فتح المادة وحده.**
     *
     * إسقاط التحذير دعوى أن النصّ المعروض هو النافذ، ولا تصحّ إلا ممّن قرأ
     * ألواحه الثلاثة. والاعتماد جملةً يُخرج المادة من الطابور — وذاك قرارُ
     * ترتيبِ عمل — ولا يُسقط تحذيراً يقرؤه كلُّ محامٍ بعده. وضغطةٌ واحدة على
     * «تحديد الطابور كلَّه» كانت ستمحو مئتي تحذير بلا فتح مادة. */
    /* **ولا يُسقط المراجعُ تحذيرَ نظامٍ لم يبدأ العمل به.** اعتمادُه يقول إن النصّ
     * المعروض هو ما صدر، ولا يقول إن نظامه نافذ اليوم — ذاك يقوله تاريخُه، ويسقط
     * التحذير به وحده حين يحلّ (§6-8). */
    const lawPendingNow =
      row.law_pending === 1 && (!row.law_effective_from || row.law_effective_from > gregorianToday());
    if (
      opts.via !== 'bulk' &&
      !lawPendingNow &&
      (status === 'approved' || status === 'edited') &&
      row.retrieval_status === RETRIEVAL_WARNING
    ) {
      sets.push('retrieval_status = ?', 'retrieval_warning = NULL');
      binds.push(RETRIEVAL_EFFECTIVE);
      audit.push({ field: 'retrieval_status', from: RETRIEVAL_WARNING, to: RETRIEVAL_EFFECTIVE });
    }
    // **ولا يُكتب `needs_review = 0`.** أثرُ الاعتماد — دخولُ المادة
    // الاسترجاع — يقع بالحال وحدها، وهي وحدها ما يُصفّى به. وكتابةُ الوسم
    // معها تُنشئ مصدرَ حقيقةٍ ثانياً لا يعرف التراجعُ كيف يردّه: يُعيد الحالَ
    // إلى الطابور ويترك الوسمَ مرفوعاً، فتبقى المادة في الاسترجاع بعد
    // التراجع عن اعتمادها. و`needs_review` يبقى ما قاله الملف، فإعادةُ رفعه
    // لا تناقض قراراً وقع.
    if (opts.note !== undefined) {
      const note = opts.note.trim();
      sets.push('review_note = ?');
      binds.push(note || null);
      if ((row.review_note ?? '') !== note) {
        audit.push({ field: 'review_note', from: row.review_note, to: note || null });
      }
    }
  }

  sets.push('updated_at = ?');
  binds.push(now);
  await env.DB.prepare(`UPDATE legal_chunks SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...binds, id)
    .run();

  for (let i = 0; i < audit.length; i += DB_BATCH) {
    await env.DB.batch(
      audit.slice(i, i + DB_BATCH).map((a) =>
        env.DB.prepare(
          `INSERT INTO legal_review_audit (id, chunk_id, law_id, field, old_value, new_value, actor_id, at, via)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(uuid(), id, row.law_id, a.field, a.from, a.to, actorId, now, opts.via ?? 'single')
      )
    );
  }

  const status = audit.find((a) => a.field === 'review_status')?.to ?? row.review_status;
  return { ok: true, status: status ?? undefined, reembedded };
}

export interface ReviewAuditEntry {
  id: string;
  chunk_id: string;
  law_id: string | null;
  field: string;
  old_value: string | null;
  new_value: string | null;
  actor_id: string | null;
  at: number;
  /** `single` قرارٌ فُتحت له المادة · `bulk` اعتُمدت ضمن محدَّدٍ جملةً. */
  via: string | null;
}

/**
 * سقفُ ما يُعتمد جملةً في نداءٍ واحد.
 *
 * بقدر صفحة الطابور لا أكثر: «تحديد الكل» تحدّد ما على الشاشة، فالسقف يقابل
 * ما تراه العين. وسقفٌ أوسع يفتح باباً لاعتماد الطابور كلِّه بنداءٍ واحد —
 * وهو ما لا تراه الشاشة ولا يقرأه أحد.
 */
export const BULK_LIMIT = 50;

export interface BulkResult {
  done: number;
  failed: { id: string; error: string }[];
  reembedded: boolean;
}

/**
 * قرارٌ واحد على موادّ محدَّدة بأعيانها.
 *
 * **بمعرّفاتها لا بشرطٍ يُطابقها.** نداءٌ يقبل «كل الطابور» يعتمد ما لم يُعرض
 * على أحد، والمعرّفات تأتي من صفوفٍ رآها المراجع وأشّر عليها بيده. وكلُّ مادة
 * تمرّ بالمسار المفرد نفسه: تُقيَّد وحدها في سجلّ التدقيق، ويُوسَم قيدُها
 * `bulk` فيُعرف لاحقاً أن الاعتماد وقع جملةً.
 *
 * والتحرير خارج هذا الباب: نصٌّ يُحرَّر يُحرَّر مادةً مادة.
 */
export async function reviewChunks(
  env: Env,
  ids: string[],
  action: Exclude<ReviewAction, 'edit'>,
  actorId: string,
  opts: { note?: string } = {}
): Promise<BulkResult> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  // ما زاد عن السقف يُردّ مذكوراً بمعرّفه لا يُقصّ صامتاً: قصٌّ خفيّ يجعل
  // المراجع يرى «تمّ» وقد بقي نصفُ ما حدّده بلا قرار، ولا شيء يدلّه عليه.
  const over = unique.slice(BULK_LIMIT);
  const failed: { id: string; error: string }[] = over.map((id) => ({
    id,
    error: `تجاوز سقف النداء الواحد (${BULK_LIMIT})`,
  }));
  let done = 0;
  let reembedded = false;
  for (const id of unique.slice(0, BULK_LIMIT)) {
    const res = await reviewChunk(env, id, action, actorId, { note: opts.note, via: 'bulk' });
    if (res.ok) {
      done++;
      reembedded ||= !!res.reembedded;
    } else {
      failed.push({ id, error: res.error ?? 'تعذّر القرار' });
    }
  }
  return { done, failed, reembedded };
}

/** سجلّ التدقيق: لمادةٍ بعينها، أو لآخر ما وقع في المنصة كلّها. */
export async function listReviewAudit(
  env: Env,
  opts: { chunkId?: string | null; limit?: number } = {}
): Promise<ReviewAuditEntry[]> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const rows = opts.chunkId
    ? await env.DB.prepare(
        'SELECT * FROM legal_review_audit WHERE chunk_id = ? ORDER BY at DESC, rowid DESC LIMIT ?'
      )
        .bind(opts.chunkId, limit)
        .all<ReviewAuditEntry>()
    : await env.DB.prepare('SELECT * FROM legal_review_audit ORDER BY at DESC, rowid DESC LIMIT ?')
        .bind(limit)
        .all<ReviewAuditEntry>();
  return rows.results ?? [];
}

export interface ReviewDashboard {
  chunks: number;
  retrievable: number;
  in_queue: number;
  approved: number;
  edited: number;
  rejected: number;
  deferred: number;
  repealed: number;
  last_activity: number | null;
  queues: QueueCount[];
}

/**
 * لوحة الحال: أين وصلت المراجعة، وأيّ طابورٍ يستحقّ الجلسة القادمة.
 *
 * و«الداخلة في الاسترجاع» تُحسب بالشرطين اللذين يُصفّى بهما الاسترجاع نفسه
 * لا بجمعٍ يدويّ — فلو تغيّر أحدهما تغيّر الرقم معه، ولا تقول اللوحة شيئاً
 * لا يقوله البحث.
 */
export async function reviewDashboard(env: Env, filters: ReviewFilters = {}): Promise<ReviewDashboard> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS chunks,
            SUM(CASE WHEN ${effectiveSql(today)} AND ${SOUND_SQL} THEN 1 ELSE 0 END) AS retrievable,
            SUM(CASE WHEN ${inQueueSql(today)} THEN 1 ELSE 0 END) AS in_queue,
            SUM(CASE WHEN c.review_status = 'approved' THEN 1 ELSE 0 END) AS approved,
            SUM(CASE WHEN c.review_status = 'edited' THEN 1 ELSE 0 END) AS edited,
            SUM(CASE WHEN c.review_status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
            SUM(CASE WHEN c.review_status = 'deferred' THEN 1 ELSE 0 END) AS deferred,
            SUM(CASE WHEN ${repealedSql(today)} THEN 1 ELSE 0 END) AS repealed
     FROM legal_chunks c`
  ).first<Omit<ReviewDashboard, 'last_activity' | 'queues'>>();

  const last = await env.DB.prepare('SELECT MAX(at) AS at FROM legal_review_audit').first<{ at: number | null }>();

  return {
    chunks: row?.chunks ?? 0,
    retrievable: row?.retrievable ?? 0,
    in_queue: row?.in_queue ?? 0,
    approved: row?.approved ?? 0,
    edited: row?.edited ?? 0,
    rejected: row?.rejected ?? 0,
    deferred: row?.deferred ?? 0,
    repealed: row?.repealed ?? 0,
    last_activity: last?.at ?? null,
    queues: await reviewQueueCounts(env, filters),
  };
}

/** دفعات الاستيراد المتاحة للترشيح — من `captured_at` كما ورد. */
export async function listCaptureBatches(env: Env): Promise<{ captured_at: string; chunks: number }[]> {
  const rows = await env.DB.prepare(
    `SELECT captured_at, COUNT(*) AS chunks FROM legal_chunks
     WHERE captured_at IS NOT NULL AND captured_at <> ''
     GROUP BY captured_at ORDER BY captured_at DESC LIMIT 50`
  ).all<{ captured_at: string; chunks: number }>();
  return rows.results ?? [];
}

export interface LawSummary {
  law_id: string;
  law_title: string | null;
  parent_law_id: string | null;
  doc_type: string | null;
  /** حالُ النظام من بطاقته كما وردت. */
  law_status: string | null;
  /** النظام كلُّه لاغٍ. */
  law_repealed: number;
  /** لم يبدأ العمل به — مُقيَّماً بتاريخ اليوم (§6-8). */
  law_pending: number;
  law_effective_from: string | null;
  /**
   * في النظام موادُّ «مستبقاة بعد إلغاء النظام» — وهي لا تكون إلا في نظامٍ أُلغي.
   * فوجودُها يقول إن النظام لاغٍ وإن لم يُرفع علمُ إلغائه في بطاقته.
   */
  kept_after_repeal: number;
  /** نوع أداة الإصدار: مرسوم ملكي، قرار مجلس الوزراء… */
  instrument: string | null;
  instrument_no: string | null;
  /** الجهة صاحبة النظام. */
  authority: string | null;
  issue_date: string | null;
  issue_date_hijri: string | null;
  source_url: string | null;
  chunks: number;
  effective: number;
  repealed: number;
  /**
   * الأنظمة التي تخصّها الوثيقة غيرَ نظامها الأصل (`related_law_ids` في ملف
   * الدفعة، §3-13) — قواعد عمل لجنةٍ تفصل في منازعات أنظمة عدة. محفوظٌ في
   * `meta_json` كما ورد، ويُقرأ هنا مصفوفةً أو `null`. لا يجعل الوثيقة لائحةً
   * لأيٍّ منها: يُعرض «يتعلق بـ» في صفحتها، و«وثائق ذات صلة» في صفحة كلٍّ منها.
   */
  related_law_ids?: string[] | null;
}

/** نظامٌ بعنوانه — لسطر «يتعلق بـ». */
export interface LawRef {
  law_id: string;
  law_title: string | null;
}

/** `related_law_ids` من `meta_json` مجمَّعاً: نصُّ مصفوفةٍ أو لا شيء. */
function parseRelatedIds(raw: unknown): string[] | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return null;
    const ids = v.filter((x): x is string => typeof x === 'string' && x.length > 0);
    return ids.length ? ids : null;
  } catch {
    return null;
  }
}

/** أعمدةُ بطاقة النظام مجمَّعةً من موادّه — واحدةٌ لقائمة الأنظمة ولبطاقة نظامٍ بعينه. */
const lawSummarySelect = (today: string) => `SELECT c.law_id AS law_id,
            MAX(c.law_title) AS law_title,
            MAX(c.parent_law_id) AS parent_law_id,
            MAX(c.doc_type) AS doc_type,
            MAX(c.law_status) AS law_status,
            MAX(c.law_repealed) AS law_repealed,
            -- التاريخ يُقيَّم هنا كما يُقيَّم في كل استعلام: نظامٌ حلّ يومُ نفاذه
            -- لا يبقى «لم يبدأ العمل به» حتى تُرفع دفعةٌ تقول ذلك.
            MAX(CASE WHEN c.law_pending = 1
                      AND (c.law_effective_from IS NULL OR c.law_effective_from > ${sqlDay(today)})
                     THEN 1 ELSE 0 END) AS law_pending,
            MAX(c.law_effective_from) AS law_effective_from,
            MAX(c.kept_after_repeal) AS kept_after_repeal,
            MAX(c.instrument) AS instrument,
            MAX(c.instrument_no) AS instrument_no,
            MAX(c.authority) AS authority,
            MAX(c.issue_date) AS issue_date,
            MAX(c.issue_date_hijri) AS issue_date_hijri,
            MAX(c.source_url) AS source_url,
            COUNT(*) AS chunks,
            SUM(CASE WHEN ${effectiveSql(today)} THEN 1 ELSE 0 END) AS effective,
            SUM(CASE WHEN ${repealedSql(today)} THEN 1 ELSE 0 END) AS repealed,
            MAX(json_extract(c.meta_json, '$.related_law_ids')) AS related_law_ids
     FROM legal_chunks c`;

/**
 * الأنظمة المستوردة وحالُ كلٍّ منها.
 *
 * `MAX` على حقول النظام لا لأنها تتفاوت بين مواده — هي واحدة لكلّها — بل
 * لأن التجميع يفرض دالّة. وأوّل ما يتفاوت منها يظهر خللاً في الملف لا هنا.
 */
export async function listLaws(env: Env): Promise<LawSummary[]> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const rows = await env.DB.prepare(
    `${lawSummarySelect(today)}
     WHERE c.law_id IS NOT NULL
     GROUP BY c.law_id
     ORDER BY law_title`
  ).all<LawSummary & { related_law_ids: unknown }>();
  return (rows.results ?? []).map((l) => ({ ...l, related_law_ids: parseRelatedIds(l.related_law_ids) }));
}

/**
 * مواد نظامٍ بعينه، مرتّبةً كما وردت في ملفه.
 *
 * الترتيب بـ`seq` لا برقم المادة: الأرقام نصوصٌ قد تكون «٧٤ مكرر» أو
 * «الأولى»، وترتيبها نصّياً يقلب النظام على قارئه. و`seq` ترتيبُ الاستيراد،
 * وهو ترتيب الملف، وهو ترتيب النظام كما صدر.
 */
/**
 * حصرُ تصفّح النظام في حالٍ واحدة — لمن يسأل «ما الملغى من هذا النظام» أو «ما
 * المعدَّل منه». وكلُّها على المادة نفسها لا على نظامها.
 */
export type LawArticlesOnly = 'repealed' | 'amended' | 'amended_unmerged' | 'scheduled_repeal';

const onlySql = (only: LawArticlesOnly, today: string): string =>
  ({
    repealed: ` AND ${repealedSql(today)}`,
    amended: ' AND c.has_amendments = 1',
    amended_unmerged: ' AND c.has_amendments = 1 AND c.amendment_applied = 0',
    scheduled_repeal: ` AND c.scheduled_repeal_from > ${sqlDay(today)}`,
  })[only];

export async function listLawArticles(
  env: Env,
  lawId: string,
  opts: {
    offset?: number;
    limit?: number;
    includeRepealed?: boolean;
    /**
     * المحجوبة للمراجعة. الافتراضي نعم — لشاشة التصفّح في المنصة (أدناه). وكلُّ
     * مسارٍ يُستشهد بما يقرؤه يمرّر `false`، كخادم MCP: ما لم يره إنسانٌ لا
     * يصل أداةً تستشهد به.
     */
    includeDefective?: boolean;
    only?: LawArticlesOnly | null;
  } = {}
): Promise<{ articles: LegalHit[]; total: number }> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const offset = Math.max(opts.offset ?? 0, 0);
  // المنسوخة والمحجوبة للمراجعة تُعرضان في التصفّح افتراضياً: هذه شاشةُ
  // اطّلاعٍ على النظام كما هو لا مسارُ استشهاد، وإخفاؤهما يجعل ترقيم المواد
  // يقفز بلا تفسير. وشارةُ كلٍّ منهما تقول لماذا لا تصلح للاستشهاد.
  const filters = buildFilters({
    lawId,
    withRegulations: false,
    // حصرُ الملغاة يفتح الأرشيف بطبيعته.
    includeRepealed: opts.only === 'repealed' || opts.includeRepealed !== false,
    includeDefective: opts.includeDefective !== false,
    today,
  });
  const only = opts.only ? onlySql(opts.only, today) : '';

  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM legal_chunks c WHERE 1 = 1${filters.sql}${only}`)
    .bind(...filters.binds)
    .first<{ n: number }>();

  const rows = await env.DB.prepare(
    `SELECT ${HIT_COLUMNS} FROM legal_chunks c WHERE 1 = 1${filters.sql}${only} ORDER BY c.seq LIMIT ? OFFSET ?`
  )
    .bind(...filters.binds, limit, offset)
    .all<HitRow>();

  return { articles: (rows.results ?? []).map(toHit), total: total?.n ?? 0 };
}

/** إحصاءُ موادّ نظامٍ بحالها — بالمادة لا بأجزائها. */
export interface LawArticleStats {
  articles: number;
  effective: number;
  repealed: number;
  amended: number;
  amendedUnmerged: number;
  scheduledRepeal: number;
}

/**
 * كم مادةً في النظام، وكم منها نافذ وملغى ومعدَّل — بالمادة لا بالمقطع.
 *
 * `listLaws` يعدّ المقاطع: المادة المقسّمة أجزاءً تُعدّ بعدد أجزائها، ومرفقُها
 * وملحقُ النظام يُعدّان معها. ذاك صحيحٌ لشاشة الاستيراد، وخطأٌ في جوابِ «كم مادةً
 * ملغاة في هذا النظام». فهنا تُجمع الأجزاء إلى مادتها بمعرّفها الأساس، ويُخرج
 * المرفق والملحق، وتُستبعد المحجوبة للمراجعة — والشروطُ هي شروطُ الاسترجاع
 * نفسها لا نسخةٌ منها.
 */
export async function lawArticleStats(env: Env, lawId: string): Promise<LawArticleStats> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const filters = buildFilters({ lawId, withRegulations: false, includeRepealed: true, today });
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS articles, SUM(eff) AS effective, SUM(rep) AS repealed,
            SUM(amd) AS amended, SUM(unm) AS amended_unmerged, SUM(sch) AS scheduled_repeal
     FROM (
       SELECT CASE WHEN instr(c.id, '#') > 0 THEN substr(c.id, 1, instr(c.id, '#') - 1) ELSE c.id END AS base,
              MAX(CASE WHEN ${repealedSql(today)} THEN 0 ELSE 1 END) AS eff,
              MIN(CASE WHEN ${repealedSql(today)} THEN 1 ELSE 0 END) AS rep,
              MAX(c.has_amendments) AS amd,
              MAX(CASE WHEN c.has_amendments = 1 AND c.amendment_applied = 0 THEN 1 ELSE 0 END) AS unm,
              MAX(CASE WHEN c.scheduled_repeal_from > ${sqlDay(today)} THEN 1 ELSE 0 END) AS sch
       FROM legal_chunks c
       WHERE c.is_attachment = 0 AND c.is_annex = 0${filters.sql}
       GROUP BY base
     )`
  )
    .bind(...filters.binds)
    .first<Record<string, number | null>>();
  const n = (k: string) => Number(row?.[k] ?? 0);
  return {
    articles: n('articles'),
    effective: n('effective'),
    repealed: n('repealed'),
    amended: n('amended'),
    amendedUnmerged: n('amended_unmerged'),
    scheduledRepeal: n('scheduled_repeal'),
  };
}

/**
 * أبوابُ نظامٍ بترتيب ورودها في ملفه — لمرشّح الباب (§6-1).
 *
 * بلفظها كما ورد: الترشيح يُطابقها مطبَّعةً، والعرضُ يعرضها كما كُتبت.
 */
export async function listLawBooks(env: Env, lawId: string): Promise<string[]> {
  lawId = canonicalKey(lawId);
  const rows = await env.DB.prepare(
    `SELECT book, MIN(seq) AS first FROM legal_chunks
     WHERE law_id = ? AND book IS NOT NULL AND book <> ''
     GROUP BY book_norm ORDER BY first`
  )
    .bind(lawId)
    .all<{ book: string }>();
  return (rows.results ?? []).map((r) => r.book);
}

/**
 * نظامٌ مع ما يتبعه — العلاقة عبر `parent_law_id`: لوائحُه، وقراراته الوزارية
 * وتعاميمه على حدة (`isDecisionType`) — القرار يتبع النظام ولا يكون لائحته.
 */
export async function getLawWithRegulations(
  env: Env,
  lawId: string
): Promise<{
  law: LawSummary | null;
  regulations: LawSummary[];
  decisions: LawSummary[];
  /** «وثائق ذات صلة»: وثائق تخصّ هذا النظام بـ`related_law_ids` ولا تتبعه. */
  related: LawSummary[];
  /** «يتعلق بـ»: الأنظمة التي تخصّها هذه الوثيقة نفسها. */
  relatedLaws: LawRef[];
}> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  /* النظامُ ولوائحُه وحدها — لا القاعدة كلُّها. كان يُجمِّع كلَّ نظامٍ في القاعدة
     ليختار منها واحداً، فكان فتحُ نظامٍ أو لائحةٍ مسحاً للقاعدة القانونية كلِّها.
     والحكم على النتيجة كما كان حرفاً بحرف (`find` و`filter` على المجمَّع): كلُّ
     نظامٍ أبوه هذا فيه مادةٌ واحدة على الأقل `parent_law_id` فيها هذا، فلا يفوت
     الاستعلامَ أحدٌ ممّا كانت القائمة الكاملة تعطيه. والفهرسان `idx_legal_law`
     و`idx_legal_parent` يحملانه. */
  lawId = canonicalKey(lawId);
  const rows = await env.DB.prepare(
    `${lawSummarySelect(today)}
     WHERE c.law_id = ? OR c.law_id IN (SELECT law_id FROM legal_chunks WHERE parent_law_id = ?)
        -- «وثائق ذات صلة»: ما في مصفوفة related_law_ids فيه هذا النظام. المرشَّح
        -- بـLIKE أولاً — قلّةٌ من الوثائق تحمل الحقل — ثم يُحسم بـjson_each.
        OR c.law_id IN (SELECT DISTINCT r.law_id
                          FROM legal_chunks r, json_each(r.meta_json, '$.related_law_ids') j
                         WHERE r.meta_json LIKE '%related_law_ids%' AND j.value = ?)
     GROUP BY c.law_id
     ORDER BY law_title`
  )
    .bind(lawId, lawId, lawId)
    .all<LawSummary & { related_law_ids: unknown }>();
  const laws: LawSummary[] = (rows.results ?? []).map((l) => ({ ...l, related_law_ids: parseRelatedIds(l.related_law_ids) }));
  const children = laws.filter((l) => l.parent_law_id === lawId);
  const law = laws.find((l) => l.law_id === lawId) ?? null;
  // الوثيقة التي تتبع النظام وتذكره في related_law_ids معاً تبقى تحت لوائحه — لا تُسرد مرتين.
  const related = laws.filter(
    (l) => l.law_id !== lawId && l.parent_law_id !== lawId && (l.related_law_ids ?? []).includes(lawId)
  );
  let relatedLaws: LawRef[] = [];
  const ids = (law?.related_law_ids ?? []).filter((x) => x !== lawId && x !== law?.parent_law_id);
  if (ids.length) {
    const ph = ids.map(() => '?').join(',');
    const t = await env.DB.prepare(
      `SELECT law_id, MAX(law_title) AS law_title FROM legal_chunks WHERE law_id IN (${ph}) GROUP BY law_id`
    )
      .bind(...ids)
      .all<LawRef>();
    const byId = new Map((t.results ?? []).map((r) => [r.law_id, r]));
    // بترتيب الملف، وما ليس في القاعدة يُسقط: رابطٌ إلى نظامٍ غائب لا يُفتح.
    relatedLaws = ids.map((i) => byId.get(i)).filter((r): r is LawRef => !!r);
  }
  return {
    law,
    regulations: children.filter((l) => !isDecisionType(l.doc_type)),
    decisions: children.filter((l) => isDecisionType(l.doc_type)),
    related,
    relatedLaws,
  };
}

export interface LegalStats {
  chunks: number;
  effective: number;
  repealed: number;
  laws: number;
  pending_embeddings: number;
  vectorize: boolean;
  /** محجوبٌ عن الاسترجاع حتى يعتمده إنسان. */
  needs_review: number;
  /** مادةٌ عُدِّلت ونصُّها المعروض أصليّ — تُعرض مع تنبيهها. */
  amendment_pending: number;
  /** توزيعُ حالِ الاسترجاع — يُقابَل ببيان الدفعة. */
  retrieval: { effective: number; warning: number; repealed: number };
  /** ما يستحقّ متجهاً: كلُّ ما ليس ملغىً. */
  indexed: number;
  /** يستحقّ متجهاً ولم يُضمَّن بعد. */
  missing_vector: number;
  /** ضُمِّن ولم يعد يستحقّ — يجب أن يبقى صفراً. */
  stale_vector: number;
  /** معطوبٌ محجوبٌ ينتظر البتّ. */
  defective: number;
  /**
   * الفهرس المتجهي نفسُه مقابَلاً بما يجب أن يكون فيه (§6-7) — يُحسب بطلبٍ
   * صريح (`vectors`) لا مع كل جسّ: نداءٌ إلى الفهرس لا استعلامٌ في القاعدة.
   */
  vectors?: VectorCheck;
}

/**
 * عدُّ الفهرس المتجهي مقابَلاً بسجلاته — فحصُ «المتجه بلا سجل».
 *
 * `expected` ما وُسم من سجلاتنا مضمَّناً: موادُّ الأنظمة ومقاطعُ الوثائق
 * المرفوعة، فالفهرس واحدٌ للطابورين. و`orphans` ما زاد في الفهرس عليه —
 * متجهٌ بقي بعد حذف سجلّه، يشغل خانةً من `topK` ولا يُرجع شيئاً. وعدُّ الفهرس
 * يتأخّر عن آخر كتابةٍ ثوانيَ (`processedUpToMutation`)، فزيادةٌ عقب استيرادٍ
 * أو حذفٍ للتوّ تُعاد قراءتها قبل أن يُبنى عليها.
 */
export interface VectorCheck {
  /** ما في الفهرس فعلاً — `null` إن لم يُهيَّأ الفهرس أو تعذّر سؤاله. */
  actual: number | null;
  expected: number;
  orphans: number | null;
}

/**
 * صحّة القاعدة — استعلامٌ حيّ لا رقمٌ ثابت.
 *
 * يُقارَن ببيان الدفعة الذي طبعه `verify-legal.mjs`: السجلات والأنظمة وتوزيع
 * الحالات وما يُفهرَس. ورقمٌ مكتوبٌ في وثيقة يتقادم مع أوّل دفعة، فيُقارَن به
 * ويُظَنّ الاستيراد ناقصاً — ولذلك يُقرأ من القاعدة في كل فتحة.
 */
/**
 * كم يبقى الإحصاء الأخير صالحاً للجسّ الدوريّ.
 *
 * `legalStats` يمسح جدول المواد كلَّه بعشرين مجموعاً — ثوانٍ في القاعدة الهادئة.
 * وكان كلُّ جسٍّ يعيده، فإذا أبطأ الخادم تراكمت المسوحُ واحداً فوق آخر وأثقلت
 * القاعدة كلَّها: البحثُ والاستيراد معها (19 نوفمبر 2026). فالجسُّ يأخذ آخر ما
 * حُسب في هذا المنفّذ ما لم يمضِ عليه نصف دقيقة، والمسوحُ المتزامنة مسحٌ واحد.
 */
export const STATS_TTL_MS = 30_000;

let statsMemo: { at: number; value: Promise<LegalStats> } | null = null;

/**
 * الإحصاء للجسّ الدوريّ: آخرُ ما حُسب إن كان حديثاً، وإلا مسحٌ واحد يشترك فيه
 * كلُّ من طلبه معاً. ومسحٌ فشل لا يُحفظ: الطلبُ التالي يعيده.
 */
export function cachedLegalStats(env: Env, now = Date.now()): Promise<LegalStats> {
  if (statsMemo && now - statsMemo.at < STATS_TTL_MS) return statsMemo.value;
  const value = legalStats(env);
  const memo = { at: now, value };
  statsMemo = memo;
  value.catch(() => {
    if (statsMemo === memo) statsMemo = null;
  });
  return value;
}

/** يحفظ إحصاءً حُسب للتوّ — بعد استيرادٍ أو طلبٍ صريح — فلا يعرض الجسُّ ما قبله. */
export function rememberLegalStats(value: LegalStats, now = Date.now()): void {
  statsMemo = { at: now, value: Promise.resolve(value) };
}

/**
 * ما ينتظر التضمين وحده — للجسّ ما دام التضمين جارياً.
 *
 * بالشرط الذي يعدّ به `legalStats` (`pending`)، وعلى فهرس `embedded_at`: يقرأ
 * المعلَّق وحده لا الجدول كلَّه، فيصلح لإيقاع خمس ثوانٍ.
 */
export async function pendingEmbeddings(env: Env, today: string = riyadhToday()): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM legal_chunks c WHERE c.embedded_at IS NULL AND ${embeddableSqlC(today)}`
  ).first<{ n: number }>();
  return row?.n ?? 0;
}

export async function legalStats(env: Env, opts: { vectors?: boolean } = {}): Promise<LegalStats> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS chunks,
            SUM(CASE WHEN ${effectiveSql(today)} THEN 1 ELSE 0 END) AS effective,
            SUM(CASE WHEN ${repealedSql(today)} THEN 1 ELSE 0 END) AS repealed,
            COUNT(DISTINCT c.law_id) AS laws,
            -- ما ينتظر التضمين فعلاً: بالشرط الذي يختار به embedPending لا
            -- بـ embedded_at IS NULL وحده. والفرق ليس تجميلاً:
            --
            -- المادة الملغاة لا تُضمَّن بالتصميم — embeddableSql يستثنيها،
            -- و purgeRepealedVectors يحذف متجهها إن كان. فعدُّها «تنتظر
            -- التضمين» يعرض على المسؤول عدداً لا يُنقصه شيء: يضغط «تضمين الآن»
            -- فيدور ثم يقف بلا تغيير، ويعيد الضغط ويظنّ التضمين معطَّلاً —
            -- والطابور فارغ من أوّله.
            --
            -- والعددُ المعروض هو ما يعمل عليه الزرّ، وإلا فهو ليس عدّاً بل لغز.
            SUM(CASE WHEN ${embeddableSqlC(today)} AND c.embedded_at IS NULL THEN 1 ELSE 0 END) AS pending,
            SUM(CASE WHEN ${inQueueSql(today)} THEN 1 ELSE 0 END) AS needs_review,
            SUM(CASE WHEN c.has_amendments = 1 AND c.amendment_applied = 0 THEN 1 ELSE 0 END) AS amendment_pending,
            -- توزيعُ حالِ الاسترجاع: الحقل الذي يُبنى عليه القرار، فتوزيعُه
            -- هو ما يُقابَل ببيان الدفعة لا العدد الإجمالي وحده.
            SUM(CASE WHEN c.retrieval_status = '${RETRIEVAL_EFFECTIVE}' THEN 1 ELSE 0 END) AS r_effective,
            SUM(CASE WHEN c.retrieval_status = '${RETRIEVAL_WARNING}' THEN 1 ELSE 0 END) AS r_warning,
            SUM(CASE WHEN c.retrieval_status = '${RETRIEVAL_REPEALED}' THEN 1 ELSE 0 END) AS r_repealed,
            -- ومقياسا المتجه: ما يستحقّه ولم يُضمَّن بعد، وما ضُمِّن وهو لا
            -- يستحقّه. الثاني صفرٌ دائماً إن عمل التنظيف، وارتفاعُه إنذار.
            SUM(CASE WHEN ${embeddableSqlC(today)} AND c.embedded_at IS NULL THEN 1 ELSE 0 END) AS missing_vector,
            SUM(CASE WHEN NOT (${embeddableSqlC(today)}) AND c.embedded_at IS NOT NULL THEN 1 ELSE 0 END) AS stale_vector,
            SUM(CASE WHEN c.has_defect = 1 AND c.review_status = 'pending' THEN 1 ELSE 0 END) AS defective,
            -- ما يستحقّ متجهاً بالشرط الذي يُضمَّن به، لا «كلُّ ما ليس ملغى في
            -- الملف»: إلغاءٌ مجدول حلّ يومه خرج من الفهرس ولو قال الملف «نافذ».
            SUM(CASE WHEN ${embeddableSqlC(today)} THEN 1 ELSE 0 END) AS indexed,
            SUM(CASE WHEN c.embedded_at IS NOT NULL THEN 1 ELSE 0 END) AS embedded
     FROM legal_chunks c`
  ).first<{
    chunks: number; effective: number; repealed: number; laws: number; pending: number;
    needs_review: number; amendment_pending: number;
    r_effective: number; r_warning: number; r_repealed: number;
    missing_vector: number; stale_vector: number; defective: number;
    indexed: number; embedded: number;
  }>();

  return {
    chunks: row?.chunks ?? 0,
    effective: row?.effective ?? 0,
    repealed: row?.repealed ?? 0,
    laws: row?.laws ?? 0,
    pending_embeddings: row?.pending ?? 0,
    vectorize: !!env.VECTORIZE,
    needs_review: row?.needs_review ?? 0,
    amendment_pending: row?.amendment_pending ?? 0,
    retrieval: {
      effective: row?.r_effective ?? 0,
      warning: row?.r_warning ?? 0,
      repealed: row?.r_repealed ?? 0,
    },
    indexed: row?.indexed ?? 0,
    missing_vector: row?.missing_vector ?? 0,
    stale_vector: row?.stale_vector ?? 0,
    defective: row?.defective ?? 0,
    ...(opts.vectors ? { vectors: await vectorCheck(env, row?.embedded ?? 0) } : {}),
  };
}

/**
 * مقياسا المتجه بشرط التضمين نفسه: ما يستحقّه ولم يُضمَّن، وما ضُمِّن ولم يعد
 * يستحقّه. للدورة الليلية — وكانت تكتب الشرط بيدها فتُغفل الإلغاء المجدول.
 */
export async function vectorHealth(env: Env): Promise<{ missing: number; stale: number }> {
  const today = riyadhToday(); // مرّةً للعملية كلِّها، فلا تقع استعلاماتها على جانبَي منتصف الليل
  const row = await env.DB.prepare(
    `SELECT SUM(CASE WHEN ${embeddableSqlC(today)} AND c.embedded_at IS NULL THEN 1 ELSE 0 END) AS missing,
            SUM(CASE WHEN NOT (${embeddableSqlC(today)}) AND c.embedded_at IS NOT NULL THEN 1 ELSE 0 END) AS stale
     FROM legal_chunks c`
  ).first<{ missing: number | null; stale: number | null }>();
  return { missing: row?.missing ?? 0, stale: row?.stale ?? 0 };
}

/**
 * الفهرس المتجهي مقابَلاً بسجلاته. يُنادى من صفحة صحّة القاعدة ومن الدورة
 * الليلية — وكلاهما يقرأ الأرقام نفسها بالطريقة نفسها.
 */
export async function vectorCheck(env: Env, legalEmbedded?: number): Promise<VectorCheck> {
  const legal =
    legalEmbedded ??
    (await env.DB.prepare('SELECT COUNT(*) AS n FROM legal_chunks WHERE embedded_at IS NOT NULL').first<{ n: number }>())
      ?.n ??
    0;
  // مقاطعُ الوثائق المرفوعة في الفهرس نفسه: عددُها في `chunk_count` لكل وثيقةٍ ضُمِّنت.
  let docs = 0;
  try {
    docs =
      (
        await env.DB.prepare(
          "SELECT COALESCE(SUM(chunk_count), 0) AS n FROM kb_documents WHERE ingest_status = 'ready'"
        ).first<{ n: number }>()
      )?.n ?? 0;
  } catch {
    // جدول الوثائق من هجرةٍ أولى، وغيابُه لا يُسقط فحص الأنظمة.
  }
  const expected = legal + docs;
  if (!env.VECTORIZE) return { actual: null, expected, orphans: null };
  try {
    // الربط الحاليّ يردّ `vectorCount`، والربط التجريبيّ القديم `vectorsCount`.
    const info = (await env.VECTORIZE.describe()) as unknown as { vectorCount?: number; vectorsCount?: number };
    const actual = info.vectorCount ?? info.vectorsCount ?? null;
    return { actual, expected, orphans: actual === null ? null : Math.max(0, actual - expected) };
  } catch {
    return { actual: null, expected, orphans: null };
  }
}
