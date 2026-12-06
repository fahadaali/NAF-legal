// عميل API للواجهة
import type { ReplyLength } from './replyLength';
import type { LocalExtract } from './extractText';
import { loginWithReturn, rememberLoginUrl, sessionLost } from './session';
import type { RailPlatform } from '../naf/ui/app-shell';

/** أدوار هذه المنصة، وألفاظها في naf-terms.md §١٠. لا رابع لها. */
export type PlatformRole = 'admin' | 'editor' | 'viewer';

/**
 * الألفاظ المسجَّلة للأدوار. مصدرها واحد هنا لا في كل شاشة تعرض دوراً:
 * لفظان لمعنى واحد هما الانحراف الذي يمنعه السجلّ.
 *
 * `admin` و `viewer` من naf-terms.md §٢ «تسميات الحقول والأعمدة»، و«مدير»
 * ممنوعة هناك صراحةً للـ Administrator. و`editor` من §١٠، وهو الوحيد الذي
 * لم يكن له مقابل مسجَّل قبل أدوار الدخول الموحّد.
 */
export const ROLE_LABELS: Record<PlatformRole, string> = {
  admin: 'مسؤول',
  editor: 'محرّر',
  viewer: 'مستخدم (اطّلاع)',
};

export interface User {
  id: string;
  email: string;
  role: PlatformRole;
  name?: string;
  must_change_password?: boolean;
  /** رابط صورة العضو من المركز (مطالبة `picture`)، أو null حين لا صورة له. */
  picture?: string | null;
}

/** عضو في هذه المنصة — سجلّه المحلي مقابلَ هويته في المركز. */
export interface Member {
  user_id: string;
  display_name: string | null;
  email: string | null;
  role: PlatformRole;
  is_active: boolean;
  last_seen_at: number | null;
  created_at: number | null;
  /** صفّ القارئ نفسه: لا يعطّل نفسه ولا يغيّر صلاحيته. */
  is_self: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  consultation_type: string | null;
  folder_id?: string | null;
  created_at: number;
  updated_at: number;
  /** `mcp` لما بدأ في أداةٍ مربوطة، ومعه اسمُها — علامة «من {الأداة}» (هجرة 0043). */
  origin?: string | null;
  origin_client?: string | null;
}

/** ربطُ أداة ذكاءٍ اصطناعي — `naf-terms.md` §١٥. والحالة «مربوط» أو «غير مربوط» وحدهما. */
export interface McpConnection {
  id: string;
  client_name: string | null;
  subject_kind: 'member' | 'guest';
  created_at: number;
  last_used_at: number | null;
  status: 'connected' | 'not_connected';
  /** في لوحة الإدارة وحدها. */
  owner_name?: string | null;
  owner_email?: string | null;
}

export interface McpGuest {
  id: string;
  email: string;
  created_at: number;
  status: 'connected' | 'not_connected';
}

export interface Folder {
  id: string;
  name: string;
  color: string;
  count: number;
}

export type FieldType = 'text' | 'number' | 'textarea';
export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  placeholder?: string;
}
export interface FileRequest {
  enabled: boolean;
  label: string;
  required: boolean;
  allow_text: boolean;
}
export interface ConsultConfig {
  key: string;
  label: string;
  system_prompt?: string;
  file: FileRequest;
  fields: FieldDef[];
}

/** أسلوب المخرَج: النصّ الساري، وهل عدّلته الإدارة، وموضعُ اسم الشركة فيه. */
export interface OutputStyle {
  prompt: string;
  customized: boolean;
  firm_token: string;
}

// طلب إضافة نظام غير موجود في قاعدة المعرفة
export type RegulationRequestStatus = 'pending' | 'approved' | 'rejected';

export interface RegulationRequestInput {
  name: string;
  url?: string;
  has_bylaw: boolean;
  bylaw_url?: string;
  note?: string;
  source: 'chat' | 'support';
  conversation_id?: string | null;
}

export interface RegulationRequest {
  id: string;
  name: string;
  url: string | null;
  has_bylaw: number;
  bylaw_url: string | null;
  note: string | null;
  source: 'chat' | 'support';
  status: RegulationRequestStatus;
  admin_note: string | null;
  created_at: number;
  handled_at: number | null;
  requester_email?: string;
  requester_name?: string | null;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  metadata_json?: string;
  created_at: number;
  /** تقييمُ صاحب المحادثة لهذا الردّ (١ أو −١) — يأتي مع المحادثة لا بنداءٍ لكل ردّ. */
  rating?: number | null;
}

/**
 * مصدرٌ استند إليه الردّ — كما يصل من مسار المحادثة.
 *
 * كان ثلاثة حقول لا تُفتح: العنوان والمادة والدرجة. وما زاد عليها هو ما
 * يجعل الشارة باباً — `id` يفتح المادة، والباقي يُعرَف به النصّ.
 *
 * **والحقول الزائدة كلُّها اختيارية عمداً:** الاستشهادات المحفوظة قبل هذا
 * التغيير لا تحملها، وهي معروضةٌ في محادثاتٍ قائمة. فتُقرأ كما هي، ويُفتح
 * منها ما يمكن فتحه بالعنوان ورقم المادة.
 */
export interface Citation {
  title: string;
  ref?: string;
  score?: number;
  /** `legal` مقطعٌ مستورد له مادةٌ تُفتح · `document` وثيقةٌ مرفوعة ·
      `external` مقطعٌ من مصدرٍ خارجيّ (كتب الفقه). */
  source?: 'legal' | 'document' | 'external';
  /** معرّف المقطع في `legal_chunks` — أدقّ ما يُفتح به. */
  id?: string;
  lawId?: string;
  articleNo?: string;
  docType?: string;
  instrument?: string;
  instrumentNo?: string;
  authority?: string;
  issueDate?: string;
  issueDateHijri?: string;
  sourceUrl?: string;
  // ── ما يزيد في المقطع الخارجي ──
  /** معرّف المصدر واسمُه — «تراث»، «المكتبة الشاملة». */
  sourceId?: string;
  sourceLabel?: string;
  /** من المتن أم من الحاشية. والحاشية كلام المحقِّق لا المصنِّف. */
  section?: 'متن' | 'حاشية';
  /** نصُّ المقطع كما وصل — المصدر الخارجي لا يُجلب ثانيةً من قاعدتنا. */
  text?: string;
}

/** تظليلٌ محفوظ على رسالة — بإزاحتيه ومقتطعه الشاهد. */
export interface Highlight {
  id: string;
  message_id: string;
  start_off: number;
  end_off: number;
  text: string;
  created_at: number;
}

/**
 * قالب المستند — الخط والأحجام ونطاق الكتابة.
 *
 * مصدرٌ واحد لقالبَي Word والطباعة معاً: ما يُصدَّر وما يُطبع مستندٌ واحد.
 * والقيم تُضبط داخل حدودها في الخادم، فما يصل هنا صالحٌ للاستعمال كما هو.
 */
export interface DocTemplate {
  fontFamily: string;
  headingPt: number;
  bodyPt: number;
  marginTopMm: number;
  marginBottomMm: number;
  marginSideMm: number;
}

/**
 * حال استخراج نصّ المرفق.
 *
 * `uploading` بايتاته في الطريق ولم تصل بعد — حالٌ **محلّية** لا يردّها الخادم:
 * الشارة تولد مع اختيار الملف لا مع ردّ الرفع، وإلا مرّت لحظةٌ بلا شارة يُرسَل
 * فيها السؤال بلا مرفقه. و`pending` وصل ونصُّه يُقرأ، و`ready` نصُّه يبلغ
 * المساعد، و`error` ملفٌّ قائم يُفتح ويُنزَّل ولا نصَّ له في السياق.
 */
export type ParseStatus = 'uploading' | 'pending' | 'ready' | 'error';

export interface Attachment {
  id: string;
  /** الرسالة التي أُرسل معها. `null` — رُفع ولم يُرسَل، فمكانُه صندوق الكتابة. */
  message_id: string | null;
  filename: string;
  mime: string;
  size: number;
  parse_status: ParseStatus;
  created_at: number;
}

/* ============================================================
   شكل الردّ يتبع طبيعة الطلب — والفرعان كلاهما لازم.

   منذ `naf-auth@v3.0.0` يفرّق الوسيط بين تصفّحٍ ونداءٍ برمجي بطبيعة الطلب،
   فنداء `fetch` بلا جلسة يأخذ 401 ومعه `login`، والعضو الموقوف يأخذ 403
   ومعه `denied`. وبدون قراءة الفرعين هنا:

     انتهاء الرمز  → خطأ شبكة مبهم (الرمز يعيش ربع ساعة، فهذا يقع كثيراً)
     إيقاف العضو   → شاشة خاوية بلا سبب

   ولا يُكتفى بإعادة تحميل الصفحة عند 401: التحميل يعيد الطلب على الوسيط
   تنقّلَ متصفحٍ فيحوّل — لكنه يفقد ما كان القارئ يفعله، ويدور بلا نهاية إن
   كان سبب الردّ رفضاً لا انتهاء جلسة.
   ============================================================ */

/**
 * يقرأ فرعَي المنع. يعيد `true` إن تولّى الأمر — وعندها لا يُكمل النداء ولا
 * يُظهر خطأً: إمّا أن الصفحة على وشك أن تُغادر، وإمّا أن الشريط رُفع.
 *
 * **والتحويل يتبع من بدأ النداء.** نداءٌ بدأه القارئ — إرسالٌ أو حفظ أو فتحُ
 * شاشة — يُحوَّل عنده فوراً: هو واقفٌ أمام نتيجة لن تأتي. ونداءٌ بدأه مؤقّتٌ
 * في الخلفية — إشعاراتٌ كلَّ دقيقة، أو جسُّ دورٍ يجري — لا ينتظره أحد، فتحويلُه
 * ينتزع الشاشة من تحت عين قارئها بلا سبب يراه. ذاك يرفع شريطاً ويترك الشاشة.
 *
 * ووجهة العودة من موضع المتصفّح لا من مسار الطلب: الوسيط يبني `next` من
 * المسار — وهو مسار برمجي (`/api/auth/me` مثلاً) — فالعودة بعده تضع القارئ
 * أمام ردّ JSON خام.
 */
