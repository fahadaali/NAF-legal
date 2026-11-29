// التطبيع العربي للبحث اللفظي.
//
// بلا هذا لا تطابق «الاجراءات» «الإجراءات»، ولا «الغرامه» «الغرامة»، ولا
// «المدعي» «المدعى». والمستخدم يكتب بلا همزات وبلا تشكيل، والنصّ الرسمي
// مشكولٌ منقوط، فالمطابقة الحرفية بينهما تفشل في أكثر الاستعلامات شيوعاً.
//
// يُطبَّق على طرفَي المقارنة معاً: على النصّ عند الاستيراد (يُخزَّن في
// `text_norm`) وعلى الاستعلام عند البحث. وتطبيقه على طرف واحد أسوأ من تركه.
//
// ولا يمسّ ما يُعرض: `text` يُخزَّن كما ورد ويُستشهد به كما ورد.

/** حروف التشكيل والعلامات القرآنية — تُحذف. */
const DIACRITICS = /[ً-ْٓ-ٰٕۖ-ۭ]/g;
/** التطويل — زخرفة لا معنى لها في المطابقة. */
const TATWEEL = /ـ/g;
/** الأرقام العربية-الهندية بشكليها → غربية (والعرض غربيٌّ أصلاً). */
const ARABIC_INDIC = /[٠-٩۰-۹]/g;

/**
 * صورةُ المعرِّف الواحدة — التركيب المعياري (NFC) بلا فراغٍ في طرفيه.
 *
 * الهمزة قد تأتي مفكوكةً في المصدر: «ئ» ياءً تتبعها همزةٌ مستقلّة (U+064A U+0654)،
 * و«أ» ألفاً تتبعها همزة (U+0627 U+0654). والحرفان واحدٌ في العين ومختلفان في
 * المطابقة، فمعرّفٌ بُني من عنوانٍ مفكوك لا يجده استدعاءٌ بالمعرّف المركّب — وكان
 * هذا حالَ 26 نظاماً (760 مقطعاً) في نوفمبر 2026: يجدها البحث ولا يفتحها
 * `get_article`. فالمعرّف وعنوان النظام يُركَّبان عند الاستيراد وعند كل استدعاء.
 *
 * ولا يمسّ النصّ المعروض: `text` يُخزَّن كما ورد. وهو غير `normalizeArabic`
 * الذي يوحّد الهمزات للمطابقة اللفظية — المعرّف لا يُسوّى «أ» فيه بـ«ا».
 */
export function canonicalKey(input: string): string {
  return (input ?? '').normalize('NFC').trim();
}

/**
 * يطبّع نصاً عربياً للمطابقة اللفظية.
 *
 * - توحيد الهمزات: آ أ إ ٱ → ا ، ؤ → و ، ئ → ي
 * - التاء المربوطة: ة → ه
 * - الألف المقصورة: ى → ي
 * - حذف التشكيل والتطويل
 * - الأرقام غربية
 *
 * والهمزة المفردة «ء» تبقى: حذفها يجعل «جزء» و«جز» شيئاً واحداً.
 */
export function normalizeArabic(input: string): string {
  return (input ?? '')
    .normalize('NFKC')
    .replace(DIACRITICS, '')
    .replace(TATWEEL, '')
    .replace(/[آأإٱ]/g, 'ا') // آ أ إ ٱ → ا
    .replace(/ؤ/g, 'و') // ؤ → و
    .replace(/ئ/g, 'ي') // ئ → ي
    .replace(/ة/g, 'ه') // ة → ه
    .replace(/ى/g, 'ي') // ى → ي
    .replace(ARABIC_INDIC, (d) => String(d.codePointAt(0)! & 0x0f))
    .replace(/\s+/g, ' ')
    .trim();
}

/** كلمات وظيفية تُسقَط من الاستعلام: وجودها في كل مادة يجعلها بلا قيمة تمييزية. */
const STOPWORDS = new Set(
  [
    'من', 'في', 'على', 'عن', 'إلى', 'الى', 'أن', 'ان', 'إن', 'ما', 'هذا', 'هذه',
    'ذلك', 'التي', 'الذي', 'مع', 'أو', 'او', 'ثم', 'قد', 'كل', 'بين', 'عند',
    'حتى', 'لا', 'هو', 'هي', 'به', 'بها', 'له', 'لها', 'إذا', 'اذا', 'كما',
    'وفق', 'وفقا', 'بشأن', 'هل', 'ماذا', 'كيف', 'أي', 'اي',
  ].map(normalizeArabic)
);

