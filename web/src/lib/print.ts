/**
 * قالب الطباعة و PDF.
 *
 * **هذا الملف أحد المواضع الأربعة التي تُكتب فيها القيم صراحةً** (§١ من قواعد
 * الواجهة): المستند يُبنى في نافذةٍ مستقلّة لا ترث ورقة أنماط التطبيق ولا
 * تُحلّ فيها `var(--…)`، ويبقى فاتحاً مهما كان مظهر القارئ — مذكّرةٌ داكنة لا
 * تُقدَّم في محكمة. فالألوان هنا حرفية، وهي نفسها قيم الوضع الفاتح في
 * `naf-theme.css`، وتُحدَّث معه.
 *
 * والقالب يطابق قالب Word: العائلة والأحجام ونطاق الكتابة من الإعدادات
 * نفسها، والرأسية الصورة نفسها. فما يُصدَّر Word وما يُطبع PDF مستندٌ واحد.
 */
import type { DocTemplate } from './api';
import arabic400 from '@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2?url';
import arabic600 from '@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-600-normal.woff2?url';
import arabic700 from '@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-700-normal.woff2?url';
import latin400 from '@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-400-normal.woff2?url';
import latin600 from '@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-600-normal.woff2?url';
import latin700 from '@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-latin-700-normal.woff2?url';

/* قيم الوضع الفاتح، محسوبة من oklch في `naf-theme.css` (ثيم 2.0، naf-ui v2.16.0):
   --foreground · --muted-foreground · --border · --primary · --muted.
   ولمسة المستند — الروابط ورأس الجدول — من --primary وحدها، لا --emphasis
   ولا --mark-* (CLAUDE.md §1، استثناء الطباعة). كانت القيم من ثيم 1.x: ذهبيّ
   #937133 للمسة ورماديّ #333333 للحبر، فخرج المطبوع بلونٍ لم يعد في الثيم. */
const INK = '#1B1E24';
const MUTED = '#5F636A';
const RULE = '#D2D4D7';
const ACCENT = '#222F3F';
const HEAD_FILL = '#EFF0F2';

/** مقاس الورقة — الرأسية صورةٌ بهذا المقاس، والصفحة كذلك. */
const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;

/**
 * قيمٌ تُستعمل حين يتعذّر جلب القالب من الخادم — تطابق افتراضيات
 * `src/lib/docTemplate.ts`. وتعذُّر جلب إعدادٍ لا يمنع طباعة مسودّة.
 */
export const PRINT_TEMPLATE_FALLBACK: DocTemplate = {
  fontFamily: 'IBM Plex Sans Arabic',
  headingPt: 16,
  bodyPt: 12,
  marginTopMm: 45,
  marginBottomMm: 30,
  marginSideMm: 20,
};

export interface PrintDoc {
  title: string;
  /** المحتوى مُحوَّلاً إلى HTML (من `renderMarkdown`). */
  html: string;
  template: DocTemplate;
  /** الرأسية كـ`data:` — تُطبع خلف النص في كل صفحة. */
  letterheadUrl?: string;
  disclaimer: string;
}

/**
 * يجلب الرأسية ويحوّلها إلى `data:`.
 *
 * ونافذة الطباعة لا تطلبها من الخادم: طلبٌ ثانٍ منها يعني انتظاراً قبل
 * الطباعة قد ينقضي فتخرج ورقةٌ بلا رأسية — والمعاينة قبل الطباعة تُفتح
 * وتُغلق أسرع من دورة شبكة.
 */
export async function fetchLetterhead(url: string): Promise<string | undefined> {
  try {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) return undefined;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    // رأسيةٌ لم تصل لا تمنع طباعة مسودّة — تخرج الورقة بلا رأسية.
    return undefined;
  }
}

/**
 * يفتح نافذة طباعة بالمستند. يعيد `false` إن منع المتصفّح النافذة.
 *
 * والطباعة تُطلب بعد تحميل الرأسية لا مع `onload` وحده: نافذةٌ تُطبع قبل أن
 * تصل صورتها تُخرج ورقةً بيضاء تحت النص.
 */
export function printDocument(doc: PrintDoc): boolean {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(buildPrintHtml(doc));
  w.document.close();

  /* الطباعة تُطلب من هنا لا من نصٍّ داخل المستند.
     كانت في `<script>` مضمَّن في صفحة الطباعة، والنافذة تُفتح على
     `about:blank` فترث سياسة محتوى فاتحها — و`script-src 'self'` تمنع
     المضمَّن، فتُفتح الصفحة ولا تُطبع أبداً. والنافذة من الأصل نفسه،
     فالفاتح يبلغ مستندها مباشرةً والمنطق هو هو.

     والانتظار للموارد قبل الطلب: نافذةٌ تُطبع قبل أن تصل رأسيتها تُخرج
     ورقةً بلا رأسية وبخطٍّ بديل. */
  const go = () => {
    try {
      w.focus();
      w.print();
    } catch {
      // النافذة أُغلقت قبل أن تكتمل مواردها — لا شيء يُطبع ولا شيء يُبلَّغ.
    }
  };
  const loaded = new Promise<void>((resolve) => {
    if (w.document.readyState === 'complete') resolve();
    else w.addEventListener('load', () => resolve(), { once: true });
  });
  const fonts = w.document.fonts?.ready ?? Promise.resolve();
  Promise.all([loaded, fonts]).then(go, go);

  return true;
}