function handleAuthRedirect(res: Response, data: unknown, background = false): boolean {
  const body = (data ?? {}) as { login?: string; denied?: string };

  if (res.status === 401 && body.login) {
    rememberLoginUrl(body.login);
    if (background) sessionLost();
    else loginWithReturn(body.login);
    return true;
  }
  // الرفض حكمٌ على العضوية لا انتهاءُ رمز: لا يُصلحه دخولٌ جديد، فلا شريط
  // يَعِد بالعودة. وصفحةُ الرفض تقول السبب، وهي وجهةٌ بذاتها.
  if (res.status === 403 && body.denied) {
    window.location.href = body.denied;
    return true;
  }
  return false;
}

/**
 * انتهت الجلسة في منتصف فعلٍ طويل — يُرمى ولا يُحوَّل.
 *
 * الاستيراد يتجاوز عمر الرمز حتماً، وتحويلُه يُفقده موضعَه فيبدأ من الصفر
 * ويتجاوز الرمز ثانيةً. فيُرمى هذا ليقف الفعل عنده، ويُجدِّد القارئ جلسته
 * في نافذةٍ جانبية (`renewSessionInWindow`)، ثم يُعاد النداء نفسه.
 */
export class SessionExpired extends Error {
  constructor(public login: string) {
    super('session expired');
  }
}

/** يرمي `SessionExpired` عند ٤٠١ بدل التحويل — للفعل الطويل وحده. */
function throwIfSessionExpired(res: Response, data: unknown): void {
  const body = (data ?? {}) as { login?: string };
  if (res.status === 401 && body.login) {
    rememberLoginUrl(body.login);
    throw new SessionExpired(body.login);
  }
}

/** وعدٌ لا يُحلّ: التحويل جارٍ، فلا نتيجة بعده ولا خطأ. */
function pending<T>(): Promise<T> {
  return new Promise<T>(() => {});
}

/**
 * حصيلةُ شوطٍ من تصريف طابور التضمين — للطابورين معاً.
 *
 * و`failed` هنا لأن الشوط يمضي على دفعات معزولة: دفعةٌ تتعثّر تُترك في
 * الطابور ولا توقف ما بعدها. فبلا هذا الحقل ينقص العدد قليلاً ثم يقف،
 * ولا شيء في الشاشة يقول لماذا — فيعيد المسؤول الضغط ويظنّ الزرّ معطَّلاً.
 */
export interface EmbedDrain {
  embedded: number;
  remaining: number;
  /** ما تعثّرت دفعتُه فبقي في الطابور. */
  failed?: number;
  /** سببُ أوّل تعثّر — للسجلّ لا للشاشة: نصُّه من وقت التشغيل. */
  error?: string;
  /** سبب التخطّي — الفهرس المتجهي غير مهيّأ. */
  skipped?: string;
}

/** حالة المحتوى النظامي المستورد. */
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
   * الفهرس المتجهي مقابَلاً بسجلاته — يُطلب صراحةً (`legalStats(…, true)`).
   * `actual` ما في الفهرس فعلاً، و`orphans` ما زاد فيه على سجلاته.
   */
  vectors?: { actual: number | null; expected: number; orphans: number | null };
}

/**
 * مرشّحات مواد الأنظمة في البحث (§6-1 من وثيقة الاستيراد): النظام والنوع
 * والباب، و«تشمل الملغاة» للباحث القانوني. والتصفية نفسها في طبقة الاسترجاع.
 */
export interface LegalSearchFilters {
  lawId?: string | null;
  docType?: string | null;
  book?: string | null;
  includeRepealed?: boolean;
}

/** نتيجة البحث في المنصة، مقسّمةً بمواضعها. */

/* ══ المبادئ القضائية (docs/legal-import.md §١٦) ══
   جدولٌ وحده لا مقطعُ مادة: لا يمرّ بأنواع الموادّ ولا بشاشاتها. */

/** حالُ المبدأ كما يكتبها المصدر — أربعٌ، وكلُّها تُعرض بتحذيرها. */
export type PrincipleStatus = 'نافذ' | 'نافذ_بتحذير' | 'أساسه معدَّل' | 'أساسه ملغى';

export interface Principle {
  id: string;
  collectionId: string;
  collectionTitle: string;
  edition: string | null;
  parentLawId: string | null;
  principleNo: number;
  principleLabel: string;
  book: string | null;
  chapter: string | null;
  section: string | null;
  text: string;
  decisionNo: string | null;
  decisionDateH: string | null;
  ref: { volume?: number; page?: number } | null;
  /** مجلدُ المدوّنة الذي فيه صفحاتُ المبدأ — فارغٌ في مدوّنةٍ من مجلدٍ واحد. */
  volume?: number | null;
  /** القضية التي صدر فيها القرار كما طُبعت. */
  caseRef?: { kind: 'استئناف' | 'دعوى'; no: string } | null;
  similar: { decision_no: string | null; decision_date_h?: string; raw?: string; print_erratum?: string }[];
  related: { article_no: number; law?: string | null; law_id?: string | null; article_id?: string; state?: string }[];
  retrievalStatus: PrincipleStatus;
  retrievalWarning: string | null;
  sourceUrl: string | null;
  sourcePages: string | null;
}

export interface PrincipleCollection {
  collection_id: string;
  collection_title: string;
  edition: string | null;
  parent_law_id: string | null;
  principles: number;
  by_status: Partial<Record<PrincipleStatus, number>>;
}

export interface PrincipleBook {
  book: string | null;
  principles: number;
  first_no: number;
}

/** ردُّ جمع جزءٍ من ملف المبادئ — بأسطره المرفوضة إن رُفض. */
export interface PrincipleStageReport {
  ok: boolean;
  status: number;
  staged?: number;
  collections?: string[];
  error?: string;
  errors?: { line: number; error: string }[];
}

export interface PlatformSearch {
  chats: {
    conversation_id: string;
    title: string | null;
    /** مصدر المحادثة — علامة «من ‹الأداة›» في القائمة المرشَّحة أيضاً (هجرة 0043). */
    origin?: string | null;
    origin_client?: string | null;
    message_id: string;
    role: string;
    created_at: number;
    snippet: string;
  }[];
  outputs: {
    id: string;
    message_id: string;
    version: number;
    note: string | null;
    created_at: number;
    conversation_id: string;
    title: string | null;
    snippet: string;
  }[];
  kb: {
    articles: LegalArticle[];
    documents: { id: string; title: string; category: string | null; source_authority: string | null; status: string }[];
    /** المبادئ القضائية — مجموعةٌ بعد الموادّ. وخادمٌ أقدم لا يردّها. */
    principles?: Principle[];
  };
  /** مجموعةٌ لكلّ مصدرٍ خارجيّ، بحالتها — ومصدرٌ لم يُجب يُقال ولا يُسكت عنه. */
  external: ExternalGroup[];
  mode: string;
}

/**
 * ما سبره الفحص من باب تفويض مصدرٍ على OAuth.
 *
 * أسماءُ الحقول أسماءُ المواصفة (RFC 9728 و8414) لا ترجمةً لها: من يقرأ هذه
 * الشاشة يُطابقها بوثيقةِ خادمٍ أمامه، وترجمةُ اسمِ حقلٍ تقطع المطابقة.
 */
export interface DiscoveredAuth {
  resourceMetadata: string;
  resource?: string;
  authorizationServers: string[];
  scopesSupported?: string[];
  metadataUrl?: string;
  issuer?: string;
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
  registrationEndpoint?: string | null;
  grantTypesSupported?: string[];
  codeChallengeMethodsSupported?: string[];
  tokenEndpointAuthMethodsSupported?: string[];
  responseTypesSupported?: string[];
  authorizationResponseIssParameterSupported?: boolean;
  notes: string[];
}

/** صفُّ مصدرٍ خارجيّ في لوحة الإدارة. */
export interface AdminSource {
  id: string;
  label: string;
  kind: 'mcp';
  endpoint: string | null;
  role: 'fiqh' | 'legal';
  enabled: boolean;
  searchTool: string;
  args: Record<string, unknown>;
  queryField: string;
  /** اسم حقل السقف — فارغٌ يعني: لا تُرسل سقفاً لهذه الأداة. */
  limitField: string | null;
  maxResults: number;
  timeoutMs: number;
  tokenKey: string | null;
  authScheme: 'bearer' | 'basic' | 'oauth';
  lastChecked?: number | null;
  lastStatus?: string | null;
  lastError?: string | null;
}

/** نتائجُ مصدرٍ خارجيّ واحد، وحالُه. */
export interface ExternalGroup {
  sourceId: string;
  sourceLabel: string;
  status: 'ok' | 'unreachable' | 'unconfigured';
  hits: ExternalSearchHit[];
}

export interface ExternalSearchHit {
  /** الكتاب. */
  title: string;
  author?: string;
  /** الجزء والصفحة. */
  ref?: string;
  category?: string;
  text: string;
  url?: string;
  /** من المتن أم من الحاشية. والحاشية كلام المحقِّق لا المصنِّف. */
  section?: 'متن' | 'حاشية';
}

/** نظامٌ مستورد وحالُ مواده. */
export interface LegalLaw {
  law_id: string;
  law_title: string | null;
  parent_law_id: string | null;
  doc_type: string | null;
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
  /** حالُ النظام من بطاقته في البوابة كما وردت. */
  law_status?: string | null;
  /** النظام كلُّه لاغٍ — `1` أو `0`. */
  law_repealed?: number;
  /** لم يبدأ العمل به — مُقيَّماً بتاريخ اليوم. */
  law_pending?: number;
  law_effective_from?: string | null;
  /** الأنظمة التي تخصّها الوثيقة غيرَ نظامها الأصل (`related_law_ids`). */
  related_law_ids?: string[] | null;
}

/** نظامٌ بعنوانه — لسطر «يتعلق بـ». */
export interface LegalLawRef {
  law_id: string;
  law_title: string | null;
}

/** مادةٌ كما تُعرض — `text` وحده، ولا أثر لـ`embed_text`. */
/** بندٌ من الفحص الشهري — ما رُصد لنظامٍ في مصدره الرسمي. */
export interface UpdateFinding {
  id: string;
  law_id: string;
  law_title: string | null;
  /** amendment · status · instrument · dates · count · text · brief · missing · new_law · version · replacement · external */
  kind: string;
  /** ١ عالية · ٢ متوسطة · ٣ للعلم */
  level: number;
  detail: string;
  /** open · resolved · dismissed */
  state: string;
  first_run: string;
  last_run: string;
  /** imported · gone */
  resolved_how: string | null;
  resolved_at: number | null;
  dismiss_note: string | null;
  /** النظام في القاعدة — و«نظامٌ جديد» ليس فيها. */
  in_base: boolean;
  url: string | null;
  samples: string[];
  /** عدد المواد التي عليها تنبيهٌ منه الآن. */
  notices: number;
}

