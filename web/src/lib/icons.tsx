/* ============================================================
   ربط مفاهيم المنصة بأيقونات Lucide.

   المرجع الوحيد: `naf-icons.md` من `fahadaali/naf-ui`. **والإصدارُ في
   `.naf-version` وحده** — كان مكتوباً هنا أيضاً (`v1.42.0`) والملفُّ يقول
   غيره (`v1.43.0`)، فصار في المستودع إصداران مُعلَنان لسجلٍّ واحد. ورقمُ
   الإصدار عقد (§9)، ورقمان لعقدٍ واحد أسوأ من غياب الرقم.

   لا تُضِف مفتاحاً هنا قبل تسجيل معناه في السجلّ — القاعدة في
   CLAUDE.md §3: المعنى الواحد أيقونة واحدة في المنصات الخمس.
   ============================================================ */

import {
  Activity,
  Milestone,
  ArrowDown,
  Ban,
  BookX,
  Boxes,
  CalendarClock,
  CalendarX,
  Pin,
  ClipboardPaste,
  Copy,
  Import as ImportIcon,
  LoaderCircle,
  Unplug,
  ExternalLink,
  FileClock,
  FileDiff,
  RotateCcwClock,
  ArrowLeft,
  ArrowUp,
  BadgeCheck,
  BookCheck,
  BookMarked,
  BookOpenText,
  BookText,
  Bell,
  Briefcase,
  Calendar,
  CircleAlert,
  CircleCheck,
  CircleQuestionMark,
  CirclePause,
  CircleSlash,
  CircleX,
  Clock,
  Download,
  FileImage,
  FileOutput,
  FilePlusCorner,
  FileSearch,
  FileText,
  FileType,
  Folder,
  Globe,
  Highlighter,
  Hourglass,
  Library,
  LifeBuoy,
  Link2,
  Link2Off,
  Menu,
  MessageSquare,
  Monitor,
  MessageSquareWarning,
  Mic,
  Moon,
  Paperclip,
  Pencil,
  Plus,
  Quote,
  RefreshCw,
  Replace,
  RotateCcw,
  ScanText,
  ScrollText,
  Server,
  Search,
  Send,
  Share2,
  ShieldCheck,
  ShieldX,
  Plug,
  UserRound,
  SlidersHorizontal,
  Settings,
  SpellCheck,
  Square,
  SquarePen,
  Stamp,
  Sun,
  Swords,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  TriangleAlert,
  Upload,
  Users,
  Wrench,
  X,
  FilePen,
  CircleStop,
  SignalHigh,
  SignalMedium,
  SignalLow,
} from 'lucide-react';

/** المقاسات الثلاثة في naf-icons.md — لا مقاس رابع. */
export const ICON_SM = 16; // داخل النصوص والشارات
export const ICON_MD = 20; // داخل الأزرار والحقول — الافتراضي
export const ICON_LG = 24; // في التنقّل والعناوين