/** يقسّم النصّ المطبَّع إلى كلمات — كل ما ليس حرفاً ولا رقماً فاصل. */
export function tokenize(input: string): string[] {
  const normalized = normalizeArabic(input);
  if (!normalized) return [];
  return normalized.split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 0);
}

/**
 * صيغتا الكلمة: بأل التعريف وبدونها.
 *
 * النصّ الرسمي يقول «الإجراءات» والمستخدم يكتب «إجراءات»، والعكس. فتُولَّد
 * الصيغتان من طرف الاستعلام وحده — أرخص من فهرسة الصيغتين لكل كلمة في النصّ.
 * والشرط على الطول يمنع «الله» → «له» و«التي» → «تي».
 */
function articleVariants(token: string): string[] {
  if (token.startsWith('ال') && token.length >= 5) return [token, token.slice(2)];
  if (!token.startsWith('ال') && token.length >= 3 && /^\p{L}/u.test(token)) return [token, `ال${token}`];
  return [token];
}

/** يقتبس كلمة لتعبير MATCH — التقطيع لا يُبقي علامات اقتباس، والمضاعفة احتياط. */
function quote(token: string): string {
  return `"${token.replace(/"/g, '""')}"`;
}

/**
 * يبني تعبير `MATCH` لـ FTS5 من استعلام المستخدم.
 *
 * الدمج بـ OR لا AND: استعلام المحامي جملةٌ لا مجموعة شروط، وطلب حضور كل
 * كلماته يعيد صفراً في أكثر الحالات. والترتيب يتكفّل به bm25 فيقدّم ما طابق
 * أكثر كلمات وأندرها.
 *
 * ويعيد `null` إن لم يبقَ من الاستعلام ما يُبحث به — فلا يُستدعى SQL أصلاً.
 */
export function ftsMatchExpression(query: string): string | null {
  const tokens = tokenize(query);
  if (!tokens.length) return null;
  const meaningful = tokens.filter((t) => !STOPWORDS.has(t));
  const chosen = meaningful.length ? meaningful : tokens;
  const groups = chosen.map((t) => {
    const variants = articleVariants(t).map(quote);
    return variants.length > 1 ? `(${variants.join(' OR ')})` : variants[0];
  });
  return groups.join(' OR ');
}

// ── الجذع الخفيف — للفهرس اللفظي الثاني (`legal_fts_stem`) ──
//
// النصّ الرسمي يكتب «للعامل» و«والعامل» و«بالعقد»، والمحامي يبحث عن «العامل»
// و«العقد». والتقطيع يجعل كلاً منها كلمةً واحدة لا تطابق غيرها، فيفوت البحثَ
// اللفظيَّ أكثرُ مواضع اللفظ. والجذع الخفيف (Light10 عند Larkey) ينزع السوابق
// المتصلة واللواحق الشائعة من الطرفين — النصّ والاستعلام — فتلتقي الصيغ.
//
// وهو خفيفٌ عمداً: لا يبلغ الجذر الثلاثي، فلا تلتقي «كاتب» و«مكتوب». والغرض
// صيغُ اللفظ الواحد لا اشتقاقاته. ويُطبَّق على نصٍّ مطبَّع (`normalizeArabic`).

// قائمة Light10 مزيدةً بـ«فلل» و«فبال»: «فللعامل» و«فبالعقد» شائعتان في النصوص
// النظامية، والواو قبلها تُنزع في الخطوة الأولى.
const STEM_PREFIXES = ['فبال', 'وال', 'بال', 'كال', 'فال', 'فلل', 'لل', 'ال'];
const STEM_SUFFIXES = ['ها', 'ان', 'ات', 'ون', 'ين', 'يه', 'ه', 'ي'];