export interface UpdateChecksView {
  checks: { id: string; run: string; mode: string; summary: Record<string, unknown>; added: number; updated: number; resolved: number; created_at: number }[];
  open: UpdateFinding[];
  closed: UpdateFinding[];
}

export interface UpdateCheckResult {
  ok: boolean;
  duplicate: boolean;
  run: string;
  mode: 'full' | 'quick';
  added: number;
  updated: number;
  resolved: number;
  skipped_dismissed: number;
  notices: number;
}

export interface LegalArticle {
  id: string;
  /** حالُ الاسترجاع: `effective` · `effective_warning` · `repealed`. */
  retrievalStatus?: string;
  /** نصّ التحذير جاهزاً — يأتي من طبقة الاسترجاع لا يُركَّب في الشاشة. */
  retrievalWarning?: string | null;
  /** ما رصده الفحص الشهري في المصدر الرسمي ولم يُستورد — نصُّه جاهزٌ للعرض. */
  pendingUpdate?: string | null;
  hasDefect?: boolean;
  defectKind?: string | null;
  lawId: string | null;
  articleNo: string | null;
  /** «المادة الخامسة والأربعون» — كما تُكتب في النظام. */
  articleLabel: string | null;
  /** عنوان المادة إن وُجد: «التعريفات». */
  articleTitle: string | null;
  book: string | null;
  chapter: string | null;
  section: string | null;
  lawTitle: string | null;
  instrument: string | null;
  instrumentNo: string | null;
  authority: string | null;
  status: string;
  isRepealed: boolean;
  issueDate: string | null;
  issueDateHijri: string | null;
  effectiveFrom: string | null;
  effectiveFromHijri: string | null;
  /** نفاذٌ مؤجَّل: تاريخ النفاذ لم يحلّ بعد، فالنصّ سابقٌ لأوانه. */
  effectivePending: boolean;
  sourceUrl: string | null;
  text: string;
  /** جزء المادة المقسّمة — أجزاءُ مادةٍ واحدة لا موادّ. */
  part: string | null;
  partsTotal: number | null;
  isDuplicate: boolean;
  duplicateOf: string | null;
  duplicateIndex: number | null;
  hasAmendments: boolean;
  amendmentKind: string | null;
  /** هل النصّ المعروض نافذ؟ `false` يعني أنه الأصلي رغم وجود تعديل. */
  amendmentApplied: boolean;
  needsReview: boolean;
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
  // ── بطاقة النظام (§3-10) — مُقيَّمةً بتاريخ اليوم في طبقة الاسترجاع ──
  lawStatus?: string | null;
  lawRepealed?: boolean;
  lawPending?: boolean;
  lawEffectiveFrom?: string | null;
  scheduledRepealFrom?: string | null;
  keptAfterRepeal?: boolean;
  // ── المرفقات والرقم السابق (§3-11) والملاحق (§3-12) ──
  isAttachment?: boolean;
  /** المادة الأم للمرفق — يُعرض تحتها. */
  attachmentOf?: string | null;
  hasAttachment?: boolean;
  formerArticleNo?: string | null;
  /** ملحقٌ لا مادة: يُعرض بعنوانه، ورقمُه الاصطلاحيّ لا يُعرض أبداً. */
  isAnnex?: boolean;
  isMukarrar?: boolean;
}

/** قرار المراجع على مادة. */
export type ReviewAction = 'approve' | 'edit' | 'exclude' | 'defer' | 'note' | 'undo';

/** مرشّحات الطابور: نظامٌ واحد، أو دفعة استيراد، أو نوع. */
export interface ReviewFilters {
  queue?: string | null;
  lawId?: string | null;
  capturedAt?: string | null;
  docType?: string | null;
  /** نوع التعديل كما ورد في الملف — من قائمة الأنواع الحيّة. */
  amendmentKind?: string | null;
}

function reviewQuery(f: ReviewFilters, offset?: number, limit?: number): string {
  const p = new URLSearchParams();
  if (f.queue) p.set('queue', f.queue);
  if (f.lawId) p.set('law_id', f.lawId);
  if (f.capturedAt) p.set('captured_at', f.capturedAt);
  if (f.docType) p.set('doc_type', f.docType);
  if (f.amendmentKind) p.set('amendment_kind', f.amendmentKind);
  if (offset !== undefined) p.set('offset', String(offset));
  if (limit !== undefined) p.set('limit', String(limit));
  return p.toString();
}

/**
 * سقف المعرّفات في نداء الاعتماد الجملي الواحد.
 *
 * يقابل `BULK_LIMIT` في `src/lib/legal.ts`، وهو مكتوبٌ هنا ليقسّم المرسِل
 * تحديداً أكبر منه على دفعات قبل أن يرسل. واختلافُه عن سقف الخادم لا يمرّ
 * صامتاً: الخادم يردّ الزائد في `failed` بمعرّفه، ويردّ سقفه في `limit`.
 */
export const REVIEW_BULK_LIMIT = 50;

/** عدّاد طابورٍ واحد: المنجز من الإجمالي. */
export interface QueueCount {
  key: string;
  pending: number;
  done: number;
}

/** لوحة حال المراجعة. */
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

/** قيدٌ في سجلّ التدقيق: الحقل، وقيمتاه، وصاحبه، ووقته. */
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

/** نافذة التعديلات الخام — تُقرأ بطلبٍ صريح ولا تأتي مع نتائج البحث. */
/** نسخةٌ في الخطّ الزمني — أوّلها الأصل وآخرها المعتمد. */
export interface TextVersion {
  seq: number;
  text: string;
  label: string | null;
  from_instrument: string | null;
  from_date: string | null;
  current: boolean;
}

/** حدثُ تعديلٍ مفكَّك: ما فُعل، وهل وقع، ولمَ لم يقع. */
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

export interface LegalAmendment {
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
  versions: TextVersion[];
  events: AmendmentEvent[];
  /** كيف رُبطت نوافذ التعديل — للتدقيق لا للعرض. */
  amend_link?: string | null;
  /**
   * الاعتماد الذي أسقطته دفعةٌ غيّرت النصّ (§6-6)، والنصُّ الذي اعتُمد.
   * `null` إن لم يسقط اعتمادٌ عن المادة.
   */
  prior_review?: {
    status: string;
    by: string | null;
    at: number | null;
    text: string | null;
    note: string | null;
  } | null;
}

/** مادةٌ تغيّر فيها شيء — القديم والجديد جنباً إلى جنب. */
export interface LegalChunkChange {
  id: string;
  fields: string[];
  old_article_no: string | null;
  new_article_no: string | null;
  old_status: string;
  new_status: string;
  old_text: string;
  new_text: string;
  /** التنبيه الجديد — حين تغيّر وحده أو مع غيره. */
  new_amend_note?: string | null;
  /** تاريخ الإلغاء المجدول الجديد `YYYY-MM-DD`. */
  new_scheduled_repeal_from?: string | null;
}

/** فرقُ ملفٍ عن القاعدة قبل أن يُكتب منه شيء. */
export interface LegalImportDiff {
  added: number;
  changed: number;
  unchanged: number;
  missing: number;
  missing_ids: string[];
  changes: LegalChunkChange[];
  changes_truncated: number;
  law_ids: string[];
}

/** نسخةٌ أُزيحت من مادة، ومعها الجاري اليوم. */
export interface LegalChunkVersion {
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
  origin: string | null;
  current_text: string | null;
  current_article_no: string | null;
}

/** ملفٌّ في سجلّ الاستيراد — أجزاؤه مجموعةٌ بمعرّف دفعته. */
export interface LegalImportRecord {
  id: string;
  filename: string | null;
  lines: number;
  inserted: number;
  updated: number;
  failed: number;
  created_at: number;
  /** `correction` دفعةُ تصحيح بيانات · `import` استيرادٌ عاديّ. */
  kind: string | null;
  /** ما حُذف في ختام الدفعة ممّا غاب عنها. */
  deleted?: number;
  /** بصمة الملف SHA-256 — تُطابَق ببصمة المُرسِل. */
  file_sha256?: string | null;
  batch_id?: string | null;
  /** كم نداءً حمل الملف. */
  parts?: number;
}

/** ما سيقع إن كُتبت دفعةٌ جُمعت — يُعرض قبل الكتابة. */
export interface LegalCommitPlan {
  batch_id: string;
  state: string;
  staged: number;
  laws: number;
  /** أسطرٌ تُخطّيت عند الرفع — ولا حذفَ معها لما غاب. */
  failed: number;
  /** ما في القاعدة من أنظمة الملف ولم يرد فيه. */
  orphans: number;
  locked: string[];
}

/** أين بلغت كتابة الدفعة — وأثرُها حتى الآن. */
export interface LegalCommitProgress {
  done: boolean;
  remaining: number;
  inserted: number;
  updated: number;
  archived: number;
  superseded: number;
  deleted: number;
  import_id: string | null;
}

/** خطوةٌ من المقارنة على ما جُمع — والمقارنةُ كلُّها مجموعُ خطواتها. */
export interface LegalDiffStep {
  rows: number;
  added: number;
  changed: number;
  unchanged: number;
  changes: LegalChunkChange[];
  /** آخر ما قوبل — منه تبدأ الخطوة التالية. */
  after: number;
  remaining: number;
  done: boolean;
  /** في الخطوة الأخيرة وحدها: الغائبُ يُقاس على الملف كلِّه. */
  missing?: number;
  missing_ids?: string[];
  law_ids?: string[];
}

/** سطرٌ رُفض، برقمه في الملف وسببه. */
export interface LegalLineError {
  line: number;
  code: string;
  error: string;
  id?: string;
  keys?: string[];
}

/** سببٌ واحد مجموعاً على الملف كلّه — لا على المعروض من أسطره. */
export interface LegalErrorGroup {
  code: string;
  error: string;
  count: number;
  lines: number[];
  keys?: string[];
}

