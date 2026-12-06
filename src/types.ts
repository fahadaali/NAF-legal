// أنواع البيئة (bindings) والسياق المشترك

import type { Claims } from 'naf-auth';

export interface Env {
  DB: D1Database;
  R2: R2Bucket;
  // اختياريّ: يعمل عند توفّر Vectorize (يتطلّب صلاحية الرمز). بدونه يتعطّل
  // الاسترجاع الدلالي (RAG) بسلاسة ويُستخدم البحث النصّي كبديل.
  //
  // وكان معه `CONV_VECTORIZE` لفهرس المحادثات، وأُسقط: كان يُكتب في كل دور
  // ولا يقرؤه أحد — التفصيل في `lib/rag.ts`.
  VECTORIZE?: VectorizeIndex;
  AI: Ai;
  /** مهامّ البحث في الخلفية — `ResearchRunner`. اختياريّ: بلا ربطٍ يُبنى البحث في الطلب نفسه. */
  RESEARCH?: DurableObjectNamespace;
  /** استخراجُ نصوص المرفقات في الخلفية — `ExtractRunner`. اختياريّ: بلا ربطٍ يُستخرج في طلب الرفع نفسه. */
  EXTRACT?: DurableObjectNamespace;
  KV: KVNamespace;
  // مساحة الدخول الموحّد — مستقلّة عن `KV` أعلاه. تكتب فيها الحزمة
  // `sess:` و `jwks:` وحدها، فلا تزاحم مفاتيح حدّ المعدّل (`rl:`).
  AUTH_KV: KVNamespace;
  ASSETS: Fetcher;
  /** حدُّ المعدّل المدمج في Cloudflare — `wrangler.toml`. اختياريّ: بلا ربطٍ (فحوصٌ
      أو تطوير بلا إعداده) يعود الحدُّ إلى عدّاد KV. */
  API_RATE_LIMITER?: RateLimit;
  MCP_AUTH_RATE_LIMITER?: RateLimit;
  // vars
  APP_NAME: string;
  /** المُخطِّط والعناوين — توجيهٌ قصير على مسار كل دور. */
  PLANNER_MODEL: string;
  /** التحقّق، والاستخراج، والبحث المعمّق، والتتبّع — ما يحكم لا ما يوجّه. */
  ANALYSIS_MODEL: string;
  /** وسمُ الموادّ بالمسائل. */
  TAGGING_MODEL: string;
  GENERATION_MODEL: string;
  EMBEDDING_MODEL: string;
  DATA_REGION: string;
  // ── الدخول الموحّد ──
  // وهذان وحدهما ما يتغيّر بين منصة وأخرى. `PLATFORM_ID` هو `aud` في الرمز
  // والمقارنة حرفية ولا تُطبَّع، و`AUTH_ISSUER` هو `iss` وكذلك — فحرف واحد
  // بحالة أخرى أو شرطة أخيرة زائدة تجعل كل رمز صحيح يُرفض، والرفض صامت.
  PLATFORM_ID: string;
  AUTH_ISSUER: string;
  // secrets
  ANTHROPIC_API_KEY: string;
  JWT_SECRET: string;
  // سرّ المنصة لدى المركز — عبر `wrangler secret` حصراً
  AUTH_CLIENT_SECRET: string;
  /* رموز خوادم MCP — خريطة JSON `{"turath":"…"}`، سرٌّ واحد لا سرٌّ لكل
     مصدر: `Env` نوعٌ مكتوب، فمصدرٌ جديد كان سيقتضي حقلاً جديداً هنا ونشراً
     جديداً — وهو عكس المقصود من جدول `external_sources`. واختياريّ: خادمٌ
     عامّ لا يطلب رمزاً. */
  MCP_TOKENS?: string;
  // اختيارية: لتفعيل إشعارات البريد
  RESEND_API_KEY?: string;
  NOTIFY_FROM?: string;
}

// أدوار هذه المنصة. المصادقة مركزية والصلاحيات موزّعة، فمفردات الأدوار
// تُقرأ من `members` وتُدار من إعدادات المنصة ولا شأن للمركز بها.
export type PlatformRole = 'admin' | 'editor' | 'viewer';

export interface AuthUser {
  id: string;
  email: string;
  role: PlatformRole;
  name?: string;
  // المعرّف المركزي (`sub`). يبقى منفصلاً عن `id` لأن الأول مفتاح `members`
  // والثاني مفتاح كل جداول المنصة القائمة — ودمجهما يقطع المستخدم عن بياناته.
  memberId?: string;
  perms?: Record<string, unknown> | null;
}

export type Variables = {
  user: AuthUser;
  /**
   * سجلّ المظهر كما حمله رمز المركز في هذا الطلب (`appearance` في الحمولة) —
   * لقطةٌ وقت إصدار الرمز لا مصدر. يمرّ في المتصفّح عبر parseAppearance
   * (عقد المظهر، fahadaali/naf-ui#v2.10.0).
   */
  appearance?: unknown;
  /**
   * المطالبات المتحقَّق منها في رمز المركز لهذا الطلب، كما تمرّرها
   * `authenticate` (naf-auth v3.5.0). منها `picture` — صورة العضو في قائمة
   * الحساب. لا تُخزَّن في جدول الأعضاء: الرمز يتجدّد فتصل الجديدة معه.
   */
  claims?: Claims;
};

// أنواع الاستشارات (§4)
export type ConsultationType =
  | 'litigation.statement_of_claim'
  | 'litigation.reply_memo'
  | 'litigation.objection'
  | 'litigation.judgment_analysis'
  | 'contract'
  | 'policy'
  | 'consultation'
  | 'document_review'
  | 'legal_basis';

export interface PlannerOutput {
  consultation_type: ConsultationType;
  needs_knowledge_base: boolean;
  kb_queries: string[];
  needs_internet_search: boolean;
  internet_queries: string[];
  needs_uploaded_files: boolean;
  target_regulations: string[];
  /** تدعيمٌ فقهيّ من المصادر الخارجية — تأصيلٌ لا إسناد. */
  needs_fiqh_sources: boolean;
  fiqh_queries: string[];
  clarifying_questions: string[];
  output_format: 'text' | 'docx';
  /** مجال القضية من قائمة `LEGAL_DOMAINS` — به تُقرأ خريطة الإسناد. */
  domain: string;
  /** شجرة المسائل: لكل مسألةٍ طبقتُها واستعلاماتُها والأنظمةُ التي تُبحث فيها. */
  issues: PlannerIssue[];
  /** موادُّ ذكرها المحامي بأرقامها وأنظمتها — تُجلب بعينها لا بالبحث. */
  explicit_articles: { law: string; article: string }[];
}

/** طبقات الإسناد: موضوعي · إجرائي · إثبات · أحكام عامة · لائحة تنفيذية. */
export type GroundingLayer = 'substantive' | 'procedural' | 'evidence' | 'general' | 'regulation';

export interface PlannerIssue {
  title: string;
  layer: GroundingLayer;
  queries: string[];
  /** أسماء الأنظمة الرسمية التي يُبحث فيها لهذه المسألة. */
  laws: string[];
  /** مفتاحُ المسألة في القائمة المعتمدة (`legal_issue_vocab`) إن طابقت إحداها. */
  issue_key?: string;
}