/** جذعٌ خفيف لكلمةٍ مطبَّعة. ما ليس عربياً أو ما قصُر يُعاد كما هو. */
export function lightStem(token: string): string {
  if (!/^[\u0621-\u064A]+$/.test(token)) return token;
  let w = token;
  if (w.length > 3 && w.startsWith('و')) w = w.slice(1);
  for (const p of STEM_PREFIXES) {
    if (w.startsWith(p) && w.length - p.length > 1) {
      w = w.slice(p.length);
      break;
    }
  }
  for (const s of STEM_SUFFIXES) {
    if (w.endsWith(s) && w.length - s.length > 1) w = w.slice(0, -s.length);
  }
  return w;
}

/** نصٌّ مطبَّع إلى جذوعه الخفيفة، كلمةً كلمة — مدخلُ `legal_fts_stem`. */
export function stemText(textNorm: string): string {
  return textNorm
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(lightStem)
    .join(' ');
}

/** تعبير `MATCH` على الجذوع — كتعبير `ftsMatchExpression` بلا صيغتي «ال». */
export function stemMatchExpression(query: string): string | null {
  const tokens = tokenize(query);
  if (!tokens.length) return null;
  const meaningful = tokens.filter((t) => !STOPWORDS.has(t));
  const stems = [...new Set((meaningful.length ? meaningful : tokens).map(lightStem))].filter((t) => t.length > 1);
  return stems.length ? stems.map(quote).join(' OR ') : null;
}

/**
 * يستخرج رقم المادة من استعلام مثل «ما نصّ المادة (74) من نظام العمل؟».
 *
 * يُطبَّع الاستعلام أولاً فتصير «المادة ٧٤» رقماً غربياً قابلاً للمطابقة.
 */
export function extractArticleNo(query: string): string | null {
  const normalized = normalizeArabic(query);
  const m = normalized.match(/(?:الماده|ماده)\s*(?:رقم\s*)?\(?\s*(\d{1,4})\s*\)?/);
  return m ? m[1] : null;
}

/**
 * يطبّع رقم المادة للتخزين والمطابقة.
 *
 * ما فيه أرقام يُختزل إلى أرقامه («المادة (74)» و«٧٤» و«74» شيء واحد)، وما
 * لا رقم فيه («الرابعة والسبعون») يُطبَّع نصّاً.
 */
export function normalizeArticleNo(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const normalized = normalizeArabic(String(raw));
  if (!normalized) return null;
  const digits = normalized.match(/\d+/g);
  if (digits?.length) return digits.join('/');
  return normalized;
}

/**
 * صيغ الحرف العربي الواحد كما تُكتب فعلاً.
 *
 * المفتاح هو الحرف بعد التطبيع، والقيمة صنفُ ما يقابله في نصٍّ لم يُطبَّع.
 */
/* **وكلُّ صنفٍ يقبل كلَّ ما يُطبَّع إليه، وإلا ضاعت المطابقة في الاتجاه
   الواحد.** `normalizeArabic` أعلاه يردّ `ئ` إلى `ي`، وكان صنفُ الياء
   `يى` بلا `ئ`: فيُطبَّع طرفُ الاستعلام «جزائي» إلى «جزايي» ثم يُبنى منه
   نمطٌ لا يقبل `ئ` أصلاً — فلا يجد النصَّ المكتوب «جزائي». وهو ما ظهر عند
   قياس بحث بنك البنود، ويمسّ بحث المنصة كلَّه.

   والقاعدة: مفاتيحُ هذا الجدول هي حروفُ ما بعد التطبيع، وقيمُه هي كلُّ
   مصادرها في `normalizeArabic` ومعها الحرفُ نفسه. */
const LETTER_CLASSES: Record<string, string> = {
  ا: 'اأإآٱ',
  ه: 'هة',
  ي: 'يىئ',
  و: 'وؤ',
};

/** يُهرَّب ما له معنى في GLOB: النجمة وعلامة الاستفهام والقوس. */
function globEscape(ch: string): string {
  return '*?['.includes(ch) ? `[${ch}]` : ch;
}

/**
 * يبني نمط `GLOB` يطابق الكلمة بكل صور همزاتها.
 *
 * جداول المحادثات والمخرجات نصوصٌ خام لا عمود مطبَّع فيها — بخلاف المحتوى
 * النظامي المفهرس لفظياً. فبدل تطبيع الطرفين يُوسَّع طرفُ الاستعلام: تُكتب
 * كل ألفٍ صنفاً يقبل «أ إ آ ٱ»، وكل هاءٍ يقبل التاء المربوطة، وهكذا.
 *
 * و`GLOB` لا `LIKE`: الأخير لا يعرف أصناف الحروف، وكلاهما يمسح الجدول
 * فلا فرق في الكلفة.
 */