/** تقرير دفعة استيراد — كما يردّه `/api/legal/import`. */
export interface LegalImportReport {
  ok: boolean;
  written?: boolean;
  lines?: number;
  accepted?: number;
  inserted?: number;
  updated?: number;
  failed?: number;
  error_summary?: LegalErrorGroup[];
  errors?: LegalLineError[];
  errors_truncated?: number;
  warnings?: string[];
  /** مواد أُرشِفت نسخُها القديمة قبل الكتابة فوقها. */
  archived?: number;
  /** نسخٌ دخلت سجلّ التحديث من `text_superseded` بتاريخ تعديلها. */
  superseded?: number;
  /** المقارنة: يُملأ في وضع `dry_run` وحده. */
  diff?: LegalImportDiff;
  embed_text_truncated?: number;
  embed_text_built?: number;
  /** موادّ ستُحجب عن الاسترجاع حتى تُراجَع. */
  needs_review?: number;
  /** موادّ عُدِّلت ونصُّها المعروض أصليّ. */
  amendment_pending?: number;
  /** سجلاتٌ لم تمرّ بختم الحالة. */
  unstamped?: number;
  /** ما جُمع من الجزء جانباً — في `stage` وحده. */
  staged?: number;
  pending_embeddings?: number;
  error?: string;
}

/**
 * `background` يوسم نداءً بدأه مؤقّتٌ لا قارئ.
 *
 * وهو الوسم الوحيد الذي يفرّق مسارَي ٤٠١، فلا يُوضع إلا على جَسٍّ دوريّ. ووضعُه
 * على نداءٍ ينتظره القارئ يجعله يقف أمام شاشةٍ لا تتحرّك.
 */
async function req<T>(path: string, opts: RequestInit = {}, background = false): Promise<T> {
  const method = (opts.method ?? 'GET').toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD';
  let res: Response;
  let data: unknown;
  try {
    ({ res, data } = await fetchHeld(
      `/api${path}`,
      () => ({
        ...opts,
        headers: { 'content-type': 'application/json', ...(opts.headers ?? {}) },
        credentials: 'same-origin',
        /* القراءة وحدها تُقطع بمهلة: كتابةٌ تُقطع وهي جارية في الخادم ثم
           يُعيدها صاحبها تجعل كتابتين. وما جاء بإشارته يبقى على إشارته. */
        signal: opts.signal ?? (isRead ? AbortSignal.timeout(READ_TIMEOUT_MS) : undefined),
      }),
      /* والشاشة لا تصبر على الحدّ: القارئ أمامها ينتظر، ودقيقتان من الدوران
         أسوأ من جملةٍ تقول له ما وقع. والحدُّ أبعد من أن يبلغه عملٌ باليد. */
      { tries: READ_AUTH_UNAVAILABLE_TRIES, waitOnLimit: false }
    ));
  } catch (e) {
    // انقطاعٌ أو مهلة — والقارئ يقرأ المصطلح المسجَّل لا نصَّ المتصفّح بالإنجليزية.
    if (isNetworkError(e)) throw new Error(MSG_NETWORK);
    throw e;
  }
  if (handleAuthRedirect(res, data, background)) return pending<T>();
  if (!res.ok) {
    const error = (data as { error?: string }).error;
    // `auth_unavailable` رمزٌ من الوسيط لا جملة: بقي بعد المحاولات، فهو عطلٌ في النظام.
    throw new Error(!error || error === 'auth_unavailable' ? MSG_SERVER : error);
  }
  return data as T;
}

/**
 * مهلةُ القراءة. `fetch` لا مهلة له: طلبٌ لا يصله ردٌّ كان يُبقي الشاشة تدور بلا
 * نهاية. ونصفُ دقيقة أطولُ من كل قراءةٍ سويّة في المنصة بفارقٍ كبير.
 */
const READ_TIMEOUT_MS = 30_000;

/**
 * محاولاتُ «تعذّر التحقق الآن» للنداء العادي — ثلاث، نحو ست ثوانٍ.
 *
 * الوسيط يردّ ٥٠٣ `auth_unavailable` حين يتعثّر التحقق عند المركز والجلسة باقية،
 * والطلب لم يبلغ المسار — فإعادتُه آمنة، قراءةً كان أو كتابة. وكان كلُّ نداءٍ
 * غير الاستيراد يعدّه فشلاً من أوّل مرّة، فيرى القارئ شاشةً فارغة أو الرمزَ خاماً.
 * وأقلُّ من محاولات الاستيراد: القارئ هنا ينتظر أمام الشاشة.
 */
const READ_AUTH_UNAVAILABLE_TRIES = 3;

/** naf-terms.md §٧ «فشل الاتصال» و«خطأ خادم». */
const MSG_NETWORK = 'تعذّر الاتصال. تحقق من الشبكة وأعد المحاولة';
const MSG_SERVER = 'حدث خطأ في النظام. أعد المحاولة بعد قليل';

/**
 * مهلةُ رفع الجزء ومقارنتِه — والمهلة تُرمى كانقطاع الشبكة.
 *
 * `fetch` لا مهلة له: طلبٌ لا يصله ردٌّ يبقى معلَّقاً، والشاشة تدور بلا نهاية
 * ولا جملة. فبعد هذه المدّة يُقطع، ويبقى الموضع محفوظاً ليكمل منه. وهي على
 * الرفع والمقارنة وحدهما: خطوةُ كتابةٍ تُقطع وهي جارية في الخادم ثم تُعاد تجعل
 * كتابتين على دفعةٍ واحدة.
 */
export const IMPORT_TIMEOUT_MS = 5 * 60 * 1000;

/** انقطع الطلب: الشبكة (`TypeError` من `fetch`) أو المهلة (`TimeoutError`). */
export function isNetworkError(e: unknown): boolean {
  return e instanceof TypeError || (e instanceof DOMException && e.name === 'TimeoutError');
}

/** كم نداءً يُكمل به الإلغاءُ ردَّ دفعةٍ على أجزاء — أربعة آلاف صورةٍ لكلٍّ، فخمسون تكفي ملفّاً بمئتي ألف سطر. */
const ABORT_CALLS = 50;

/** محاولات «تعذّر التحقق الآن» قبل أن يُعدّ فشلاً — مجموع الانتظار نحو دقيقة. */
const AUTH_UNAVAILABLE_TRIES = 8;

/**
 * نداءٌ من الفعل الطويل يصبر على «تعذّر التحقق الآن».
 *
 * الوسيط يردّ ٥٠٣ `auth_unavailable` حين يتعثّر التحقق من الرمز عند المركز
 * والجلسة باقية، ومعه `Retry-After`. والاستيراد يمتدّ أطول من عمر الرمز
 * فيبلغ هذا الردّ، وكان يعدّه فشلاً فيقف في منتصف الكتابة ويُردّ كلُّ ما كُتب.
 * والردّ يقع قبل المسار، فالطلب لم يبلغ الخادم وإعادتُه إرسالُه أوّلَ مرّة.
 *
 * و`init` دالّةٌ لا قيمة: لكل محاولةٍ مهلتُها (`AbortSignal.timeout`) وجسمُها.
 */
async function fetchHeld(
  url: string,
  init: () => RequestInit,
  { tries = AUTH_UNAVAILABLE_TRIES, waitOnLimit = true }: { tries?: number; waitOnLimit?: boolean } = {}
): Promise<{ res: Response; data: unknown }> {
  let limited = 0;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, init());
    const data = await res.json().catch(() => ({}));
    /* «تجاوزت حد الطلبات»: الحدُّ يُحكم قبل المسار (`src/index.ts`)، فالطلبُ المردود
       لم يكتب شيئاً وإعادتُه إرسالُه أوّلَ مرّة. والاستيراد يرسل أجزاءه متتاليةً
       بلا توقّف، فكان يبلغ الحدَّ في الملف الكبير — ويعدّ الردَّ فشلاً فيُلغي الدفعة
       كلَّها. فيصبر حتى تنفتح النافذة: دقيقتين ونصفاً على الأكثر، ونافذةُ الحدّ دقيقة. */
    if (res.status === 429 && waitOnLimit && limited < RATE_LIMIT_WAITS) {
      limited++;
      const after = Number(res.headers.get('retry-after')) || 10;
      await new Promise((resume) => setTimeout(resume, after * 1000 * Math.min(limited, 3)));
      continue;
    }
    const unavailable = res.status === 503 && (data as { error?: string }).error === 'auth_unavailable';
    if (!unavailable || attempt >= tries) return { res, data };
    const after = Number(res.headers.get('retry-after')) || 2;
    await new Promise((resume) => setTimeout(resume, after * 1000 * attempt));
  }
}

/** مرّاتُ الصبر على حدّ الطلبات في الفعل الطويل — عشرٌ ثم عشرون ثم ثلاثون ثانيةً لكلٍّ مما بعدها. */
const RATE_LIMIT_WAITS = 6;

/** كـ`req`، إلا أن انتهاء الجلسة يُرمى `SessionExpired` ولا يُحوِّل — للاستيراد. */
async function reqHeld<T>(path: string, opts: RequestInit | (() => RequestInit) = {}): Promise<T> {
  const { res, data } = await fetchHeld(`/api${path}`, () => {
    const o = typeof opts === 'function' ? opts() : opts;
    return {
      ...o,
      headers: { 'content-type': 'application/json', ...(o.headers ?? {}) },
      credentials: 'same-origin',
    };
  });
  throwIfSessionExpired(res, data);
  if (handleAuthRedirect(res, data)) return pending<T>();
  if (!res.ok) throw new Error((data as any).error ?? 'تعذّر الاتصال. تحقق من الشبكة وأعد المحاولة');
  return data as T;
}