/** المفتاح هو المعنى، لا الشكل. كل سطر مطابق لصفّ في naf-icons.md. */
export const Icon = {
  // الإجراءات
  add: Plus,               // إضافة — الفعل، ولا `FilePlusCorner` (صحيفة دعوى)
  edit: Pencil,            // تعديل
  delete: Trash2,          // حذف
  search: Search,          // بحث
  upload: Upload,          // رفع
  pasteText: ClipboardPaste, // لصق النصّ — وليست ClipboardList (سجلّ النظام)
  import: ImportIcon,      // استيراد
  download: Download,      // تنزيل
  export: FileOutput,      // تصدير
  share: Share2,           // مشاركة
  send: Send,              // إرسال — اتجاهية، انظر أدناه
  refresh: RefreshCw,      // تحديث
  proofread: SpellCheck,   // تدقيق لغوي
  rewrite: Replace,        // صياغة بديلة
  webSearch: Globe,        // البحث في الإنترنت
  moveUp: ArrowUp,         // نقل لأعلى
  moveDown: ArrowDown,     // نقل لأسفل
  close: X,                // إغلاق — ولا تُستعمل للحذف أبداً
  // الكيانات
  matter: Briefcase,       // ملف / مسألة
  consultation: MessageSquare, // استشارة
  contract: Stamp,         // عقد
  memo: FileText,          // مذكرة
  pleading: ScrollText,    // لائحة قضائية — اعتراضية واستئنافية
  statementOfClaim: FilePlusCorner, // صحيفة دعوى — اللائحة الافتتاحية
  internalPolicy: BookText,    // لائحة داخلية / سياسة — لا ScrollText
  judgmentAnalysis: ScanText,  // تحليل حكم قضائي
  documentReview: FileSearch,  // مراجعة وتدقيق مستند — الفعل لا الحالة
  // استدلال نظامي — ردُّ نصٍّ إلى موادّه. وثلاثةُ الكتب مفترقة في naf-icons.md:
  // `BookOpen` مركز المعرفة، و`BookCheck` إسنادٌ متحقَّق منه (شارةٌ تحت ردّ)،
  // وهذه بطاقةُ خدمة. ولا تُستعمل لحفظ صفحةٍ أو تعليمها — تلك `Bookmark`.
  legalBasis: BookMarked,
  // التأصيل الفقهي — النصُّ المنقول من كتاب الفقه، لا الكتاب ولا مكانُه:
  // `BookMarked` بطاقةُ خدمة، و`BookOpen` مركزُ المعرفة، و`BookCheck` شارةُ تحقّق.
  fiqhGrounding: BookOpenText,
  // مبدأ قضائي — naf-icons.md تحت «المبادئ القضائية». سابقةٌ على طريق القضاء،
  // لا القضيةُ (`Gavel`) ولا الجلسة (`Scale`) ولا العقد (`Stamp`).
  principle: Milestone,
  // مصدر خارجي — البنيةُ لا المحتوى: جدولُ المصادر وترويسةُ مجموعة النتائج.
  externalSource: Server,
  litigation: Swords,          // التقاضي — تصنيف لا كيان
  appointment: Calendar,   // موعد
  attachment: Paperclip,   // مرفق
  officialSource: BadgeCheck, // مصدر رسمي — وليست ShieldCheck (صلاحيات)
  citationChecked: BookCheck, // إسناد مُتحقَّق منه — وليست CircleCheck (اعتماد)
  clauseBank: Library,     // بنك البنود
  folder: Folder,          // مجلّد
  tools: Wrench,           // الأدوات
  systemCheck: Activity,   // فحص النظام — الفعل
  connected: Link2,        // مربوط
  disconnected: Link2Off,  // غير مربوط
  aiTool: Plug,            // أداة مربوطة — كيانٌ، وحالُها `connected`/`disconnected`. وليست Server (مصدرٌ تقرأ منه المنصة)
  guest: UserRound,        // ضيف — وليست User (عميل فرد) ولا UserPlus (عميل محتمل)
  vectorIndex: Boxes,      // الفهرس المتجهي — وليست Database (قاعدة بيانات)
  // حالات تضمين الوثيقة المرفوعة — naf-icons.md تحت «تضمين الوثيقة المرفوعة».
  // و«مضمَّنة» تأخذ `vectorIndex` أعلاه — أيقونةَ المكان الذي صارت فيه — فلا
  // صفّ لها، ولا `CircleCheck`: صحٌّ أخضر على وثيقةٍ لم تُقرأ يُقرأ اعتماداً.
  embedding: LoaderCircle, // جارٍ التضمين — عملٌ يجري، كـ«جارٍ التنفيذ»
  awaitingIndex: Unplug,   // بانتظار الفهرس — مرفقٌ لم يُوصَل، وليست Clock ولا Link2Off
  // استيرادٌ لم يكتمل — naf-icons.md تحت العنوان نفسه. وقفةٌ تُكمَل، لا فشل ولا انتظارُ مراجع.
  importPaused: CirclePause,
  // الحالات
  approved: CircleCheck,   // معتمد
  pendingReview: Clock,    // بانتظار المراجعة
  rejected: CircleX,       // مرفوض — وليست X (إغلاق)
  warning: TriangleAlert,  // تحذير
  failed: CircleAlert,     // فشل — وليست TriangleAlert (تحذير: لم يقع بعد)
  changesRequested: MessageSquareWarning, // مطلوب تعديلات — وليست CircleX (مرفوض)
  awaitingClarification: CircleQuestionMark,      // بانتظار توضيح — وليست Clock
  accessDenied: ShieldX,   // الوصول مرفوض — وليست CircleX (مرفوض: حكمٌ على مستند)
  // حالات مراجعة المادة المستوردة — مسجَّلة في naf-icons.md تحت
  // «مراجعة المحتوى النظامي». والمعتمدة تأخذ `approved` أعلاه فلا صفّ لها.
  reviewEdited: SquarePen,  // محرَّرة — حالُ نصٍّ بعد التحرير، وليست Pencil (فعل التعديل)
  reviewExcluded: Ban,      // مستبعدة — مقطعٌ يُخرَج، وليست CircleX (مرفوض: مستند عاد بحكم)
  reviewDeferred: Hourglass, // مؤجَّلة — وليست Clock (بانتظار المراجعة: الحال التي خرجت منها)
  // حالُ الاسترجاع ونافذة سجلّ التعديلات — naf-icons.md تحت العنوان نفسه.
  // والإلغاء واقعةٌ نظامية لا قرارُ مراجعٍ عندنا، فلا `Ban` (مستبعدة).
  repealedArticle: BookX,   // ملغاة — أُلغيت بمرسوم، وليست Ban (قرار مراجع)
  amendmentLog: FileDiff,   // سجل التعديلات — ما فُعل بالمادة، وليست RotateCcwClock (ما صارت إليه)
  versionTimeline: RotateCcwClock, // الخط الزمني — «سجلّ النسخ» المسجَّلة أصلاً
  originalText: FileClock,  // الأصل — نصٌّ من زمنٍ مضى، وليست Archive (فعلُ الأرشفة)
  // حالُ النظام من بطاقته — naf-icons.md تحت «حالُ الاسترجاع ونافذة سجلّ التعديلات».
  repealedLaw: BookX,       // نظام لاغٍ — معنى «ملغاة» نفسه على النظام كلِّه
  lawPending: CalendarClock, // لم يبدأ العمل به — أجلٌ قادمٌ يبدأ عنده، ولا Hourglass (مؤجَّلة)
  scheduledRepeal: CalendarX, // تُلغى في ‹التاريخ› — أجلٌ يقطع ما كان جارياً
  keptAfterRepeal: Pin,     // مستبقاة بعد إلغاء النظام — ثُبِّتت وقد زال ما حولها
  copy: Copy,               // نسخ
  externalLink: ExternalLink, // رابط خارجي — الوجهة خارج النظام
  // حالات مستشار ناف — naf-icons.md «المواعيد والمسوّدات والاستيراد ورصد الأنظمة»
  // (fahadaali/naf-ui#79، يصدر v2.11.0).
  deadlineOverdue: CalendarX,  // فات بـ ‹N› يوم — أجلٌ انقطع
  deadlineUpcoming: CalendarClock, // يستحق اليوم · بعد ‹N› يوم — أجلٌ قادم
  done: CircleCheck,           // منجز
  draft: FilePen,              // مسودة
  importCancelled: CircleStop, // أُلغي الاستيراد — أوقفه صاحبه عمداً، وليست CircleX (مرفوض)
  priorityHigh: SignalHigh,    // أولوية عالية
  priorityMedium: SignalMedium, // أولوية متوسطة
  priorityLow: SignalLow,      // للعلم
  unknownStatus: CircleQuestionMark,   // غير معروف — قيمةٌ لا مقابل لها، ولا تُعرض خاماً
  // التحديد داخل المحادثة — naf-icons.md: «تظليل النصّ» تحت «التنسيق داخل
  // النصّ»، و«اقتباس» تحت «كتل المحتوى». والمعنى هو المعنى وإن اختلف الموضع:
  // قلمُ التظليل يظلّل كلماتٍ بعينها هنا كما يظلّلها في المحرر.
  // ولا أيقونة لـ«مسح التظليل»: لا صفَّ لها في السجلّ، و`Eraser` مأخوذةٌ
  // لـ«إعادة الافتراضي». فالزرّ نصٌّ بلا أيقونة حتى تُسجَّل.
  highlightText: Highlighter, // تظليل النصّ
  quote: Quote,             // اقتباس
  // الأعضاء والصلاحيات
  permissions: ShieldCheck, // صلاحيات
  members: Users,          // مستخدمو النظام جمعاً — وليست User (عميل فرد)
  enabled: CircleCheck,    // مفعّل
  disabled: CircleSlash,   // معطّل
  reactivate: RotateCcw,   // إعادة التفعيل — استعادة لا اعتماد، فلا UserCheck
  // التنقّل
  support: LifeBuoy,       // الدعم — قرار معتمد من المالك، بانتظار تسجيله في naf-icons.md
  notifications: Bell,     // الإشعارات
  menu: Menu,              // القائمة
  adminPanel: SlidersHorizontal, // لوحة الإدارة — وليست Settings (إعدادات) ولا LayoutDashboard (لوحة التحكم)
  settings: Settings,      // الإعدادات — في الشريط وفي «النظام»، رابطان لشاشة واحدة (naf-ui v2.13.0)
  next: ArrowLeft,         // التالي
  light: Sun,              // المظهر: الوضع الفاتح
  dark: Moon,              // المظهر: الوضع الداكن
  system: Monitor,         // المظهر: يتبع النظام
  // الوسائط وأنواع الملفات
  fileImage: FileImage,    // ملف صورة
  fileText: FileType,      // ملف نصّي — وليست FileText (مذكرة)
  micStart: Mic,           // بدء الإملاء
  micStop: Square,         // إيقاف التسجيل
  // تقييم الإجابة — إبهام لا مقياس، فلا Star
  helpful: ThumbsUp,
  needsWork: ThumbsDown,
} as const;

/* الأيقونات الاتجاهية:
   أسماء الأسهم والشيفرون في naf-icons.md مسجَّلة بمظهرها النهائي في
   RTL (رجوع = ArrowRight، التالي = ArrowLeft) — أي عكس المتعارف عليه
   في LTR — فتُستعمل كما هي بلا قلب إضافي، وإلا انقلبت مرّتين.
   أمّا ما لا يحمل اسمه جهةً — Send و LogOut — فيحتاج قلباً صريحاً،
   وهو مطبَّق في naf-app-shell.css من السجلّ على `.lucide-send`.
   الصياغة في السجلّ تحتمل قراءتين؛ السؤال مرفوع في audit/report.md. */

/** أيقونة نوع الاستشارة. كل الأنواع مسجَّلة في naf-icons.md، فلا احتياطي. */
export function ConsultationIcon({
  option,
  size = ICON_MD,
}: {
  option?: { iconKey?: keyof typeof Icon };
  size?: number;
}) {
  const Glyph = option?.iconKey ? Icon[option.iconKey] : Icon.consultation;
  return <Glyph size={size} aria-hidden />;
}