export function arabicGlobPattern(token: string): string {
  const body = Array.from(normalizeArabic(token))
    .map((ch) => {
      const klass = LETTER_CLASSES[ch];
      return klass ? `[${klass}]` : globEscape(ch);
    })
    .join('');
  return `*${body}*`;
}

/** أنماط `GLOB` لكلمات الاستعلام كلِّها — تُطابَق مجتمعةً لا متفرّقة. */
export function arabicGlobPatterns(query: string, max = 6): string[] {
  return tokenize(query).slice(0, max).map(arabicGlobPattern);
}

/**
 * أطولُ نمط `GLOB` يقبله D1، بالبايت. وما فوقه يُرفض بـ«LIKE or GLOB pattern too
 * complex» فيسقط الاستعلام كلُّه. والحرف العربيّ بايتان، وصنفُ الألف وحده اثنا
 * عشر — فـ«الالتزامات» و«الاتفاقية» تتجاوزانه.
 */
const GLOB_PATTERN_MAX_BYTES = 50;

/**
 * تعبيرُ SQL يطوي عموداً خاماً إلى رؤوس أصناف الحروف (`LETTER_CLASSES`): كلُّ
 * همزةٍ على ألفٍ ألف، والتاءُ المربوطة هاء، وهكذا — فتُطابَق فيه كلمةٌ مطبَّعة
 * بـ`instr`، ولا سقفَ لطولها.
 *
 * والمطابقةُ هي مطابقةُ النمط نفسها: ما يقبله صنفٌ في النمط يُطوى هنا إلى
 * رأسه، والكلمةُ مطبَّعةٌ (`normalizeArabic`) إلى الرؤوس نفسها.
 */
export function arabicFoldSql(column: string): string {
  let expr = column;
  for (const [head, members] of Object.entries(LETTER_CLASSES)) {
    for (const ch of members) if (ch !== head) expr = `replace(${expr}, '${ch}', '${head}')`;
  }
  return expr;
}

/**
 * شرطُ كلمةٍ واحدة في عمود: نمطُ `GLOB` ما دام في حدّ D1، والطيُّ و`instr` فيما
 * يطول.
 *
 * والنمطُ أوّلاً لا الطيُّ دائماً: النمط مسحٌ واحد للنصّ، والطيُّ ثمانيةُ
 * استبدالاتٍ متداخلة على كل صفّ — وفي البحث العام يمرّ على نصوص رسائل المستخدم
 * كلِّها. فالكلمة المعتادة تبقى على كلفتها، والطويلة وحدها تدفع الطيّ.
 */
function tokenMatch(column: string, token: string): { sql: string; bind: string } {
  const pattern = arabicGlobPattern(token);
  return new TextEncoder().encode(pattern).length <= GLOB_PATTERN_MAX_BYTES
    ? { sql: `${column} GLOB ?`, bind: pattern }
    : { sql: `instr(${arabicFoldSql(column)}, ?) > 0`, bind: token };
}

/**
 * شرطُ SQL لكلمات الاستعلام في نصٍّ خام: كلُّ كلمةٍ يجب أن ترد (`AND`)، في أيٍّ
 * من الأعمدة (`OR`). و`null` حين لا كلمة في الاستعلام.
 *
 * **ولا يُبنى نمط `GLOB` خارج هذه الدالة:** نمطٌ يُبنى في موضعٍ آخر لا يعرف حدَّ
 * D1، فتُسقط الكلمةُ الطويلة بحثَه بخطأ لا بنتيجة.
 */
export function arabicMatchSql(columns: string[], query: string, max = 6): { sql: string; binds: string[] } | null {
  const tokens = tokenize(query).slice(0, max);
  if (!tokens.length) return null;
  const binds: string[] = [];
  const sql = tokens
    .map((t) => {
      const ors = columns.map((c) => {
        const m = tokenMatch(c, t);
        binds.push(m.bind);
        return m.sql;
      });
      return `(${ors.join(' OR ')})`;
    })
    .join(' AND ');
  return { sql, binds };
}