export const api = {
  // المصادقة — قراءةُ الحساب وخروجٌ يُحوَّل، ولا شيء غيرهما.
  // وكان هنا `login` و`register`: مساراهما خلف وسيط الدخول الموحّد فلا
  // يبلغهما أحد، والكوكي الذي كانا يكتبانه لا يقرؤه شيء. أُسقطا مع
  // مساريهما — التفصيل في `src/routes/auth.ts`.
  // و`center` عنوانُ مركز الهوية — منه زرّ «كل المنصات» في الترويسة.
  // و`appearance` سجلّ المظهر من رمز المركز، أو null (عقد المظهر في السجل).
  me: () => req<{ user: User; center?: string | null; platform?: string | null; appearance?: unknown }>('/auth/me'),
  // منصات الشريط من المركز عبر خادم المنصة — نداءٌ في الخلفية: فشله شريطٌ بأوّله وآخره.
  railPlatforms: () => req<{ platforms: RailPlatform[] }>('/hub/rail', {}, true),
  // المظهر من حساب القارئ في المركز، عبر خادم المنصة — `lib/appearance.ts`.
  // نداءان في الخلفية: فشلهما لا يُعرض، والمطبَّق يبقى.
  accountAppearance: () => req<{ appearance: unknown }>('/hub/appearance', {}, true),
  saveAccountTheme: (theme: string) =>
    req<{ ok: boolean }>('/hub/appearance', { method: 'PUT', body: JSON.stringify({ theme }) }, true),
  // الخروج تنقّلُ متصفحٍ لا نداءُ `fetch`: يحذف الجلسة من KV ويُسقط الكوكي
  // ثم يحوّل — وثلاثتها تحتاج استجابةً يتّبعها المتصفح نفسه.
  //
  // والتحويلة تقصد المركز لا جذر هذه المنصة. والجذر كان يعيد الخارجَ إلى
  // شاشته في الحال: هو محميّ، فيحوّله الوسيط إلى المركز، وجلسة المركز لم
  // تُمسّ فتُصدر رمزاً جديداً. فيقرأ المستخدم أن الزرّ لا يعمل.
  //
  // و`POST` بنموذجٍ لا `location.href`: رابطٌ يُخرج صاحبَه بمجرّد فتحه تكفي
  // صورةٌ في صفحةٍ أجنبية لتشغيله — `<img src="…/auth/logout">` يُخرج قارئَها
  // من المنصة بلا علمه. والتنقّل يبقى تنقّلاً، فالردّ ٣٠٢ يتّبعه المتصفح كما
  // كان. وهو ما تفعله `naf-marketing` و`NAF-Accountant` أصلاً.
  logout: async () => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = '/auth/logout';
    document.body.appendChild(form);
    form.submit();
  },

  // أدوات الذكاء الاصطناعي المربوطة — §١٥
  mcpConnectInfo: (requestId: string) =>
    req<{ client_name: string | null; redirect_host: string; can_save: boolean }>(`/mcp/connect/${encodeURIComponent(requestId)}`),
  mcpApprove: (requestId: string) =>
    req<{ ok: true; redirect: string }>('/mcp/connect/approve', { method: 'POST', body: JSON.stringify({ request_id: requestId }) }),
  mcpConnections: () => req<{ connections: McpConnection[] }>('/mcp/connections'),
  mcpRevoke: (id: string) => req<{ ok: true }>('/mcp/connections/revoke', { method: 'POST', body: JSON.stringify({ id }) }),
  mcpAdminConnections: () => req<{ connections: McpConnection[] }>('/mcp/admin/connections'),
  mcpAdminRevoke: (id: string) =>
    req<{ ok: true }>('/mcp/admin/connections/revoke', { method: 'POST', body: JSON.stringify({ id }) }),
  mcpGuests: () => req<{ guests: McpGuest[] }>('/mcp/admin/guests'),
  mcpAddGuest: (email: string) => req<{ ok: true; id: string }>('/mcp/admin/guests', { method: 'POST', body: JSON.stringify({ email }) }),
  mcpRemoveGuest: (id: string) => req<{ ok: true }>(`/mcp/admin/guests/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // الأعضاء والصلاحيات — لمدير المنصة
  members: () => req<{ members: Member[] }>('/members'),
  setMemberRole: (id: string, role: PlatformRole) =>
    req(`/members/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  setMemberActive: (id: string, is_active: boolean, reason?: string) =>
    req<{ ok: true; reported: boolean }>(`/members/${id}/active`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active, reason }),
    }),

  // المحادثات
  listConversations: (q?: string, folder?: string) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (folder) params.set('folder', folder);
    const qs = params.toString();
    return req<{ conversations: Conversation[] }>(`/conversations${qs ? `?${qs}` : ''}`);
  },
  createConversation: (consultation_type: string) =>
    req<Conversation>('/conversations', { method: 'POST', body: JSON.stringify({ consultation_type }) }),
  /**
   * جلبةُ محادثة — بفتحها، أو بجَسِّ دورٍ يجري كلَّ أربع ثوانٍ.
   *
   * و`background` بيد المستدعي لأن النداء واحد والباعث اثنان: من فتح المحادثة
   * ينتظر ظهورها، ومن يجسّ دوراً يجري لا ينتظر شيئاً.
   */
  getConversation: (id: string, background = false) =>
    req<{
      conversation: Conversation;
      messages: Message[];
      attachments: Attachment[];
      /** دورٌ يجري في الخلفية الآن — بثُّه ذهب مع الصفحة وردُّه في الطريق. */
      generating?: boolean;
    }>(`/conversations/${id}`, {}, background),
  renameConversation: (id: string, title: string) =>
    req(`/conversations/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) }),
  deleteConversation: (id: string) => req(`/conversations/${id}`, { method: 'DELETE' }),

  // الملفات
  /**
   * يرفع ملفاً ويردّ قبل استخراج نصّه.
   *
   * `parse_status` في الردّ `pending` دائماً: الاستخراج يجري في الخادم بعده،
   * وتُسأل عنه `attachment` حتى يستقرّ.
   */
  uploadFile: async (conversationId: string, file: File, local?: LocalExtract | null) => {
    const fd = new FormData();
    fd.append('file', file);
    // نصٌّ اُستخرج في المتصفّح: الخادم يخزّنه ولا ينادي النموذج. وغيابُه يعني
    // «اقرأه أنت» — صورةٌ أو ممسوحٌ ضوئياً.
    if (local?.text) fd.append('text', local.text);
    /* أو صفحاتٌ بعضُها نصٌّ وبعضُها صور: يقرأ الخادم الصورَ وحدها، معاً لا
       واحدةً بعد واحدة، ثم يضعها في مواضعها بين صفحات النصّ. */
    else if (local?.pages && local.images?.length) {
      fd.append('layout', JSON.stringify(local.pages));
      local.images.forEach((img, i) => fd.append('page', img, `page-${i + 1}.jpg`));
    }
    const res = await fetch(`/api/files/upload/${conversationId}`, { method: 'POST', body: fd, credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (handleAuthRedirect(res, data)) return pending<any>();
    if (!res.ok) throw new Error((data as any).error ?? 'تعذّر الرفع. أعد المحاولة بعد قليل');
    return data as { id: string; filename: string; size: number; mime: string; parse_status: ParseStatus };
  },
  /** حال المرفق — تُسأل ما دامت الشارة تدور. */
  attachment: (id: string) => req<Attachment>(`/files/attachments/${id}`, {}, true),
  /** الملف كما رُفع — للنافذة العائمة. و`download` يقلب الترويسة إلى تنزيل. */
  attachmentFileUrl: (id: string, download = false) =>
    `/api/files/attachments/${id}/file${download ? '?download=1' : ''}`,
  /** النصّ المستخرَج — لِما لا يُعرض في إطار. */
  attachmentTextUrl: (id: string) => `/api/files/attachments/${id}/text`,
  /** يحذف مرفقاً لم يُرسَل بعد. والمرسَل جزءٌ من سجلّ المحادثة فلا يُحذف. */
  deleteAttachment: (id: string) => req<{ ok: true }>(`/files/attachments/${id}`, { method: 'DELETE' }),
  exportUrl: (messageId: string, format: 'docx' | 'txt') => `/api/files/export/${messageId}?format=${format}`,
  /** قالب المستند وهل رُفعت رأسية — تقرأهما نافذة الطباعة قبل أن تبني الصفحة. */
  docTemplate: () => req<{ template: DocTemplate; letterhead: boolean }>('/files/doc-template'),
  /** صورة الرأسية كما رُفعت — متجهةً إن كانت متجهة. */
  letterheadUrl: () => '/api/files/letterhead',

  // الإدارة
  /**
   * وثائق قاعدة المعرفة، ومعها حالُ الفهرس المتجهي وعددُ المنتظر منها.
   *
   * `vectorize` جزءٌ من الردّ لا نداءٌ ثانٍ: حالُ الوثيقة `pending` لا تُقرأ
   * إلا به — مع فهرسٍ مهيّأ هي «جارٍ التضمين»، ومع غير مهيّأ «بانتظار
   * الفهرس»، وبينهما فرقُ عملٍ يجري وعملٍ لن يجري.
   */
  kbDocuments: (background = false) =>
    req<{ documents: any[]; vectorize: boolean; pending_embeddings: number }>('/kb/documents', {}, background),
  deleteKbDocument: (id: string) => req(`/kb/documents/${id}`, { method: 'DELETE' }),
  reingestKbDocument: (id: string) => req(`/kb/documents/${id}/reingest`, { method: 'POST' }),
  /** يصرّف الوثائق المنتظرة للتضمين — نظير `legalEmbedPending` لمسار الرفع. */
  kbEmbedPending: (limit = 5) =>
    req<EmbedDrain>(`/kb/documents/embed-pending?limit=${limit}`, { method: 'POST' }),
  kbVersions: (id: string) => req<{ versions: any[] }>(`/kb/documents/${id}/versions`),
  kbTextUrl: (id: string) => `/api/kb/documents/${id}/text`,
  kbFileUrl: (id: string) => `/api/kb/documents/${id}/file`,
  kbVersionTextUrl: (id: string, vid: string) => `/api/kb/documents/${id}/versions/${vid}/text`,
  kbVersionFileUrl: (id: string, vid: string) => `/api/kb/documents/${id}/versions/${vid}/file`,
  // المحتوى النظامي المستورد — عقد الاستيراد في docs/legal-import.md
  /**
   * و`vectors` يسأل الفهرس المتجهي عن عدده — لصحّة القاعدة لا لجسّ الشريط.
   * و`cached` للجسّ الدوريّ: آخرُ إحصاءٍ في نصف الدقيقة الأخيرة لا مسحٌ جديد للقاعدة.
   */
  legalStats: (background = false, vectors = false, cached = false) =>
    req<LegalStats>(`/legal/stats${vectors ? '?vectors=1' : cached ? '?cached=1' : ''}`, {}, background),
  /** ما ينتظر التضمين وحده — لجسّ التضمين الجاري كل خمس ثوانٍ. */
  legalPending: (background = true) =>
    req<{ pending_embeddings: number }>('/legal/stats?light=1', {}, background),
  legalLaws: () => req<{ laws: LegalLaw[] }>('/legal/laws'),
  /** بحث المسؤول في المحتوى النظامي — لفظيّ بلا نموذج تضمين. */
  legalSearch: (q: string, limit = 20) =>
    req<{ results: LegalArticle[]; count: number }>(
      `/legal/search?q=${encodeURIComponent(q)}&limit=${limit}&lexical=1`
    ),
  /**
   * مادةٌ بعينها — بمعرّفها، أو بنظامها ورقمها، أو بعنوان نظامها ورقمها.
   *
   * والباب الثالث لاستشهادات المحادثات القديمة: حُفظت بعنوان النظام ورقم
   * المادة وحدهما. والمطابقة على العنوان تامّة في الخادم، فما لم يُطابق
   * يعود «المادة غير موجودة» ولا يُفتح تخميناً.
   */
  legalArticle: (by: {
    id?: string;
    lawId?: string;
    lawTitle?: string;
    articleNo?: string;
    /** الأرشيف يُفتح صراحةً: مادةٌ أُلغيت تُعرض بشارتها لا تُكتم. */
    includeRepealed?: boolean;
  }) => {
    const p = new URLSearchParams();
    if (by.id) p.set('id', by.id);
    if (by.lawId) p.set('law_id', by.lawId);
    if (by.lawTitle) p.set('law_title', by.lawTitle);
    if (by.articleNo) p.set('article_no', by.articleNo);
    if (by.includeRepealed) p.set('include_repealed', '1');
    return req<{ results: LegalArticle[]; count: number }>(`/legal/article?${p.toString()}`);
  },
  legalLaw: (lawId: string) =>
    req<{ law: LegalLaw; regulations: LegalLaw[]; decisions?: LegalLaw[]; related?: LegalLaw[]; relatedLaws?: LegalLawRef[] }>(`/legal/laws/${encodeURIComponent(lawId)}`),
  legalLawArticles: (lawId: string, offset = 0, limit = 25) =>
    req<{ articles: LegalArticle[]; total: number }>(
      `/legal/laws/${encodeURIComponent(lawId)}/articles?offset=${offset}&limit=${limit}`
    ),
  legalLawChanges: (lawId: string, offset = 0, limit = 25) =>
    req<{ changes: LegalChunkVersion[]; total: number }>(
      `/legal/laws/${encodeURIComponent(lawId)}/changes?offset=${offset}&limit=${limit}`
    ),
  legalImports: () => req<{ imports: LegalImportRecord[] }>('/legal/imports'),
  /** الفحص الشهري لمصادر الأنظمة المستوردة: آخر التقارير وبنودها. */
  updateChecks: () => req<UpdateChecksView>('/legal/update-checks'),
  /** رفع `report.json` من مجلد الفحص — يُرسل نصُّه كما هو. */
  uploadUpdateCheck: (text: string, filename: string) =>
    req<UpdateCheckResult>(`/legal/update-checks?filename=${encodeURIComponent(filename)}`, { method: 'POST', body: text }),
  dismissUpdateFinding: (id: string, note: string | null) =>
    req<{ ok: boolean }>(`/legal/update-checks/findings/${encodeURIComponent(id)}/dismiss`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  reopenUpdateFinding: (id: string) =>
    req<{ ok: boolean }>(`/legal/update-checks/findings/${encodeURIComponent(id)}/reopen`, { method: 'POST' }),
  /** ما ينتظر المراجعة — هذا المسار وحده يراه، والبحث لا يصله. */
  legalReviewQueue: (filters: ReviewFilters = {}, offset = 0, limit = 25) =>
    req<{ articles: LegalArticle[]; total: number }>(`/legal/review?${reviewQuery(filters, offset, limit)}`),
  /** لوحة الحال وعدّادات الطوابير — استعلامٌ حيّ عند كل فتح. */
  legalReviewDashboard: (filters: ReviewFilters = {}) =>
    req<ReviewDashboard>(`/legal/review/dashboard?${reviewQuery(filters)}`),
  /** دفعات الاستيراد المتاحة للترشيح. */
  legalCaptureBatches: () =>
    req<{ batches: { captured_at: string; chunks: number }[] }>('/legal/review/batches'),
  /** سجلّ التدقيق: لمادةٍ بعينها أو لآخر ما وقع. */
  legalReviewAudit: (chunkId?: string | null, limit = 50) =>
    req<{ entries: ReviewAuditEntry[] }>(
      `/legal/review/audit?limit=${limit}${chunkId ? `&chunk_id=${encodeURIComponent(chunkId)}` : ''}`
    ),
  /**
   * معرّفات الطابور كلِّه — لتحديدٍ يشمله لا يشمل صفحته.
   *
   * تُجلب لتعود صريحةً إلى مسار القرار: العدد الذي يراه المراجع قبل التأكيد
   * هو العدد الذي يقع عليه القرار، وكلُّ اعتماد يبقى مقيَّداً وحده.
   */
  /** أنواع التعديل في الطابور بعدد ما ينتظر من كلٍّ — حيّةً من القاعدة. */
  legalReviewKinds: (filters: ReviewFilters = {}) =>
    req<{ kinds: { kind: string; pending: number }[] }>(`/legal/review/kinds?${reviewQuery({ ...filters, amendmentKind: null })}`),
  /** أبوابُ نظامٍ بترتيب ورودها — لمرشّح الباب. */
  legalLawBooks: (lawId: string) =>
    req<{ books: string[] }>(`/legal/laws/${encodeURIComponent(lawId)}/books`),
  /**
   * ختام الدفعة: ما في القاعدة من أنظمتها ولم يرد فيها. وبـ`apply` يُحذف —
   * والخادم يرفض الحذف على دفعةٍ تُخطّيت منها أسطر.
   */
  /**
   * إتمامُ دفعةٍ جُمعت: بلا `apply` يُردّ ما سيقع (ومنه عدُّ الغائب لسؤال الحذف)،
   * وبه تُكتب خطوة — ويُنادى حتى يعود `done`. وما تعذّر يُردّ في الخادم كلُّه،
   * ويرمي بجملته. وانتهاءُ الجلسة يُرمى `SessionExpired` — انظر `reqHeld`.
   */
  legalCommit: (batch: string, opts: { apply?: boolean; prune?: boolean } = {}) =>
    reqHeld<LegalCommitPlan & LegalCommitProgress>(
      `/legal/commit?${new URLSearchParams({
        batch,
        ...(opts.apply ? { apply: '1' } : {}),
        ...(opts.prune ? { prune: '1' } : {}),
      })}`,
      { method: 'POST' }
    ),
  /**
   * خطوةٌ من المقارنة على ما جُمع — لا تكتب شيئاً. `after` آخرُ ما قوبل، و`room`
   * كم تغييراً يُفصَّل بعد. ويُنادى حتى يعود `done`.
   */
  legalDiff: (batch: string, after: number, room: number) =>
    reqHeld<LegalDiffStep>(
      `/legal/diff?${new URLSearchParams({ batch, after: String(after), room: String(room) })}`,
      () => ({ method: 'POST', signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS) })
    ),
  /**
   * إلغاءُ دفعة: ما جُمع يُسقط، وما بدأت كتابتُه يُردّ — جزءاً في كل نداء، ويُنادى
   * حتى يعود `done`. وسقفُ النداءات حارسٌ لا حدّ: ما بقي بعده يكمله المؤقّت.
   */
  legalAbort: async (batch: string): Promise<{ ok: boolean; restored: number; removed: number; done: boolean }> => {
    let total = { ok: true, restored: 0, removed: 0, done: false };
    for (let call = 0; call < ABORT_CALLS && !total.done; call++) {
      const r = await reqHeld<{ ok: boolean; restored: number; removed: number; done?: boolean }>(
        `/legal/abort?${new URLSearchParams({ batch })}`,
        { method: 'POST' }
      );
      // خادمٌ قبل الردّ على أجزاء لا يقول `done`: ردُّه كان كاملاً في نداءٍ واحد.
      total = { ok: r.ok, restored: total.restored + r.restored, removed: total.removed + r.removed, done: r.done ?? true };
    }
    return total;
  },
  legalFinalize: (batch: string, apply = false) =>
    req<{ ok: boolean; applied: boolean; count?: number; deleted?: number; skipped?: number; error?: string }>(
      `/legal/finalize?${new URLSearchParams({ batch, ...(apply ? { apply: '1' } : {}) })}`,
      { method: 'POST' }
    ),
  legalReviewQueueIds: (filters: ReviewFilters = {}) =>
    req<{ ids: string[]; total: number; truncated: number }>(`/legal/review/ids?${reviewQuery(filters)}`),
  /**
   * قرارٌ واحد على موادّ محدَّدة بأعيانها.
   *
   * بمعرّفاتها لا بشرط: كلُّ معرّفٍ يمرّ صريحاً، فيبقى القرار مقيَّداً وحده.
   * وما زاد على {@link REVIEW_BULK_LIMIT} في النداء الواحد يعود في `failed`،
   * فالمرسِل يقسّم على السقف ولا يعتمد على قصٍّ في الطرف الآخر.
   */
  legalReviewSelected: (ids: string[], action: Exclude<ReviewAction, 'edit'>, note?: string) =>
    req<{ ok: true; done: number; failed: { id: string; error: string }[]; limit: number }>(
      '/legal/review-selected',
      { method: 'POST', body: JSON.stringify({ ids, action, note }) }
    ),
  /** قرار المراجع: اعتماد · تحرير واعتماد · استبعاد · تأجيل · ملاحظة · تراجع. */
  legalReview: (id: string, action: ReviewAction, body: { text?: string; note?: string } = {}) =>
    req<{ ok: true; id: string; status: string; reembedded: boolean }>(
      `/legal/review/${encodeURIComponent(id)}`,
      { method: 'POST', body: JSON.stringify({ action, ...body }) }
    ),
  /** نافذة التعديلات الخام — تُطلب عند فتحها لا مع كل نتيجة. */
  legalAmendment: (id: string) =>
    req<{ amendment: LegalAmendment }>(`/legal/articles/${encodeURIComponent(id)}/amendment`),
  legalEmbedPending: (limit = 1000) =>
    req<EmbedDrain>(`/legal/embed-pending?limit=${limit}`, { method: 'POST' }),
  /**
   * يستورد دفعة أسطر JSONL.
   *
   * لا يرمي عند الرفض: تقرير الدفعة المرفوضة هو المطلوب عرضُه — أرقام
   * الأسطر وأسبابها — ورميُ رسالةٍ واحدة يضيّعه. ويرمي `SessionExpired`
   * وحده: الجلسة انتهت، والجزء لم يُقرأ أصلاً فيُعاد كما هو.
   */
  importLegal: async (
    lines: string[],
    filename: string,
    opts: {
      buildEmbed?: boolean;
      partial?: boolean;
      dryRun?: boolean;
      correction?: boolean;
      /** معرّف الدفعة يجمع أجزاء الملف: عليه تُؤخذ الصور ويُقاس اليتيم عند الختام. */
      batch?: string;
      /** بصمة الملف كاملاً — تُقيَّد في سجلّ الدفعات. */
      sha256?: string;
      /** يُجمع الجزء جانباً ولا يُكتب — الملف يُكتب كاملاً بـ`legalCommit`. */
      stage?: boolean;
    } = {}
  ): Promise<LegalImportReport> => {
    const query = new URLSearchParams({
      filename,
      ...(opts.buildEmbed ? { build_embed_text: '1' } : {}),
      ...(opts.partial ? { partial: '1' } : {}),
      ...(opts.dryRun ? { dry_run: '1' } : {}),
      ...(opts.correction ? { correction: '1' } : {}),
      ...(opts.batch ? { batch: opts.batch } : {}),
      ...(opts.sha256 ? { sha256: opts.sha256 } : {}),
      ...(opts.stage ? { stage: '1' } : {}),
    });
    const body = lines.join('\n');
    const { res, data } = await fetchHeld(`/api/legal/import?${query}`, () => ({
      method: 'POST',
      headers: { 'content-type': 'application/x-ndjson' },
      body,
      credentials: 'same-origin',
      signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
    }));
    // انتهاء الجلسة يُرمى ولا يُحوِّل: الاستيراد يقف عنده ويكمل بعد التجديد.
    throwIfSessionExpired(res, data);
    if (handleAuthRedirect(res, data)) return pending<LegalImportReport>();
    return { ...(data as LegalImportReport), ok: res.ok };
  },

  // المبادئ القضائية — قراءةٌ لكل من دخل، واستيرادٌ للمسؤول.
  principleCollections: () => req<{ collections: PrincipleCollection[]; total: number }>('/principles/collections'),
  principleBooks: (collectionId: string) =>
    req<{ books: PrincipleBook[] }>(`/principles/books?collection_id=${encodeURIComponent(collectionId)}`),
  browsePrinciples: (collectionId: string, opts: { book?: string | null; status?: string | null; offset?: number; limit?: number } = {}) => {
    const p = new URLSearchParams({ collection_id: collectionId });
    if (opts.book) p.set('book', opts.book);
    if (opts.status) p.set('status', opts.status);
    if (opts.offset) p.set('offset', String(opts.offset));
    if (opts.limit) p.set('limit', String(opts.limit));
    return req<{ principles: Principle[]; total: number; offset: number }>(`/principles/browse?${p}`);
  },
  /** جزءٌ من ملف المبادئ يُجمع جانباً. يردّ الأسطر المرفوضة بأرقامها ولا يرمي بها. */
  stagePrinciples: async (importId: string, firstLine: number, lines: string[]): Promise<PrincipleStageReport> => {
    const { res, data } = await fetchHeld(
      `/api/principles/stage?import_id=${encodeURIComponent(importId)}&first_line=${firstLine}`,
      () => ({
        method: 'POST',
        headers: { 'content-type': 'application/x-ndjson' },
        body: lines.join('\n'),
        credentials: 'same-origin',
        signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
      })
    );
    throwIfSessionExpired(res, data);
    if (handleAuthRedirect(res, data)) return pending<PrincipleStageReport>();
    return { ...(data as PrincipleStageReport), ok: res.ok, status: res.status };
  },
  commitPrinciples: (importId: string) =>
    req<{ written: number; replaced: number; collections: string[] }>('/principles/commit', {
      method: 'POST',
      body: JSON.stringify({ import_id: importId }),
    }),
  abortPrinciples: (importId: string) =>
    req('/principles/abort', { method: 'POST', body: JSON.stringify({ import_id: importId }) }),

  tracking: () => req<{ needs_update: any[] }>('/admin/tracking'),
  resolveTracking: (id: string) => req(`/admin/tracking/${id}/resolve`, { method: 'POST' }),
  scanTracking: () => req<{ checked: number; flagged: number }>('/admin/tracking/scan', { method: 'POST' }),
  /* سجلّات الهوية المحلية — قراءةً وحذفاً لِما لا عضو له.
     ولا إنشاء ولا تصفير كلمة مرور ولا تغيير دور: الأعضاء يصلون من المركز،
     والصلاحية في `setMemberRole` أعلاه. ومساراتها أُسقطت من الخادم أيضاً. */
  users: () => req<{ users: User[] }>('/admin/users'),
  deleteUser: (id: string) => req(`/admin/users/${id}`, { method: 'DELETE' }),
  audit: () => req<{ entries: any[] }>('/admin/audit'),
  aiCheck: () => req<{ ok: boolean; model: string; dimensions?: number; ms?: number; error?: string }>('/admin/ai-check'),
  /** فحص Claude — يردّ ٢٠٠ ولو فشل، فالتقرير هو المطلوب لا رمز الخطأ. */
  claudeCheck: () =>
    req<{
      ok: boolean;
      checks: { model: string; ok: boolean; ms: number; served_by?: string; sample?: string; error?: string }[];
    }>('/admin/claude-check'),
  analytics: () => req<any>('/admin/analytics'),
  settings: () => req<{ settings: Record<string, string> }>('/admin/settings'),
  saveSettings: (s: Record<string, string>) => req('/admin/settings', { method: 'POST', body: JSON.stringify(s) }),
  news: () => req<{ news: any[] }>('/admin/news'),
  scanNews: () => req<{ found: number }>('/admin/news/scan', { method: 'POST' }),
  ingestNews: (id: string) => req(`/admin/news/${id}/ingest`, { method: 'POST' }),

  // طلبات إضافة الأنظمة
  regulationRequests: () => req<{ requests: RegulationRequest[] }>('/regulation-requests'),
  createRegulationRequest: (payload: RegulationRequestInput) =>
    req<{ id: string; duplicate: boolean }>('/regulation-requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminRegulationRequests: (status = 'all') =>
    req<{ requests: RegulationRequest[]; pending: number }>(`/admin/regulation-requests?status=${status}`),
  decideRegulationRequest: (id: string, status: RegulationRequestStatus, admin_note?: string) =>
    req(`/admin/regulation-requests/${id}`, { method: 'PATCH', body: JSON.stringify({ status, admin_note }) }),

  // تظليل النصّ في المحادثة — نداءٌ واحد للمحادثة كلّها عند فتحها
  highlights: (conversationId: string) => req<{ highlights: Highlight[] }>(`/highlights/${conversationId}`),
  addHighlight: (messageId: string, h: { start: number; end: number; text: string }) =>
    req<Highlight>(`/highlights/${messageId}`, { method: 'POST', body: JSON.stringify(h) }),
  deleteHighlight: (id: string) => req(`/highlights/${id}`, { method: 'DELETE' }),

  // التقييم
  getFeedback: (messageId: string) => req<{ feedback: { rating: number; comment?: string } | null }>(`/feedback/${messageId}`),
  sendFeedback: (messageId: string, rating: number, comment?: string) =>
    req(`/feedback/${messageId}`, { method: 'POST', body: JSON.stringify({ rating, comment }) }),

  // القضايا والوسوم
  folders: () => req<{ folders: Folder[] }>('/folders'),
  createFolder: (name: string) => req<Folder>('/folders', { method: 'POST', body: JSON.stringify({ name }) }),
  deleteFolder: (id: string) => req(`/folders/${id}`, { method: 'DELETE' }),
  assignFolder: (conversation_id: string, folder_id: string | null) =>
    req('/folders/assign', { method: 'POST', body: JSON.stringify({ conversation_id, folder_id }) }),

  // المشاركة للمراجعة
  createShare: (message_id: string, reviewer_label?: string) =>
    req<{ token: string; url: string }>('/shares', { method: 'POST', body: JSON.stringify({ message_id, reviewer_label }) }),
  listShares: () => req<{ shares: any[] }>('/shares'),
  deleteShare: (id: string) => req(`/shares/${id}`, { method: 'DELETE' }),

  // البحث الدلالي
  /**
   * البحث في المنصة — لفظيٌّ بلا ذكاء اصطناعي.
   *
   * `scope` يحصره في موضع: `chats` أو `outputs` أو `kb` أو **معرّف مصدرٍ
   * خارجيّ**، و`all` يعمّها.
   * و`semantic` يُفعّل الترتيب الدلاليّ لنتائج المصادر الخارجية. واللفظيُّ
   * يبقى الافتراض: فوريٌّ بلا نداء نموذج، وأدقُّ حين يُعرف اللفظ.
   * و`folder` يحصره في قضية — للشريط الجانبي حين تكون شارةُ قضيةٍ مضاءة.
   * ولا يمسّ قاعدة المعرفة: تلك مشتركة لا تخصّ قضيةً بعينها.
   */
  search: (q: string, scope = 'all', folder?: string, semantic = false, legal: LegalSearchFilters = {}) => {
    // مرشّحات مواد الأنظمة (§6-1) تُرسَل حين تُضبط وحدها: الافتراض «النافذة
    // فقط» هو افتراض طبقة الاسترجاع نفسها، فلا يُكتب في الرابط.
    const p = new URLSearchParams();
    if (legal.lawId) p.set('law_id', legal.lawId);
    if (legal.docType) p.set('doc_type', legal.docType);
    if (legal.book) p.set('book', legal.book);
    if (legal.includeRepealed) p.set('include_repealed', '1');
    const extra = p.toString();
    return req<PlatformSearch>(
      `/search?q=${encodeURIComponent(q)}&scope=${encodeURIComponent(scope)}` +
        `${folder ? `&folder=${encodeURIComponent(folder)}` : ''}${semantic ? '&semantic=1' : ''}` +
        `${extra ? `&${extra}` : ''}`
    );
  },

  // بنك البنود
  clauses: (q?: string) => req<{ clauses: any[] }>(`/clauses${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createClause: (payload: any) => req<any>('/clauses', { method: 'POST', body: JSON.stringify(payload) }),
  updateClause: (id: string, payload: any) => req(`/clauses/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteClause: (id: string) => req(`/clauses/${id}`, { method: 'DELETE' }),

  // ملف القضية
  caseFile: (folderId: string) => req<any>(`/cases/${folderId}`),
  caseExportUrl: (folderId: string) => `/api/cases/${folderId}/export`,

  // المواعيد النظامية
  deadlinesList: (status = 'open') => req<{ deadlines: any[] }>(`/deadlines?status=${status}`),
  createDeadline: (payload: any) => req<any>('/deadlines', { method: 'POST', body: JSON.stringify(payload) }),
  setDeadlineStatus: (id: string, status: string) =>
    req(`/deadlines/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  deleteDeadline: (id: string) => req(`/deadlines/${id}`, { method: 'DELETE' }),

  // الإشعارات
  /* جَسٌّ كلَّ دقيقة ما دامت الصفحة مفتوحة — وهو أوّل من يكتشف انتهاء الرمز،
     وأبعدُ ما يكون عن فعلٍ بدأه القارئ. */
  notifications: () => req<{ notifications: any[]; unread: number }>('/notifications', {}, true),
  markNotificationsRead: (id?: string) => req('/notifications/read', { method: 'POST', body: JSON.stringify({ id }) }),

  // المسوّدات: النُسخ والتحرير والاعتماد
  draftVersions: (messageId: string) =>
    req<{ current: string; versions: any[]; approval: any | null }>(`/drafts/${messageId}/versions`),
  saveDraft: (messageId: string, content: string, note?: string) =>
    req<{ version: number }>(`/drafts/${messageId}`, { method: 'POST', body: JSON.stringify({ content, note }) }),
  draftAlternative: (messageId: string, instruction?: string) =>
    req<{ content: string }>(`/drafts/${messageId}/alternative`, { method: 'POST', body: JSON.stringify({ instruction }) }),
  proofread: (text: string) => req<{ result: string }>('/tools/proofread', { method: 'POST', body: JSON.stringify({ text }) }),
  restoreDraft: (messageId: string, versionId: string) =>
    req<{ content: string }>(`/drafts/${messageId}/restore/${versionId}`, { method: 'POST' }),
  approveDraft: (messageId: string, note?: string) =>
    req(`/drafts/${messageId}/approve`, { method: 'POST', body: JSON.stringify({ note }) }),
  unapproveDraft: (messageId: string) => req(`/drafts/${messageId}/approve`, { method: 'DELETE' }),

  // إعداد نماذج الاستشارات
  consultationConfigs: () => req<{ configs: ConsultConfig[] }>('/consultations/configs'),
  // المصادر الخارجية — الرمز لا يمرّ من هنا: مكانه `wrangler secret put`.
  adminSources: () => req<{ sources: AdminSource[] }>('/admin/sources'),
  saveSource: (id: string, payload: Record<string, unknown>) =>
    req<{ ok: boolean; source: AdminSource }>(`/admin/sources/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  authorizeSource: (id: string) =>
    req<{ ok: boolean; steps: string[]; url?: string; grant?: string; clientId?: string; authMethod?: string; expiresAt?: number | null; scope?: string | null; hits?: number; error?: string }>(
      `/admin/sources/${encodeURIComponent(id)}/authorize`,
      { method: 'POST' }
    ),
  revokeSource: (id: string) =>
    req<{ ok: boolean }>(`/admin/sources/${encodeURIComponent(id)}/revoke`, { method: 'POST' }),
  testSource: (id: string) =>
    req<{ ok: boolean; status: string; error?: string; hits?: number; discovered?: DiscoveredAuth | null }>(
      `/admin/sources/${encodeURIComponent(id)}/test`,
      { method: 'POST' }
    ),

  adminConsultationConfigs: () => req<{ configs: ConsultConfig[] }>('/admin/consultation-configs'),
  saveConsultationConfig: (key: string, config: ConsultConfig) =>
    req<{ config: ConsultConfig }>(`/admin/consultation-configs/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify(config) }),
  resetConsultationConfig: (key: string) =>
    req<{ config: ConsultConfig }>(`/admin/consultation-configs/${encodeURIComponent(key)}`, { method: 'DELETE' }),
  // أسلوب المخرَج وتنسيقه — تعليمةٌ واحدة تُلحق بتوجيه كل الأنواع
  adminOutputStyle: () => req<OutputStyle>('/admin/output-style'),
  saveOutputStyle: (prompt: string) =>
    req<OutputStyle>('/admin/output-style', { method: 'PUT', body: JSON.stringify({ prompt }) }),
  resetOutputStyle: () => req<OutputStyle>('/admin/output-style', { method: 'DELETE' }),

  // الأدوات القانونية
  compare: (text_a: string, text_b: string) =>
    req<{ result: string }>('/tools/compare', { method: 'POST', body: JSON.stringify({ text_a, text_b }) }),
  deadlines: (payload: any) => req<{ result: string }>('/tools/deadlines', { method: 'POST', body: JSON.stringify(payload) }),
  transcribe: async (blob: Blob) => {
    const res = await fetch('/api/tools/transcribe', { method: 'POST', body: blob, credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (handleAuthRedirect(res, data)) return pending<{ text: string }>();
    if (!res.ok) throw new Error((data as any).error ?? 'تعذّر التفريغ الصوتي. أعد المحاولة بعد قليل');
    return data as { text: string };
  },
};

/* ============================================================
   صفحة المراجعة — ولم تعد عامّة.

   `‎/api/shares/public/*‎` و`‎/review/:token‎` كانتا مفتوحتين للعميل الخارجي
   بلا حساب، وأُخضعتا للدخول الموحّد بقرارٍ موصوفٍ في `audit/sso-report.md`.
   والاسم `public` بقي في المسار لأن المسارات لا تُعاد تسميتُها على روابطَ
   أُرسلت — وهو اسمُ مسارٍ لا وصفَ حال.

   وهذه الدوالّ كانت تقرأ `‎.then(r => r.json())‎` بلا شيء آخر: فلمّا صار
   الوسيط يردّ الزائرَ بلا جلسة تحويلاً إلى صفحة دخول المركز، كان `fetch`
   يتبع التحويلة ويعود بـHTML، فيُرفض الوعد بلا مُمسِك — و`setData` لا
   تُنفَّذ أبداً. فيرى فاتحُ الرابط **دوّارةَ انتظارٍ لا تتوقّف**: لا خطأ
   ولا صفحة رفض ولا سبب.

   فصارت تمرّ بـ`req` كسائر النداءات: فرعا المنع يُقرآن، والقارئُ الذي له
   حساب يُساق إلى الدخول ثم يعود إلى الرابط نفسه، والذي لا حساب له يبلغ
   صفحة الرفض فيقرأ لماذا.
   ============================================================ */
export interface SharedDraft {
  id: string;
  status: 'pending' | 'approved' | 'changes_requested';
  reviewer_label: string | null;
  created_at: number;
  content: string;
  message_id: string;
  title: string;
  consultation_type: string | null;
}

export interface ShareComment {
  author: string;
  body: string;
  created_at: number;
}

export const shareApi = {
  get: (token: string) =>
    req<{ share: SharedDraft; comments: ShareComment[] }>(`/shares/public/${encodeURIComponent(token)}`),
  comment: (token: string, author: string, body: string) =>
    req<{ ok: true }>(`/shares/public/${encodeURIComponent(token)}/comment`, {
      method: 'POST',
      body: JSON.stringify({ author, body }),
    }),
  decision: (token: string, decision: string, author: string) =>
    req<{ ok: true }>(`/shares/public/${encodeURIComponent(token)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, author }),
    }),
};

// بثّ المحادثة (SSE عبر fetch)
export interface StreamHandlers {
  onMeta?: (meta: any) => void;
  onDelta?: (text: string) => void;
  onSearch?: () => void;
  onVerify?: (v: any) => void;
  /** الأنظمة الغائبة — تصل بعد التوليد لا معه، فهي مصفّاة بالردّ نفسه. */
  onRegulations?: (missing: string[]) => void;
  /** عنوان المحادثة حين يُصاغ من موضوعها — أول ردّ وحده. */
  onTitle?: (title: string) => void;
  onDone?: () => void;
  onError?: (err: string) => void;
}

/** ما يحمله الدور إلى الخادم. */
export interface ChatTurn {
  message: string;
  forceInternet: boolean;
  bilingual: boolean;
  /** مرفقاتُ هذا الدور. يختمها الخادم برسالته فتلزمها ولا تلحق بما بعدها. */
  attachmentIds?: string[];
  /** درجة طول الردّ — `naf-terms.md` §٣ «ضبط الردّ». الخادم يردّ غيرَ المسجَّل إلى «متوسط». */
  replyLength?: ReplyLength;
}

export async function streamChat(
  conversationId: string,
  turn: ChatTurn,
  handlers: StreamHandlers
): Promise<void> {
  const res = await fetch(`/api/chat/${conversationId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      message: turn.message,
      force_internet: turn.forceInternet,
      bilingual: turn.bilingual,
      attachment_ids: turn.attachmentIds ?? [],
      reply_length: turn.replyLength,
    }),
  });

  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({ error: 'تعذّر الاتصال. تحقق من الشبكة وأعد المحاولة' }));
    // الجلسة تنتهي أثناء محادثة مفتوحة أكثر مما تنتهي بين نداءين: البثّ هو
    // أطول ما يبقى مفتوحاً. فيُقرأ فرعا المنع هنا كما يُقرآن في `req`.
    if (handleAuthRedirect(res, err)) return;
    handlers.onError?.((err as any).error ?? 'تعذّر التوليد. أعد المحاولة بعد قليل');
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  // حدث `done` يصل من الخادم، ويُستدعى ثانيةً عند انتهاء المجرى. والنداءان
  // معاً كانا يعيدان كتابة الفقاعة مرّتين على مصفوفةٍ قد تكون تغيّرت بينهما.
  //
  // و`done` يسبق «تحقّق الإسناد» و«الأنظمة الغائبة» و«العنوان»: الخادم يختم
  // الفقاعة أول ما يُحفظ الرد، ثم يُتبعها بما يُحسب عليه. فالقراءة تتواصل
  // بعد `done` ولا تتوقّف عنده.
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    handlers.onDone?.();
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const events = buf.split('\n\n');
    buf = events.pop() ?? '';
    for (const evt of events) {
      const lines = evt.split('\n');
      const event = lines.find((l) => l.startsWith('event: '))?.slice(7) ?? 'delta';
      const dataLine = lines.find((l) => l.startsWith('data: '));
      if (!dataLine) continue;
      try {
        const data = JSON.parse(dataLine.slice(6));
        if (event === 'meta') handlers.onMeta?.(data);
        else if (event === 'delta') handlers.onDelta?.(data.text ?? '');
        else if (event === 'search') handlers.onSearch?.();
        else if (event === 'verify') handlers.onVerify?.(data);
        else if (event === 'regulations') handlers.onRegulations?.(data.missing ?? []);
        else if (event === 'title') {
          if (data.title) handlers.onTitle?.(data.title);
        } else if (event === 'error') handlers.onError?.(data.error ?? 'تعذّر التوليد. أعد المحاولة بعد قليل');
        else if (event === 'done') finish();
      } catch {}
    }
  }
  finish();
}