export function buildPrintHtml(doc: PrintDoc): string {
  const t = doc.template;
  const sizes = headingSizes(t);
  const font = cssFontStack(t.fontFamily);

  /* الرأسية صورةٌ مثبَّتة لا خلفيةٌ مبلَّطة.

     كانت خلفيةً للجذر بارتفاع الورقة تتكرّر (`repeat-y`)، فيرسم المتصفّح
     بلاطةً واحدة ويعيد استعمالها في بقية الصفحات — فتخرج الأولى حادّة والباقي
     ضبابياً. قياسُه على رأسيةٍ بخطوطٍ رفيعة: حدّةُ الرأس ٠٫٨١ في الصفحة
     الأولى و٠٫٦٠ فيما بعدها.

     والعنصر المثبَّت يُرسم في كل صفحة من الأصل بدقّتها كاملة. وكان يفشل قبلُ
     لأن `position: fixed` يُقاس داخل صندوق المحتوى — داخل هوامش `@page` —
     فينزلق عن حافة الورقة؛ والآن الهامش صفرٌ ونطاقُ الكتابة من جدول الصفحة،
     فالصندوق هو الورقة نفسها. */
  const letterhead = doc.letterheadUrl
    ? `<img class="naf-letterhead" src="${escapeAttr(doc.letterheadUrl)}" alt="">`
    : '';

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>${escapeHtml(doc.title)}</title>
<style>
${fontFaces()}
@page {
  size: A4;
  /* الهامش صفرٌ لتبلغ الرأسيةُ حافةَ الورقة. ونطاق الكتابة يصنعه جدول
     الصفحة أدناه: رأسه وذيله يتكرّران في كل صفحة بارتفاع الهامش. */
  margin: 0;
}
* { box-sizing: border-box; }
html { background-color: #FFFFFF; }
.naf-letterhead {
  position: fixed;
  inset-block-start: 0;
  inset-inline-start: 0;
  width: ${A4_WIDTH_MM}mm;
  height: ${A4_HEIGHT_MM}mm;
  z-index: -1;
  /* الصور تُطبع، وخلفيات CSS لا تُطبع إلا بإذن القارئ */
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
}
html, body {
  margin: 0;
  padding: 0;
  color: ${INK};
}
body {
  background: transparent;
  font-family: ${font};
  font-size: ${t.bodyPt}pt;
  /* لا يُنقص ارتفاع السطر: العربية تحتاج مدىً للحركات وما تحت السطر */
  line-height: 1.9;
  /* الضبط بالكشيدة في مستند Word — يمدّ حروف الوصل بدل توسيع ما بين
     الكلمات. ومحرّكات المتصفّحات لا تنفّذه: القيمة kashida في text-justify
     بقيت في Trident وحده، ولا Blink ولا Gecko ولا WebKit ينفّذها. فالطباعة
     من المتصفّح تضبط بالمسافات، ومن أراد الكشيدة في PDF صدّر Word وحفظه
     منه PDF. */
  text-align: justify;
}
/* جدول الصفحة: رأسه وذيله يعيدهما المتصفّح في كل صفحة مطبوعة، فيحجزان
   نطاق الكتابة على امتداد المستند لا في صفحته الأولى وحدها. */
table.naf-sheet { width: 100%; border-collapse: collapse; }
table.naf-sheet > thead > tr > td { height: ${t.marginTopMm}mm; border: 0; padding: 0; }
table.naf-sheet > tfoot > tr > td { height: ${t.marginBottomMm}mm; border: 0; padding: 0; }
table.naf-sheet > tbody > tr > td {
  border: 0;
  padding: 0 ${t.marginSideMm}mm;
  vertical-align: top;
}
h1, h2, h3, h4 {
  font-weight: 600;
  line-height: 1.5;
  /* العناوين تُضبط كالمتن: عنوانٌ يمتدّ سطرين يستوي طرفاه مع ما حوله.
     والسطر الأخير — وهو كل العنوان القصير — يبقى على جهة البداية. */
  text-align: justify;
  margin: 1.1em 0 0.5em;
  page-break-after: avoid;
  break-after: avoid;
}
h1 { font-size: ${sizes[0]}pt; margin-top: 0; }
/* العنوان الرئيس وحده في الوسط: هو أول ما تحت الرأسية، فيقع في وسط أعلى
   الصفحة. وعناوين الأقسام تُضبط كالمتن. */
h1.naf-doc-title { text-align: center; margin-bottom: 1.2em; }
h2 { font-size: ${sizes[1]}pt; }
h3 { font-size: ${sizes[2]}pt; }
h4 { font-size: ${sizes[3]}pt; }
p { margin: 0 0 0.7em; orphans: 3; widows: 3; }
ul, ol { margin: 0 0 0.7em; padding-inline-start: 1.6em; }
li { margin-bottom: 0.25em; }
strong { font-weight: 600; }
a { color: ${ACCENT}; text-decoration: none; }
code { font-family: 'IBM Plex Mono', Consolas, monospace; font-size: 0.92em; }
hr { border: 0; border-block-start: 1px solid ${RULE}; margin: 1.2em 0; }
blockquote { margin: 0 0 0.7em; padding-inline-start: 1em; border-inline-start: 2px solid ${RULE}; }
table {
  border-collapse: collapse;
  width: 100%;
  margin: 0.8em 0;
  /* أرقام الجداول تُصفّ بعضها تحت بعض */
  font-variant-numeric: tabular-nums;
  page-break-inside: avoid;
  break-inside: avoid;
}
th, td {
  border: 1px solid ${RULE};
  padding: 6px 8px;
  text-align: start;
  vertical-align: top;
}
th { font-weight: 600; background: ${HEAD_FILL}; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
bdi { unicode-bidi: isolate; }
.disclaimer {
  margin-top: 2em;
  padding-block-start: 0.8em;
  border-block-start: 1px solid ${RULE};
  color: ${MUTED};
  font-size: ${Math.max(8, t.bodyPt - 3)}pt;
  line-height: 1.7;
  text-align: start;
  page-break-inside: avoid;
  break-inside: avoid;
}
</style>
</head>
<body>
${letterhead}
<table class="naf-sheet">
<thead><tr><td></td></tr></thead>
<tfoot><tr><td></td></tr></tfoot>
<tbody><tr><td>
<h1 class="naf-doc-title">${escapeHtml(doc.title)}</h1>
${doc.html}
<div class="disclaimer">${escapeHtml(doc.disclaimer)}</div>
</td></tr></tbody>
</table>
<!-- لا نصّ برمجيّ هنا: الطباعة تُطلب من printDocument أعلاه. -->
</body>
</html>`;
}

/**
 * سلّم العناوين مشتقٌّ من حجم العنوان الرئيس ولا ينزل تحت المتن — نفس اشتقاق
 * قالب Word، فالمستندان يخرجان بأحجامٍ واحدة.
 */
function headingSizes(t: DocTemplate): [number, number, number, number] {
  const step = (n: number) => Math.max(t.bodyPt, t.headingPt - n);
  return [t.headingPt, step(2), step(3), step(4)];
}

/**
 * الخط المضبوط أولاً، ثم خطّ ناف، ثم ما يوجد في الجهاز.
 *
 * ونافذة الطباعة لا ترث خطوط التطبيق — لكلّ مستندٍ خطوطُه — فتُحقن
 * `@font-face` بالمسارات نفسها التي بناها Vite.
 */
/* خطّ البريد نفسه لا غير (CLAUDE.md §1، naf-ui v2.31.0): من عنده العائلة يراها،
   ومن لا يراها يسقط إلى Tahoma ثم Arial. والقالب لم يعد يختار خطاً. */
function cssFontStack(_family: string): string {
  return `'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif`;
}

function fontFaces(): string {
  return FONT_FILES.map(
    ({ weight, url, range }) => `@font-face {
  font-family: "IBM Plex Sans Arabic";
  font-style: normal;
  font-weight: ${weight};
  src: url("${new URL(url, location.origin).href}") format("woff2");
  unicode-range: ${range};
  font-display: block;
}`
  ).join('\n');
}

/* النطاقان منقولان من `@fontsource/ibm-plex-sans-arabic`. واللاتيني لازمٌ لا
   زائد: الأرقام غربية في كل مخرجات المنصة (§٨)، وأرقام التواريخ والمواد
   ومبالغ الأحكام كلّها في هذا النطاق — وملفُّ العربية وحده لا يحمل رسمها. */
const ARABIC_RANGE =
  'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC';
const LATIN_RANGE =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';

/* الملفات نفسها التي تحمّلها الواجهة — يحلّها Vite إلى مسارها المبنيّ بعد
   البصمة، فلا يُكتب اسمٌ مجزوم يتغيّر مع كل بناء.
   والأوزان ثلاثة: المتن ٤٠٠، والعناوين ٦٠٠، والتوكيد ٧٠٠. */
const FONT_FILES: { weight: number; url: string; range: string }[] = [
  { weight: 400, url: arabic400, range: ARABIC_RANGE },
  { weight: 400, url: latin400, range: LATIN_RANGE },
  { weight: 600, url: arabic600, range: ARABIC_RANGE },
  { weight: 600, url: latin600, range: LATIN_RANGE },
  { weight: 700, url: arabic700, range: ARABIC_RANGE },
  { weight: 700, url: latin700, range: LATIN_RANGE },
];

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, '&quot;');
}
