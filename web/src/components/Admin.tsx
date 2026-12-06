import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { api, AdminSource, DiscoveredAuth, ConsultConfig, DocTemplate, FieldDef, FieldType, LegalStats, RegulationRequest, UpdateChecksView, UpdateFinding } from '../lib/api';
import { printDocument, fetchLetterhead, PRINT_TEMPLATE_FALLBACK } from '../lib/print';
import { AiToolsAdmin } from './AiTools';
import KbViewer, { fileKind, ViewerTarget } from './KbViewer';
import { LegalImport } from './LegalImport';
import { LegalLaws } from './LegalLaws';
import { PrincipleCollections, PrinciplesImport } from './PrincipleView';
import { LegalReview } from './LegalReview';
import ClauseLibrary from './ClauseLibrary';
import { RequestStatusPill } from './Support';
import { COUNT_FORMS, formatCount, formatDate, formatNumber, formatTime, formatUsd, isolate } from '../lib/format';
import { Icon, ICON_MD, ICON_SM } from '../lib/icons';
import { ScrollBoxProvider, useScrollReset } from '../lib/scrollBox';
import { spendTypeLabel, usageKindLabel } from '../lib/labels';
import { labelIfKnown } from '../lib/consultations';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../naf/ui/dialog';
import { Badge } from '../naf/ui/badge';
import { confirmDialog, promptDialog } from '../naf/ui/dialogs';
import { Spinner } from '../naf/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../naf/ui/tabs';
import { StatCard } from '../naf/ui/stat-card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../naf/ui/table';
import { Button } from '../naf/ui/button';
import { SegmentedControl } from '../naf/ui/segmented-control';
import { Checkbox } from '../naf/ui/checkbox';
import { Field, Label, FieldMessage } from '../naf/ui/field';
import { Input } from '../naf/ui/input';
import { Select } from '../naf/ui/select';
import { Textarea } from '../naf/ui/textarea';
import { useNotice } from '../naf/ui/notice';

const TRACKING_SOURCES_NOTE =
  'المصادر الرسمية المعتمدة: جريدة أم القرى (uqn.gov.sa) · المركز الوطني للوثائق والمحفوظات (ncar.gov.sa) · هيئة الخبراء بمجلس الوزراء (boe.gov.sa).';

type Tab = 'kb' | 'sources' | 'ai-tools' | 'requests' | 'tracking' | 'news' | 'forms' | 'clauses' | 'analytics' | 'users' | 'settings' | 'audit';

const TABS: [Tab, string][] = [
  ['kb', 'قاعدة المعرفة'],
  ['sources', 'المصادر الخارجية'],
  ['ai-tools', 'أدوات الذكاء الاصطناعي'],
  ['requests', 'طلبات الأنظمة'],
  ['tracking', 'تتبّع الأنظمة'],
  ['news', 'خلاصة الأخبار'],
  ['forms', 'نماذج الاستشارات'],
  ['clauses', 'بنك البنود'],
  ['analytics', 'التحليلات'],
  ['users', 'المستخدمون'],
  ['settings', 'الإعدادات'],
  ['audit', 'سجل التدقيق'],
];

/* التبويب بيد الصفحة حين تمرّره: رابط «الإعدادات» في الشريط وفي «النظام»
   يفتح هذه الشاشة على تبويب «الإعدادات» مباشرة، ويُعلَّم الرابط الحاليّ بحسبه.
   وبلا مَعلَم تحفظ الشاشة تبويبها بنفسها كما كانت. */
export type AdminTab = Tab;

export default function Admin({ tab: tabProp, onTabChange }: { tab?: Tab; onTabChange?: (tab: Tab) => void } = {}) {
  const [ownTab, setOwnTab] = useState<Tab>('kb');
  const tab = tabProp ?? ownTab;
  const setTab = (t: Tab) => {
    setOwnTab(t);
    onTabChange?.(t);
  };
  const [pendingRequests, setPendingRequests] = useState(0);
  /* حاوية التمرير الوحيدة في الشاشة. تُمرَّر إلى الأبناء ليُعيدوها إلى أعلاها
     عند تبدّل ما تعرضه — التفصيل في `lib/scrollBox.tsx`. */
  const box = useRef<HTMLDivElement>(null);

  // عدّاد الطلبات المعلّقة على التبويب — ليعرف مسؤول النظام دون فتحه
  const loadPending = () =>
    api.adminRegulationRequests('pending').then((r) => setPendingRequests(r.pending)).catch(() => {});
  useEffect(() => {
    loadPending();
  }, []);

  return (
    <div className="admin-wrap" ref={box}>
      <ScrollBoxProvider value={box}>
      <AdminScrollReset tab={tab} />
      <div className="admin-inner">
        <h1 className="admin-title">لوحة الإدارة</h1>
        <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="gap-6">
        <TabsList>
          {TABS.map(([t, label]) => (
            <TabsTrigger key={t} value={t}>
              {label}
              {t === 'requests' && pendingRequests > 0 && (
                <Badge variant="warning" title="طلبات بانتظار المراجعة">
                  <bdi>{formatNumber(pendingRequests)}</bdi>
                </Badge>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={tab}>
        {tab === 'kb' && <KbTab />}
        {tab === 'sources' && <SourcesTab />}
        {tab === 'ai-tools' && <AiToolsAdmin />}
        {tab === 'requests' && <RequestsTab onChange={loadPending} />}
        {tab === 'tracking' && <TrackingTab />}
        {tab === 'news' && <NewsTab />}
        {tab === 'forms' && <FormsTab />}
        {tab === 'clauses' && <ClauseLibrary mode="admin" />}
        {tab === 'analytics' && <AnalyticsTab />}
        {tab === 'users' && <UsersTab />}
        {tab === 'settings' && <SettingsTab />}
        {tab === 'audit' && <AuditTab />}
        </TabsContent>
        </Tabs>
      </div>
      </ScrollBoxProvider>
    </div>
  );
}

/** تبديل التبويب شاشةٌ أخرى، فتُفتح من أعلاها لا من موضع سابقتها. */
function AdminScrollReset({ tab }: { tab: Tab }) {
  useScrollReset(tab);
  return null;
}

/**
 * حالُ النظام في الواقع — أنافذٌ هو أم عُدّل أم أُلغي.
 *
 * محورٌ غيرُ محور التضمين أدناه: نظامٌ نافذ قد لا يكون مضمَّناً، وملغىً قد
 * يكون مضمَّناً وقت إلغائه. وكانت شارةٌ واحدة تخدم العمودين فتُقرأ «ساري»
 * جواباً عن «هل تُسترجَع؟».
 *
 * وألفاظُه موحّدةٌ بما سُجّل للمادة في «حالُ الاسترجاع» — naf-terms.md «حالات
 * مستشار ناف» (fahadaali/naf-ui#79): «نافذ» بلا شارة كالمادة، فالحال المعتادة
 * لا تُوسم. و«غير معروف» لقيمةٍ لا مقابل لها — **لا تُعرض القيمة الخام**.
 */
function docStatusPill(s: string) {
  if (s === 'active') return null;
  if (s === 'amended') return <Badge variant="warning"><Icon.warning size={ICON_SM} aria-hidden /> عليه تعديل</Badge>;
  if (s === 'repealed') return <Badge variant="destructive"><Icon.repealedLaw size={ICON_SM} aria-hidden /> نظام لاغٍ</Badge>;
  return <Badge variant="default"><Icon.unknownStatus size={ICON_SM} aria-hidden /> غير معروف</Badge>;
}

/**
 * حالُ الوثيقة في الفهرس المتجهي — أربعٌ لا خامسة، مسجَّلةٌ بأيقوناتها
 * وألوانها في `naf-icons.md` تحت «تضمين الوثيقة المرفوعة».
 *
 * **و`pending` لا تُقرأ وحدها.** مع فهرسٍ مهيّأ هي عملٌ يجري الآن، ومع غير
 * مهيّأ انتظارٌ لا ينتهي بلا تدخّل — والفرق بينهما هو الفرق بين «انتظرْ» و
 * «افعلْ شيئاً». ولذلك يُمرَّر حالُ الفهرس مع الحال.
 */
function embedPill(status: string, vectorize: boolean) {
  if (status === 'ready') {
    return (
      <Badge variant="success">
        <Icon.vectorIndex size={ICON_SM} aria-hidden /> مضمَّنة
      </Badge>
    );
  }
  if (status === 'error') {
    return (
      <Badge variant="destructive">
        <Icon.failed size={ICON_SM} aria-hidden /> تعذّر التضمين
      </Badge>
    );
  }
  if (!vectorize) {
    return (
      <Badge variant="warning">
        <Icon.awaitingIndex size={ICON_SM} aria-hidden /> بانتظار الفهرس
      </Badge>
    );
  }
  return (
    <Badge variant="default">
      <Icon.embedding size={ICON_SM} aria-hidden /> جارٍ التضمين
    </Badge>
  );
}

/**
 * أقسام قاعدة المعرفة — ثلاثةٌ تتبع حياة النصّ لا أنواع الملفات.
 *
 * وكان شريطٌ واحد يجمع ثلاثة مصادرِ إدخال مع طابور المراجعة، بلا ما يقول
 * للمسؤول أيُّها فعلٌ يقوم به وأيُّها مكانٌ يقرأ فيه. وتحته قائمتان ثابتتان
 * تظهران في الأوضاع الأربعة — فمن يراجع مادةً يجد تحت شاشته جدولَ الأنظمة
 * كلِّه وجدولَ الوثائق، ولا صلة لهما بما يفعل.
 */
const KB_SECTIONS: [KbSection, string][] = [
  ['content', 'المحتوى'],
  ['intake', 'الإضافة'],
  ['review', 'مراجعة المواد'],
];

type KbSection = 'content' | 'intake' | 'review';

function KbTab() {
  const [section, setSection] = useState<KbSection>('content');
  /* الحال يُقرأ في الأقسام الثلاثة، فيُحمَّل هنا مرّةً ويُمرَّر — لا في كل
     قسمٍ نداءً على حدة. */
  const [stats, setStats] = useState<LegalStats | null>(null);
  const [docs, setDocs] = useState<KbDocs | null>(null);

  const loadDocs = useCallback(
    (background = false) => api.kbDocuments(background).then(setDocs).catch(() => {}),
    []
  );
  const loadStats = useCallback(
    (background = false) => api.legalStats(background).then(setStats).catch(() => {}),
    []
  );
  const reload = useCallback((background = false) => {
    loadDocs(background);
    loadStats(background);
  }, [loadDocs, loadStats]);

  /* آخرُ إحصاءٍ وصل — يقرؤه الجسُّ ليختار موعدَه التالي بلا إعادة تركيب الأثر. */
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const docsRef = useRef(docs);
  docsRef.current = docs;

  useEffect(() => {
    reload();
    /* التضمين يمضي في الخادم بعد الردّ، فحالُه يتغيّر بلا فعلٍ من الشاشة.
       والجسُّ موسومٌ خلفيةً: انتهاءُ الرمز بينما المسؤول يقرأ جدولَ الوثائق
       يرفع شريطاً ولا ينتزع الشاشة منه. والجلبة الأولى فعلُه هو — فتحُ
       التبويب — فتُحوِّل إن انتهت جلستُه قبلها.

       وكان كلَّ خمس ثوانٍ أبداً: نداءان في كل نبضة، أحدهما يمسح القاعدة القانونية
       كلَّها — أربعةٌ وعشرون نداءً في الدقيقة من حدٍّ قدره ستون، فيبلغ المسؤولُ
       الحدَّ وهو يتنقّل ويُقطع عليه الاستيراد. فالآن: خمسُ ثوانٍ ما دام تضمينٌ
       جارياً، ونصفُ دقيقة إذا سكن، ولا نبضة والنافذة في الخلفية. والنبضة التالية
       تُجدوَل بعد ردّ السابقة لا على ساعةٍ ثابتة، فلا تتراكم إن أبطأ الخادم. */
    /* والإحصاءُ الكامل يمسح القاعدة كلَّها: الجسُّ يأخذ آخرَ ما حُسب في نصف الدقيقة
       الأخيرة (`cached`)، وما دام تضمينٌ جارياً يسأل عمّا بقي منه وحده كل خمس ثوانٍ.
       وحين يفرغ الطابور يُعاد الإحصاء حيّاً مرّة: الأعدادُ بعد التضمين لا قبله. */
    let alive = true;
    let t: number | undefined;
    let wasBusy = false;
    const tick = async () => {
      const busyNow = (statsRef.current?.pending_embeddings ?? 0) > 0;
      if (!document.hidden) {
        const stats = busyNow
          ? api.legalPending(true)
              .then((p) => {
                setStats((s) => (s ? { ...s, pending_embeddings: p.pending_embeddings } : s));
                if (!p.pending_embeddings) return api.legalStats(true).then(setStats);
              })
              .catch(() => {})
          : api.legalStats(true, false, !wasBusy).then(setStats).catch(() => {});
        await Promise.all([loadDocs(true), stats]);
      }
      if (!alive) return;
      wasBusy = busyNow;
      const busy = (statsRef.current?.pending_embeddings ?? 0) > 0 || (docsRef.current?.pending_embeddings ?? 0) > 0;
      t = window.setTimeout(tick, busy ? 5000 : 30000);
    };
    t = window.setTimeout(tick, 5000);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [reload, loadDocs, loadStats]);

  useScrollReset(section);

  const pendingReview = stats?.needs_review ?? 0;

  return (
    <div>
      <KbStatusStrip stats={stats} docs={docs} onDone={reload} />

      <nav className="kb-nav" aria-label="أقسام قاعدة المعرفة">
        {KB_SECTIONS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`kb-nav-item ${section === key ? 'on' : ''}`}
            aria-current={section === key ? 'page' : undefined}
            onClick={() => setSection(key)}
          >
            {label}
            {/* عدّاد الطابور على اسمه: المراجعة عملٌ يتراكم، ومن لا يفتح
                القسم لا يعرف أن فيه مئتين. */}
            {key === 'review' && pendingReview > 0 ? (
              <Badge variant="warning"><bdi>{formatNumber(pendingReview)}</bdi></Badge>
            ) : null}
          </button>
        ))}
      </nav>

      {section === 'content' ? (
        <KbContent stats={stats} docs={docs} onChange={reload} />
      ) : section === 'intake' ? (
        <KbIntake onAdded={reload} />
      ) : (
        <LegalReview />
      )}
    </div>
  );
}

/** ردّ `GET /kb/documents` — الوثائق ومعها حالُ الفهرس وعددُ المنتظر منها. */
type KbDocs = { documents: any[]; vectorize: boolean; pending_embeddings: number };

/**
 * حال قاعدة المعرفة — أعلى التبويب، ظاهرٌ في أقسامه الثلاثة.
 *
 * **وموضعه هنا لأن الحال يعمّ الأقسام.** كان حالُ الفهرس مكتوباً في آخر شاشة
 * الاستيراد وحدها: فمن يراجع المواد يبتّ في قراراتٍ سيبني عليها تضمينٌ لا
 * يقع، ولا يمرّ بتلك الشاشة ليعلم. وحالٌ يظهر في مكانٍ واحدٍ من ثلاثة
 * يُعلَم بالمصادفة.
 *
 * **ولا يُنبّه إلا حين يستحقّ التنبيه.** الفهرسُ مهيّأً ولا شيء ينتظر: أعدادٌ
 * وحدها بلا شارة. وشارةٌ دائمة تُعلّم القارئ تجاهلَ الشارات.
 */
function KbStatusStrip({
  stats,
  docs,
  onDone,
}: {
  stats: LegalStats | null;
  docs: KbDocs | null;
  onDone: () => void;
}) {
  const [draining, setDraining] = useState(false);
  /** تعثّرت دفعةٌ في آخر شوط — يُقال، ولا يُترك العددُ الواقف يقوله وحده. */
  const [stumbled, setStumbled] = useState(false);

  /* الفهرس واحد للطابورين، فحالُه يُقرأ من أيّهما ردّ أوّلاً — ولا يُدَّعى
     أنه مهيّأ قبل أن يردّ أحدهما. */
  const ready = docs?.vectorize ?? stats?.vectorize ?? null;
  const waitingChunks = stats?.pending_embeddings ?? 0;
  const waitingDocs = docs?.pending_embeddings ?? 0;
  const waiting = waitingChunks + waitingDocs;

  /**
   * يصرّف ما ينتظر التضمين في الطابورين.
   *
   * دفعاتٌ متتابعة حتى ينتهي أو يتوقّف التقدّم: لكل مقطعٍ طلبٌ إلى نموذج
   * التضمين وآخر إلى الفهرس، وللنداء الواحد سقف. والطابوران مساران مختلفان
   * — مقاطعُ في جدول واحد، ووثائقُ تُقطَّع كلٌّ وحدها — فلكلٍّ نداؤه.
   */
  const drain = async () => {
    setDraining(true);
    setStumbled(false);
    let stumble = false;
    try {
      for (;;) {
        const r = await api.legalEmbedPending(500);
        if (r.failed) stumble = true;
        if (!r.embedded || !r.remaining) break;
      }
      for (;;) {
        const r = await api.kbEmbedPending(5);
        if (r.failed) stumble = true;
        if (!r.embedded || !r.remaining) break;
      }
    } catch {
      // نداءٌ لم يصل تعثّرٌ كتعثّر الدفعة: المعلَّق باقٍ في الطابور.
      stumble = true;
    } finally {
      setStumbled(stumble);
      setDraining(false);
      onDone();
    }
  };

  return (
    <section className="kb-status" aria-label="حال قاعدة المعرفة">
      <dl className="kb-counts">
        <KbCount label="الأنظمة" value={stats?.laws} />
        <KbCount label="المواد" value={stats?.chunks} />
        <KbCount label="الوثائق" value={docs?.documents.length} />
        <KbCount label="بانتظار المراجعة" value={stats?.needs_review} />
        <KbCount label="ينتظر التضمين" value={stats ? waiting : undefined} />
      </dl>

      {ready === false ? (
        <p className="kb-index warn">
          <Icon.awaitingIndex size={ICON_SM} aria-hidden />
          <span>
            الفهرس المتجهي غير مهيّأ — البحث اللفظي في الأنظمة يعمل، والاسترجاع
            الدلالي والوثائق المرفوعة لا تصل المساعد. يُهيَّأ بمنح صلاحية الفهرس
            المتجهي لرمز النشر، ويصرّفه أوّل نشر تالٍ.
          </span>
        </p>
      ) : ready === true && waiting > 0 ? (
        <p className="kb-index">
          <Icon.vectorIndex size={ICON_SM} aria-hidden />
          <span>
            الفهرس المتجهي مهيّأ — ينتظر التضمين <bdi>{formatNumber(waiting)}</bdi>
          </span>
          <Button variant="outline" size="sm" disabled={draining} onClick={drain}>
            {draining ? (
              <><Spinner /> جارٍ التضمين</>
            ) : (
              'تضمين الآن'
            )}
          </Button>
        </p>
      ) : null}

      {/* سطرُ التعثّر تحت سطر الحال لا مكانه: العدد المنتظر يبقى معروضاً،
          وهذا يقول لماذا وقف. ويزول عند أوّل شوطٍ يمضي. */}
      {stumbled && !draining ? (
        <p className="kb-index warn">
          <Icon.failed size={ICON_SM} aria-hidden />
          <span>تعذّر تضمين ما تبقّى — يبقى في الطابور ويُعاد تضمينه ليلاً، أو أعد «تضمين الآن».</span>
        </p>
      ) : null}
    </section>
  );
}

/**
 * عددٌ في شريط الحال.
 *
 * وقبل وصول الردّ يُعرض شرطةٌ لا صفر: صفرٌ يُقرأ خبراً — «لا أنظمة في
 * القاعدة» — ثم ينقلب إلى واحدٍ وسبعين بعد جزءٍ من الثانية.
 */
function KbCount({ label, value }: { label: string; value?: number }) {
  return (
    <div className="kb-count">
      <dt>{label}</dt>
      <dd>{value === undefined ? '—' : <bdi>{formatNumber(value)}</bdi>}</dd>
    </div>
  );
}

/**
 * المحتوى — ما دخل القاعدة من مصدريه.
 *
 * والمصدران في قسمٍ واحد بعنوانين: المستورَد يدخل بحدود مواده، والمرفوع
 * يُستخرج ويُقطَّع. وبلا العنوانين كان «لم تُرفع أي وثيقة بعد» يُقرأ نفياً
 * للمحتوى كلِّه — وواحدٌ وسبعون نظاماً في القاعدة.
 */
function KbContent({
  stats,
  docs,
  onChange,
}: {
  stats: LegalStats | null;
  docs: KbDocs | null;
  onChange: () => void;
}) {
  const [versionsFor, setVersionsFor] = useState<string | null>(null);
  const [viewer, setViewer] = useState<ViewerTarget | null>(null);

  const viewDoc = (d: any) => {
    const kind = fileKind(d.r2_key);
    setViewer({ title: d.title, kind, fileUrl: api.kbFileUrl(d.id), textUrl: api.kbTextUrl(d.id) });
  };

  const del = async (id: string) => {
    if (!(await confirmDialog({ title: 'حذف هذه الوثيقة ومتجهاتها', confirmLabel: 'حذف', destructive: true }))) return;
    await api.deleteKbDocument(id);
    onChange();
  };

  return (
    <div>
      <div className="kb-section">الأنظمة المستوردة</div>
      <LegalLaws stats={stats} />

      {/* المبادئ القضائية قسمٌ وحده بعد الأنظمة — سوابقُ لا موادّ (§١٦). */}
      <div className="kb-section">المبادئ القضائية</div>
      <PrincipleCollections refreshKey={stats} />

      <div className="kb-section">الوثائق المرفوعة</div>
      {/* قبل وصول الردّ هيكلٌ بارتفاع الجدول لا فراغ: الجدول يحلّ محلّه في
          موضعه فلا يُزيح ما تحته، ولا يقرأ المسؤول شاشةً فارغة على قاعدةٍ
          مملوءة. */}
      {docs === null ? (
        <KbSkeleton rows={3} />
      ) : docs.documents.length === 0 ? (
        <div className="empty-state">لم تُرفع أي وثيقة بعد. ابدأ برفع أول وثيقة.</div>
      ) : (
        <div className="table-scroll">
          <Table className="kb-docs-table">
            <TableHeader>
              <TableRow>
                <TableHead>النظام</TableHead>
                <TableHead>التصنيف</TableHead>
                <TableHead>الجهة</TableHead>
                <TableHead>الحالة</TableHead>
                <TableHead>التضمين</TableHead>
                <TableHead>المقاطع</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {docs.documents.map((d) => (
                <Fragment key={d.id}>
                  <TableRow>
                    <TableCell className="kb-doc-title">
                      <bdi>{d.title}</bdi>
                      {/* محورٌ ثالث غيرُ حال النظام وغيرُ حال التضمين: التتبّع
                          اليوميّ قابل النسخة بمصدرها فوجده تغيّر. وتأخذ أيقونة
                          «تحذير» ولونها — خطرٌ لم يقع بعد. */}
                      {d.needs_update ? (
                        <Badge variant="warning" className="ms-2">
                          <Icon.warning size={ICON_SM} aria-hidden /> يحتاج مراجعة
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>{d.category ?? '—'}</TableCell>
                    <TableCell>{d.source_authority ?? '—'}</TableCell>
                    {/* عمودان لمحورين: حالُ النظام في الواقع، وموضعُ الوثيقة
                        في الفهرس عندنا. وشارةٌ واحدة تخدمهما معاً كانت تجعل
                        «ساري» تُقرأ جواباً عن «هل تُسترجَع؟». */}
                    <TableCell>{docStatusPill(d.status)}</TableCell>
                    <TableCell>{embedPill(d.ingest_status, docs.vectorize)}</TableCell>
                    <TableCell><bdi>{formatNumber(d.chunk_count ?? 0)}</bdi></TableCell>
                    <TableCell className="kb-doc-actions">
                      <Button size="sm" onClick={() => viewDoc(d)}>عرض</Button>{' '}
                      <VersionUpload docId={d.id} version={d.version} onDone={onChange} />{' '}
                      <Button variant="outline" size="sm" onClick={() => setVersionsFor(versionsFor === d.id ? null : d.id)}>
                        السجل{d.version > 1 ? <> (<bdi>{formatNumber(d.version)}</bdi>)</> : null}
                      </Button>{' '}
                      <Button variant="outline" size="sm" onClick={() => api.reingestKbDocument(d.id).then(onChange)}>
                        إعادة تضمين
                      </Button>{' '}
                      <Button variant="outline" size="sm" onClick={() => del(d.id)}>
                        حذف
                      </Button>
                    </TableCell>
                  </TableRow>
                  {versionsFor === d.id && (
                    <TableRow>
                      <TableCell colSpan={7} className="kb-doc-versions">
                        <VersionsList docId={d.id} onView={setViewer} />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {viewer && <KbViewer target={viewer} onClose={() => setViewer(null)} />}
    </div>
  );
}

/**
 * مصادر الإضافة — ثلاثة مساراتٍ لا ثلاثُ صيغِ ملفّ.
 *
 * **والمكان واحد والمسارات معلَنة.** الفرق بينها ليس في الامتداد بل فيما
 * يُصنع بالنصّ بعده: المرفوع يُستخرج ويُصنَّف ويُقطَّع ثم يُضمَّن، والمستورَد
 * يدخل بحدود مواده كما وردت. فمنطقةُ إفلاتٍ واحدة تُوجّه بالامتداد تُخفي
 * هذا الفرق في حرفين، ثم يُفاجَأ المستورِد بمادةٍ قُطّعت أو بوثيقةٍ دخلت
 * بلا تصنيف. ولذلك بطاقةٌ لكلٍّ تحمل سطرَه.
 */
const KB_SOURCES: { key: KbSource; label: string; note: string; glyph: keyof typeof Icon }[] = [
  {
    key: 'file',
    label: 'رفع وثيقة',
    note: 'ملف PDF أو Word أو صورة أو نصّ — يُستخرج محتواه ويُصنَّف ويُقطَّع ثم يُضمَّن',
    glyph: 'upload',
  },
  {
    key: 'text',
    label: 'لصق النصّ',
    note: 'عنوانٌ ونصّ — يمرّان بما تمرّ به الوثيقة المرفوعة سواء',
    glyph: 'pasteText',
  },
  {
    key: 'import',
    label: 'استيراد مواد',
    note: 'سطرٌ لكل مادة — تدخل بحدودها كما وردت، بلا استخراج ولا تقطيع ولا تصنيف',
    glyph: 'import',
  },
  {
    key: 'principles',
    label: 'استيراد مبادئ',
    note: 'ملف المبادئ القضائية — سطرٌ لكل مبدأ معتمد، ويستبدل مدوّناته كاملةً',
    glyph: 'principle',
  },
];

type KbSource = 'file' | 'text' | 'import' | 'principles';

function KbIntake({ onAdded }: { onAdded: () => void }) {
  const notice = useNotice();
  const [source, setSource] = useState<KbSource>('file');
  const [busy, setBusy] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [pasteMissing, setPasteMissing] = useState({ title: false, text: false });
  const fileInput = useRef<HTMLInputElement>(null);

  // تبدُّل المصدر يُبدّل نموذجاً بنموذج، وطولاهما مختلفان.
  useScrollReset(source);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        const fd = new FormData();
        fd.append('file', f);
        const res = await fetch('/api/kb/documents', { method: 'POST', body: fd, credentials: 'same-origin' });
        if (!res.ok) throw new Error((await res.json()).error);
      }
      onAdded();
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر الرفع. أعد المحاولة بعد قليل', 'error');
    } finally {
      setBusy(false);
    }
  };

  const uploadText = async () => {
    /* الحقل الناقص رسالةٌ تحت الحقل نفسه لا نافذة (naf-terms §٤). */
    const missing = { title: !pasteTitle.trim(), text: !pasteText.trim() };
    setPasteMissing(missing);
    if (missing.title || missing.text) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('text', pasteText);
      fd.append('title', pasteTitle);
      const res = await fetch('/api/kb/documents', { method: 'POST', body: fd, credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json()).error);
      setPasteText('');
      setPasteTitle('');
      onAdded();
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر الحفظ. أعد المحاولة بعد قليل', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {notice.view}
      <input
        ref={fileInput}
        type="file"
        hidden
        multiple
        accept=".pdf,.docx,.txt,.md"
        onChange={(e) => {
          upload(e.target.files);
          e.target.value = '';
        }}
      />

      {/* البطاقات باقيةٌ بعد الاختيار: البديلان المتروكان يبقيان مقروءَين،
          فمن اختار الرفع لملف مواد يرى سطرَ الاستيراد قبل أن يُخطئ. */}
      <div className="kb-sources" role="radiogroup" aria-label="مصدر الإضافة">
        {KB_SOURCES.map((s) => {
          const Glyph = Icon[s.glyph];
          return (
            <button
              key={s.key}
              type="button"
              role="radio"
              aria-checked={source === s.key}
              className={`kb-source ${source === s.key ? 'on' : ''}`}
              disabled={busy}
              onClick={() => setSource(s.key)}
            >
              <span className="kb-source-head">
                <Glyph size={ICON_MD} aria-hidden />
                {s.label}
              </span>
              <span className="kb-source-note">{s.note}</span>
            </button>
          );
        })}
      </div>

      {source === 'import' ? (
        <LegalImport />
      ) : source === 'principles' ? (
        <PrinciplesImport onDone={onAdded} />
      ) : source === 'file' ? (
        <div className="dropzone" onClick={() => !busy && fileInput.current?.click()}>
          {busy ? (
            <><Spinner /> جارٍ الرفع</>
          ) : (
            <><Icon.upload size={ICON_SM} aria-hidden /> اختر ملفات — PDF أو Word أو صورة أو نصّ</>
          )}
        </div>
      ) : (
        <div className="kb-paste">
          <Field>
            <Label htmlFor="kb-paste-title">عنوان الوثيقة</Label>
            <Input
              id="kb-paste-title"
              placeholder="نظام العمل"
              value={pasteTitle}
              disabled={busy}
              aria-invalid={pasteMissing.title || undefined}
              aria-describedby={pasteMissing.title ? 'kb-paste-title-msg' : undefined}
              onChange={(e) => { setPasteTitle(e.target.value); setPasteMissing((m) => ({ ...m, title: false })); }}
            />
            {pasteMissing.title ? <FieldMessage id="kb-paste-title-msg" tone="error">هذا الحقل مطلوب</FieldMessage> : null}
          </Field>
          <Field>
            <Textarea
              aria-label="نصّ النظام أو اللائحة"
              className="min-h-48 resize-y"
              placeholder="الصق نصّ النظام أو اللائحة"
              value={pasteText}
              disabled={busy}
              aria-invalid={pasteMissing.text || undefined}
              aria-describedby={pasteMissing.text ? 'kb-paste-text-msg' : undefined}
              onChange={(e) => { setPasteText(e.target.value); setPasteMissing((m) => ({ ...m, text: false })); }}
            />
            {pasteMissing.text ? <FieldMessage id="kb-paste-text-msg" tone="error">هذا الحقل مطلوب</FieldMessage> : null}
          </Field>
          <Button size="sm" className="justify-self-start" onClick={uploadText} disabled={busy}>
            {busy ? <><Spinner /> جارٍ الحفظ</> : 'حفظ'}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * هيكلٌ يشغل موضع المحتوى ريثما يصل.
 *
 * والغرض منعُ الإزاحة لا تزيينُ الانتظار: محتوىً يُحقَن في موضعٍ فارغ يدفع
 * ما تحته، فيقرأ المسؤول شيئاً ثم يجده قد انتقل. وقياسُه تقريبيّ بطبعه —
 * ثلاثةُ صفوفٍ لا تساوي واحداً وسبعين — لكن الأثر يقلّ ولا يبقى الفراغُ
 * صفراً.
 */
function KbSkeleton({ rows }: { rows: number }) {
  return (
    <div className="kb-skeleton" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="kb-skeleton-row" />
      ))}
    </div>
  );
}

// طلبات المستخدمين لإضافة أنظمة غير موجودة في قاعدة المعرفة
const REQUEST_FILTERS: [string, string][] = [
  ['pending', 'بانتظار المراجعة'],
  ['approved', 'معتمد'],
  ['rejected', 'مرفوض'],
  ['all', 'الكل'],
];

function RequestsTab({ onChange }: { onChange: () => void }) {
  const notice = useNotice();
  const [requests, setRequests] = useState<RegulationRequest[]>([]);
  const [filter, setFilter] = useState('pending');
  const [busy, setBusy] = useState<string | null>(null);

  const load = () => api.adminRegulationRequests(filter).then((r) => setRequests(r.requests)).catch(() => {});
  useEffect(() => {
    load();
  }, [filter]);

  const decide = async (r: RegulationRequest, status: 'approved' | 'rejected') => {
    const note = await promptDialog({
      title: status === 'approved' ? 'اعتماد' : 'رفض',
      fieldLabel: status === 'approved' ? 'ملاحظة لمقدّم الطلب (اختياري)' : 'سبب الرفض لمقدّم الطلب (اختياري)',
      confirmLabel: status === 'approved' ? 'اعتماد' : 'رفض',
    });
    if (note === null) return; // ألغى المسؤول
    setBusy(r.id);
    try {
      await api.decideRegulationRequest(r.id, status, note || undefined);
      load();
      onChange();
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر الحفظ', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      {notice.view}
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)', marginTop: 0 }}>
        أنظمة ولوائح طلب المستخدمون إضافتها إلى قاعدة المعرفة — من داخل المحادثة عند تعذّر الإسناد، أو من صفحة الدعم.
        بعد الاعتماد ارفع النظام من تبويب «قاعدة المعرفة».
      </p>

      <SegmentedControl
        aria-label="طلبات الأنظمة"
        size="sm"
        className="mb-4"
        options={REQUEST_FILTERS.map(([value, label]) => ({ value, label }))}
        value={filter}
        onValueChange={setFilter}
      />

      {requests.length === 0 ? (
        <div className="empty-state">لا طلبات في هذه الحالة. جرّب حالة أخرى.</div>
      ) : (
        <div className="table-scroll">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>النظام</TableHead>
              <TableHead>اللائحة التنفيذية</TableHead>
              <TableHead>مقدّم الطلب</TableHead>
              <TableHead>المصدر</TableHead>
              <TableHead>الملاحظة</TableHead>
              <TableHead>التاريخ</TableHead>
              <TableHead>الحالة</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {requests.map((r) => (
              <TableRow key={r.id}>
                <TableCell style={{ fontWeight: 600 }}>
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noopener">
                      {r.name}
                    </a>
                  ) : (
                    r.name
                  )}
                </TableCell>
                <TableCell>
                  {r.has_bylaw ? (
                    r.bylaw_url ? (
                      <a href={r.bylaw_url} target="_blank" rel="noopener">
                        نعم
                      </a>
                    ) : (
                      'نعم'
                    )
                  ) : (
                    'لا'
                  )}
                </TableCell>
                <TableCell dir="ltr" style={{ textAlign: 'end' }}>
                  {r.requester_email ?? '—'}
                </TableCell>
                <TableCell>{r.source === 'chat' ? 'من المحادثة' : 'من صفحة الدعم'}</TableCell>
                <TableCell style={{ fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)', color: 'var(--muted-foreground)' }}>{r.note ?? '—'}</TableCell>
                <TableCell>
                  <bdi>{formatDate(r.created_at)}</bdi>
                </TableCell>
                <TableCell>
                  <RequestStatusPill status={r.status} />
                </TableCell>
                <TableCell style={{ whiteSpace: 'nowrap' }}>
                  {r.status === 'pending' && (
                    <>
                      <Button size="sm" disabled={busy === r.id} onClick={() => decide(r, 'approved')}>
                        اعتماد
                      </Button>{' '}
                      <Button variant="outline" size="sm" disabled={busy === r.id} onClick={() => decide(r, 'rejected')}>
                        رفض
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
      )}
    </div>
  );
}

function TrackingTab() {
  const notice = useNotice();
  const [data, setData] = useState<{ needs_update: any[] }>({ needs_update: [] });
  const [scanning, setScanning] = useState(false);

  const load = () => api.tracking().then(setData).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const scan = async () => {
    setScanning(true);
    try {
      const r = await api.scanTracking();
      notice.show(`تم الفحص — فُحص ${formatCount(r.checked, COUNT_FORMS.law)}. تحتاج تحديثاً: ${isolate(formatNumber(r.flagged))}`, 'success');
      load();
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر الفحص. أعد المحاولة بعد قليل', 'error');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div>
      {notice.view}
      <UpdateChecksSection />

      <p className="source-note"><Icon.officialSource size={ICON_SM} aria-hidden /> {TRACKING_SOURCES_NOTE} يفحص النظام دوريًا (يوميًا) كل نظام في قاعدة المعرفة مقابل هذه المصادر لرصد التعديلات، ويضع علامة «يحتاج مراجعة».</p>
      <div className="admin-actions">
        <Button size="sm" onClick={scan} disabled={scanning}>
          {scanning ? <><Spinner /> جارٍ الفحص</> : <><Icon.refresh size={ICON_SM} aria-hidden /> تشغيل فحص التتبّع الآن</>}
        </Button>
      </div>

      <div className="section-title">أنظمة تحتاج تحديثاً</div>
      {data.needs_update.length === 0 ? (
        <div className="empty-state">لا تنبيهات جديدة. كل الأنظمة محدَّثة.</div>
      ) : (
        <div className="table-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>النظام</TableHead>
                <TableHead>ملخّص التغيير المكتشَف</TableHead>
                <TableHead>آخر فحص</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.needs_update.map((t) => (
                <TableRow key={t.id}>
                  <TableCell style={{ fontWeight: 600 }}>{t.title}</TableCell>
                  <TableCell>{t.change_summary}</TableCell>
                  <TableCell>{t.last_checked ? <bdi>{formatDate(t.last_checked)}</bdi> : '—'}</TableCell>
                  <TableCell>
                    <Button variant="outline" size="sm" onClick={() => api.resolveTracking(t.id).then(load)}>
                      اعتمدت المراجعة
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)', marginTop: 'var(--space-4)' }}>
        الأنظمة واللوائح الجديدة تُرصد في تبويب «خلاصة الأخبار» من المصادر الرسمية.
      </p>
    </div>
  );
}

/** ما رصده الفحص — بلفظٍ يقرؤه المسؤول. */
const FINDING_KIND: Record<string, string> = {
  amendment: 'تعديل لم يُستورد',
  status: 'تغيّرت حال النظام',
  instrument: 'أداة إصدار',
  dates: 'تاريخا الإصدار والنشر',
  count: 'عدد المواد',
  text: 'نصّ المواد',
  brief: 'نبذة النظام',
  missing: 'غير مستورد',
  new_law: 'نظام جديد',
  version: 'نسخة أخرى باسمه',
  replacement: 'حلّ محلّه نظام',
  external: 'ملف الجهة',
};

/* أولوية ما رصده الفحص — سلّمٌ واحد من الأعمدة، يُقرأ بعددها قبل لونها
   (naf-icons.md «المواعيد والمسوّدات والاستيراد ورصد الأنظمة»). */
const FINDING_LEVEL: Record<number, { label: string; variant: 'destructive' | 'warning' | 'default'; icon: 'priorityHigh' | 'priorityMedium' | 'priorityLow' }> = {
  1: { label: 'عالية', variant: 'destructive', icon: 'priorityHigh' },
  2: { label: 'متوسطة', variant: 'warning', icon: 'priorityMedium' },
  3: { label: 'للعلم', variant: 'default', icon: 'priorityLow' },
};

/**
 * الفحص الشهري لمصادر الأنظمة المستوردة (§١٥ في عقد الاستيراد).
 *
 * يُرفع هنا `report.json` من مجلد الفحص في مشروع الاستيراد، فتُحفظ بنوده ويُنبَّه
 * القارئ على كل مادةٍ صدر تعديلها ولم يُستورد. والبند يُغلق وحده حين يُستورد ما
 * رُصد — والاستبعاد لما لا يستحقّ، كنافذةٍ قديمة لم تُربط بمادة منذ السحب.
 */
function UpdateChecksSection() {
  const notice = useNotice();
  const [data, setData] = useState<UpdateChecksView | null>(null);
  const [busy, setBusy] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = () => api.updateChecks().then(setData).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const r = await api.uploadUpdateCheck(await file.text(), file.name);
      notice.show(
        r.duplicate
          ? `هذا التقرير مرفوعٌ من قبل (${isolate(r.run)}).`
          : `تم رفع التقرير — جديدة: ${isolate(formatNumber(r.added))} · محدَّثة: ${isolate(formatNumber(r.updated))} · مغلقة: ${isolate(formatNumber(r.resolved))} · عليها تنبيه: ${isolate(formatNumber(r.notices))}`
      , r.duplicate ? 'error' : 'success');
      load();
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر رفع التقرير. أعد المحاولة بعد قليل', 'error');
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const dismiss = async (f: UpdateFinding) => {
    const note = await promptDialog({ title: 'استبعاد', fieldLabel: 'سبب الاستبعاد (اختياري) — يُرفع تنبيه البند، ولا يعود ما دام المرصودُ نفسه', confirmLabel: 'استبعاد' });
    if (note === null) return;
    try {
      await api.dismissUpdateFinding(f.id, note.trim() || null);
      load();
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر الاستبعاد. أعد المحاولة بعد قليل', 'error');
    }
  };

  const reopen = async (f: UpdateFinding) => {
    try {
      await api.reopenUpdateFinding(f.id);
      load();
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر فتح البند. أعد المحاولة بعد قليل', 'error');
    }
  };

  const last = data?.checks[0];
  const closedLabel = (f: UpdateFinding) =>
    f.state === 'dismissed' ? 'مستبعد' : f.resolved_how === 'imported' ? 'أُغلق بالاستيراد' : 'لم يعد يُرصد';

  return (
    <div>
      {notice.view}
      <div className="section-title">الفحص الشهري للأنظمة المستوردة</div>
      <p className="source-note">
        <Icon.officialSource size={ICON_SM} aria-hidden /> يُرفع هنا تقرير الفحص الشهري من مشروع الاستيراد
        (report.json). كل مادةٍ صدر تعديلها في المصدر الرسمي ولم يُستورد يظهر عليها تنبيه في البحث والمساعد
        حتى يُستورد، ثم يُغلق البند وحده.
      </p>
      <div className="admin-actions">
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
        />
        <Button size="sm" onClick={() => fileInput.current?.click()} disabled={busy}>
          {busy ? <><Spinner /> جارٍ الرفع</> : <><Icon.upload size={ICON_SM} aria-hidden /> رفع تقرير الفحص</>}
        </Button>
        {last ? (
          <span className="muted-line">
            آخر تقرير: <bdi>{last.run}</bdi> · {last.mode === 'full' ? 'فحص كامل' : 'فحص سريع'}
          </span>
        ) : null}
      </div>

      {!data ? null : data.open.length === 0 ? (
        <div className="empty-state">لا بنود مفتوحة. ارفع تقرير الفحص الشهري بعد كل فحص ليبقى ما في المنصة مطابقاً لمصادره.</div>
      ) : (
        <div className="table-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>الأولوية</TableHead>
                <TableHead>النظام</TableHead>
                <TableHead>ما رُصد</TableHead>
                <TableHead>منذ</TableHead>
                <TableHead>مواد عليها تنبيه</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.open.map((f) => {
                const level = FINDING_LEVEL[f.level] ?? FINDING_LEVEL[2];
                const LevelIcon = Icon[level.icon];
                return (
                  <TableRow key={f.id}>
                    <TableCell>
                      <Badge variant={level.variant}><LevelIcon size={ICON_SM} aria-hidden /> {level.label}</Badge>
                    </TableCell>
                    <TableCell>
                      {f.url ? (
                        <a href={f.url} target="_blank" rel="noopener noreferrer">
                          <strong>{f.law_title || f.law_id}</strong> <Icon.externalLink size={ICON_SM} aria-hidden />
                        </a>
                      ) : (
                        <strong>{f.law_title || f.law_id}</strong>
                      )}
                    </TableCell>
                    <TableCell>
                      <strong>{FINDING_KIND[f.kind] ?? f.kind}</strong>
                      <div>{f.detail}</div>
                      {f.samples[0] ? (
                        <div className="muted-line">{f.samples[0]}</div>
                      ) : null}
                    </TableCell>
                    <TableCell><bdi>{f.first_run}</bdi></TableCell>
                    <TableCell>{f.notices ? <bdi>{formatNumber(f.notices)}</bdi> : '—'}</TableCell>
                    <TableCell>
                      <Button variant="outline" size="sm" onClick={() => dismiss(f)}>
                        استبعاد
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {data && data.closed.length ? (
        <>
          <div className="admin-actions">
            <Button variant="outline" size="sm" onClick={() => setShowClosed((v) => !v)} aria-expanded={showClosed}>
              {showClosed ? 'إخفاء ما أُغلق' : `ما أُغلق مؤخراً (${isolate(data.closed.length)})`}
            </Button>
          </div>
          {showClosed ? (
            <div className="table-scroll">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>النظام</TableHead>
                    <TableHead>ما رُصد</TableHead>
                    <TableHead>الحال</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.closed.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell>{f.law_title || f.law_id}</TableCell>
                      <TableCell>
                        {FINDING_KIND[f.kind] ?? f.kind}
                        {f.dismiss_note ? <div className="muted-line">{f.dismiss_note}</div> : null}
                      </TableCell>
                      <TableCell>
                        {closedLabel(f)}
                        {f.resolved_at ? <> · <bdi>{formatDate(f.resolved_at)}</bdi></> : null}
                      </TableCell>
                      <TableCell>
                        {f.state === 'dismissed' ? (
                          <Button variant="outline" size="sm" onClick={() => reopen(f)}>
                            إلغاء الاستبعاد
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function UsersTab() {
  const notice = useNotice();
  const [users, setUsers] = useState<any[]>([]);
  const load = () => api.users().then((r) => setUsers(r.users)).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  // أُسقط إنشاءُ الحساب وتصفيرُ كلمة المرور وتغييرُ الدور مع الدخول الموحّد:
  // لا كلمة مرور يدخل بها أحد، و`users.role` لا يقرّر وصولاً. ومساراتها
  // الثلاثة أُسقطت من `routes/admin.ts` كذلك، فلا تُنادى من هنا ولا من غيره.

  /* والحذف لا يمسّ عضواً: الخادم يردّه بـ٤٠٩ ورسالته تدلّ على شاشة
     «الأعضاء» — وهناك موضعُ سحب الوصول. وهذا يُخلي الحذفَ لبقايا ما قبل
     الربط وحدها: سجلٌّ لا عضو له ولا عملَ معلَّق عليه. */
  const del = async (id: string) => {
    if (!(await confirmDialog({ title: 'حذف سجلّ الهوية هذا نهائياً', confirmLabel: 'حذف', destructive: true }))) return;
    try { await api.deleteUser(id); load(); } catch (e: any) { notice.show(e.message, 'error'); }
  };

  return (
    <div>
      {notice.view}
      {/* بعد الدخول الموحّد: هذا الجدول سجلّ الهوية المحلية وحده. الأعضاء
          يصلون من المركز، والصلاحية تُقرَّر في شاشة «الأعضاء» من `members`،
          و`users.role` أدناه لم يعد يقرّر وصولاً — فأُزيل تحريره من هنا
          لئلّا يظنّ المسؤول أنه منح صلاحية وهو لم يمنح شيئاً. */}
      <div className="section-title">سجلّات الهوية المحلية</div>
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)', marginTop: 0 }}>
        الأعضاء يصلون من مركز الهوية، ولا تُنشأ الحسابات من هنا. والصلاحيات في شاشة «الأعضاء».
      </p>
      <div className="section-title">المستخدمون</div>
      <div className="table-scroll">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>الاسم</TableHead>
              <TableHead>البريد</TableHead>
              <TableHead>تاريخ الإنشاء</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell>{u.name ?? '—'}</TableCell>
                <TableCell dir="ltr" style={{ textAlign: 'end' }}>{u.email}</TableCell>
                <TableCell><bdi>{formatDate(u.created_at)}</bdi></TableCell>
                <TableCell style={{ whiteSpace: 'nowrap' }}>
                  <Button variant="outline" size="sm" onClick={() => del(u.id)}>حذف</Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

// رفع نسخة جديدة من نظام (مع أرشفة القديمة) — §5
function VersionUpload({ docId, version, onDone }: { docId: string; version: number; onDone: () => void }) {
  const notice = useNotice();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', f);
      fd.append('note', `النسخة ${version + 1}`);
      const res = await fetch(`/api/kb/documents/${docId}/versions`, { method: 'POST', body: fd, credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json()).error);
      onDone();
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر رفع النسخة. أعد المحاولة بعد قليل', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {notice.view}
      <input ref={ref} type="file" hidden accept=".pdf,.docx,.txt,.md" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
      <Button variant="outline" size="sm" onClick={() => ref.current?.click()} disabled={busy} title="رفع نسخة أحدث وأرشفة الحالية">
        {busy ? '…' : <><Icon.upload size={ICON_SM} aria-hidden /> نسخة جديدة</>}
      </Button>
    </>
  );
}

// عرض سجل إصدارات نظام — §5
function VersionsList({ docId, onView }: { docId: string; onView: (t: ViewerTarget) => void }) {
  const [versions, setVersions] = useState<any[] | null>(null);
  useEffect(() => {
    api.kbVersions(docId).then((r) => setVersions(r.versions)).catch(() => setVersions([]));
  }, [docId]);
  if (versions === null) return <Spinner label="جارٍ التحميل" />;
  if (!versions.length) return <span style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>لا إصدارات سابقة بعد. يُؤرشف الإصدار الحالي عند رفع نسخة أحدث</span>;
  const view = (v: any) =>
    onView({
      title: `إصدار ${v.version}`,
      kind: fileKind(v.file_r2_key),
      fileUrl: api.kbVersionFileUrl(docId, v.id),
      textUrl: api.kbVersionTextUrl(docId, v.id),
    });
  return (
    <div style={{ fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>
      <strong style={{ fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>سجل الإصدارات:</strong>
      <ul style={{ margin: 'var(--space-2) 0', paddingInlineStart: 'var(--space-4)' }}>
        {versions.map((v) => (
          <li key={v.id} style={{ margin: 'var(--space-1) 0' }}>
            الإصدار {v.version}
            {v.effective_from ? ` · نافذ من ${v.effective_from}` : ''}
            {v.effective_to ? ` · حتى ${v.effective_to}` : ' · (سارية)'}
            {v.note ? ` — ${v.note}` : ''}
            {'  '}
            <Button variant="outline" size="sm" onClick={() => view(v)}>عرض</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewsTab() {
  const notice = useNotice();
  const [news, setNews] = useState<any[]>([]);
  const [scanning, setScanning] = useState(false);
  const load = () => api.news().then((r) => setNews(r.news)).catch(() => {});
  useEffect(() => { load(); }, []);
  const scan = async () => {
    setScanning(true);
    try { const r = await api.scanNews(); notice.show(`تم الرصد — العناصر الجديدة: ${isolate(formatNumber(r.found))}`, 'success'); load(); }
    catch (e: any) { notice.show(e.message ?? 'فشل', 'error'); } finally { setScanning(false); }
  };
  return (
    <div>
      {notice.view}
      <p className="source-note"><Icon.officialSource size={ICON_SM} aria-hidden /> يُرصد الجديد والمحدَّث من: جريدة أم القرى (خلاصة RSS رسمية) · هيئة الخبراء بمجلس الوزراء · المركز الوطني للوثائق والمحفوظات.</p>
      <div className="admin-actions">
        <Button size="sm" onClick={scan} disabled={scanning}>
          {scanning ? <><Spinner /> جارٍ الرصد</> : <><Icon.refresh size={ICON_SM} aria-hidden /> رصد الأنظمة الجديدة والمحدَّثة</>}
        </Button>
      </div>
      {news.length === 0 ? (
        <div className="empty-state">لا عناصر خلاصة بعد. شغّل الرصد لجلب أحدث الأنظمة والتعديلات.</div>
      ) : (
        <div className="table-scroll">
          <Table>
            <TableHeader><TableRow><TableHead>العنوان</TableHead><TableHead>الملخّص</TableHead><TableHead>النوع</TableHead><TableHead></TableHead></TableRow></TableHeader>
            <TableBody>
              {news.map((n) => (
                <TableRow key={n.id}>
                  <TableCell style={{ fontWeight: 600 }}>{n.url ? <a href={n.url} target="_blank" rel="noopener">{n.title}</a> : n.title}</TableCell>
                  <TableCell style={{ fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)', color: 'var(--muted-foreground)' }}>{n.summary}</TableCell>
                  <TableCell>{n.kind === 'new_regulation' ? 'نظام جديد' : n.kind === 'amendment' ? 'تعديل' : 'أخرى'}</TableCell>
                  <TableCell><Button variant="outline" size="sm" onClick={() => api.ingestNews(n.id).then(() => notice.show('تمت الإضافة إلى قاعدة المعرفة كمقترَح.', 'success'))}>استيعاب</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

// بنّاء نماذج الاستشارات: البرومبت + طلب الملف + الحقول
function FormsTab() {
  const [configs, setConfigs] = useState<ConsultConfig[]>([]);
  const [key, setKey] = useState<string>('');
  const [draft, setDraft] = useState<ConsultConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [status, setStatus] = useState('');

  const load = () =>
    api.adminConsultationConfigs().then((r) => {
      setConfigs(r.configs);
      if (!key && r.configs.length) {
        setKey(r.configs[0].key);
        setDraft(structuredClone(r.configs[0]));
      }
    }).catch(() => {});
  useEffect(() => { load(); }, []);

  const select = (k: string) => {
    setKey(k);
    setStatus('');
    const c = configs.find((x) => x.key === k);
    if (c) setDraft(structuredClone(c));
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setStatus('');
    try {
      const r = await api.saveConsultationConfig(draft.key, draft);
      setConfigs((cs) => cs.map((c) => (c.key === draft.key ? r.config : c)));
      setStatus('تم الحفظ');
    } catch (e: any) {
      setStatus(e.message ?? SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setConfirmReset(false);
    if (!draft) return;
    try {
      const r = await api.resetConsultationConfig(draft.key);
      setDraft(structuredClone(r.config));
      setConfigs((cs) => cs.map((c) => (c.key === draft.key ? r.config : c)));
      setStatus('تمت إعادة الافتراضي');
    } catch (e: any) {
      setStatus(e.message ?? SAVE_FAILED);
    }
  };

  const setField = (i: number, patch: Partial<FieldDef>) => {
    if (!draft) return;
    const fields = draft.fields.map((f, idx) => (idx === i ? { ...f, ...patch } : f));
    setDraft({ ...draft, fields });
  };
  const addField = () => {
    if (!draft) return;
    setDraft({ ...draft, fields: [...draft.fields, { key: 'f' + Date.now(), label: 'حقل جديد', type: 'text' as FieldType }] });
  };
  const removeField = (i: number) => {
    if (!draft) return;
    setDraft({ ...draft, fields: draft.fields.filter((_, idx) => idx !== i) });
  };
  const move = (i: number, dir: -1 | 1) => {
    if (!draft) return;
    const j = i + dir;
    if (j < 0 || j >= draft.fields.length) return;
    const fields = [...draft.fields];
    [fields[i], fields[j]] = [fields[j], fields[i]];
    setDraft({ ...draft, fields });
  };

  if (!draft) return <div className="empty-state"><Spinner label="جارٍ التحميل" /></div>;

  return (
    <div>
      <Field className="mb-4 max-w-sm">
        <Label htmlFor="cfg-type">نوع الاستشارة</Label>
        <Select id="cfg-type" value={key} onChange={(e) => select(e.target.value)}>
          {configs.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </Select>
      </Field>

      <div className="section-title">توجيه النوع</div>
      <Textarea aria-label="توجيه النوع" className="min-h-48 resize-y" value={draft.system_prompt ?? ''} onChange={(e) => setDraft({ ...draft, system_prompt: e.target.value })} />

      <div className="section-title">طلب الملف</div>
      <div className="cfg-field-row">
        <label className="cfg-check"><Checkbox checked={draft.file.enabled} onChange={(e) => setDraft({ ...draft, file: { ...draft.file, enabled: e.target.checked } })} /> تفعيل طلب ملف</label>
        {draft.file.enabled && (
          <>
            <Input size="sm" className="w-auto min-w-60" aria-label="اسم المطالبة (مثال: صك الحكم)" placeholder="اسم المطالبة (مثال: صك الحكم)" value={draft.file.label} onChange={(e) => setDraft({ ...draft, file: { ...draft.file, label: e.target.value } })} />
            <label className="cfg-check"><Checkbox checked={draft.file.required} onChange={(e) => setDraft({ ...draft, file: { ...draft.file, required: e.target.checked } })} /> إلزامي</label>
            <label className="cfg-check"><Checkbox checked={draft.file.allow_text} onChange={(e) => setDraft({ ...draft, file: { ...draft.file, allow_text: e.target.checked } })} /> السماح بلصق النص بدلاً من الملف</label>
          </>
        )}
      </div>

      <div className="section-title">الحقول المطلوب تعبئتها</div>
      {draft.fields.map((f, i) => (
        <div className="cfg-field-row" key={f.key}>
          <Input size="sm" className="w-auto min-w-60" aria-label="اسم الحقل" placeholder="اسم الحقل" value={f.label} onChange={(e) => setField(i, { label: e.target.value })} />
          <Select size="sm" wrapperClassName="w-auto" aria-label="النوع" value={f.type} onChange={(e) => setField(i, { type: e.target.value as FieldType })}>
            <option value="text">نص قصير</option>
            <option value="number">رقم</option>
            <option value="textarea">فقرة طويلة</option>
          </Select>
          <label className="cfg-check"><Checkbox checked={!!f.required} onChange={(e) => setField(i, { required: e.target.checked })} /> إلزامي</label>
          <Button variant="outline" size="sm" onClick={() => move(i, -1)} title="أعلى"><Icon.moveUp size={ICON_SM} aria-hidden /></Button>
          <Button variant="outline" size="sm" onClick={() => move(i, 1)} title="أسفل"><Icon.moveDown size={ICON_SM} aria-hidden /></Button>
          <Button variant="outline" size="sm" onClick={() => removeField(i)}>حذف</Button>
        </div>
      ))}
      <Button variant="outline" size="sm" type="button" onClick={addField}>
        <Icon.add size={ICON_SM} aria-hidden /> إضافة حقل
      </Button>

      <div className="admin-actions" style={{ marginTop: 'var(--space-6)' }}>
        <Button size="sm" onClick={save} disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ'}</Button>
        <Button variant="outline" size="sm" onClick={() => setConfirmReset(true)}>إعادة الافتراضي</Button>
        <span className="muted-line" role="status">{status}</span>
      </div>
      <ResetDefaultDialog
        open={confirmReset}
        description="يعود توجيه هذا النوع وحقوله وطلب الملف إلى الإعداد الافتراضي، ويُحذف ما عُدِّل فيها."
        onCancel={() => setConfirmReset(false)}
        onConfirm={reset}
      />

      <OutputStyleSection />
    </div>
  );
}

/**
 * أسلوب المخرَج وتنسيقه — تعليمةٌ واحدة تُلحق بعد توجيه كل نوع.
 *
 * كانت تُلحق في الخادم ولا تظهر هنا، فيقرأ المسؤول توجيه النوع ويظنّه كلَّ
 * ما يُرسَل. وموضعها تحت توجيه النوع لأنها تأتي بعده في الإرسال.
 */
function OutputStyleSection() {
  const [text, setText] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    api.adminOutputStyle().then((r) => { setText(r.prompt); setToken(r.firm_token); }).catch(() => {});
  }, []);

  const save = async () => {
    if (text === null) return;
    setSaving(true);
    setStatus('');
    try {
      const r = await api.saveOutputStyle(text);
      setText(r.prompt);
      setStatus('تم الحفظ');
    } catch (e: any) {
      setStatus(e.message ?? SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setConfirmReset(false);
    try {
      const r = await api.resetOutputStyle();
      setText(r.prompt);
      setStatus('تمت إعادة الافتراضي');
    } catch (e: any) {
      setStatus(e.message ?? SAVE_FAILED);
    }
  };

  if (text === null) return null;

  return (
    <>
      <div className="section-title">أسلوب المخرَج وتنسيقه</div>
      <p className="muted-line">يُلحق بتوجيه كل الأنواع</p>
      <p className="muted-line">
        <span><bdi>{token}</bdi> يُستبدل باسم الشركة من الإعدادات</span>
      </p>
      <Textarea aria-label="يُلحق بتوجيه كل الأنواع" className="min-h-48 resize-y" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="admin-actions" style={{ marginTop: 'var(--space-6)' }}>
        <Button size="sm" onClick={save} disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ'}</Button>
        <Button variant="outline" size="sm" onClick={() => setConfirmReset(true)}>إعادة الافتراضي</Button>
        <span className="muted-line" role="status">{status}</span>
      </div>
      <ResetDefaultDialog
        open={confirmReset}
        description="يعود أسلوب المخرَج إلى نصّه الافتراضي، ويُحذف ما عُدِّل فيه."
        onCancel={() => setConfirmReset(false)}
        onConfirm={reset}
      />
    </>
  );
}

/** رسالة تعذّر الحفظ حين لا يقول الخادم سببه — من «نماذج الاستشارات» في `naf-terms.md`. */
const SAVE_FAILED = 'تعذّر الحفظ. تحقّق من الاتصال وأعد المحاولة';

/**
 * تأكيد «إعادة الافتراضي» في نافذة المنصة لا في مربّع المتصفح (§٤ من المصطلحات):
 * عنوانٌ باسم الفعل، ووصفٌ يقول ما يُعاد وما يُحذف، وزرٌّ يحمل اسم الفعل لا «نعم».
 * النافذة من السجلّ (`naf/ui/dialog`)، فالتركيز والهروب والإغلاق منه.
 */
function ResetDefaultDialog({
  open,
  description,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  description: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>إعادة الافتراضي</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onCancel}>إلغاء</Button>
          <Button size="sm" onClick={onConfirm}>إعادة الافتراضي</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * مبلغٌ بالدولار — `formatUsd` من `naf-format`: «12.40 $»، والرمز بعد المبلغ.
 *
 * ودولارٌ لا ريال، فلا `Money` من `naf-currency`: تلك لرمز الريال
 * `U+20C1` وحده، وهذه كلفةُ نموذجٍ تُفوتَر بالدولار. والقيمة تصل من الخادم
 * نصّاً أو عدداً، فتُحوَّل هنا قبل التنسيق.
 */
function usd(value: unknown): string {
  return formatUsd(Number(value) || 0);
}

function AnalyticsTab() {
  const [data, setData] = useState<any>(null);
  useEffect(() => { api.analytics().then(setData).catch(() => {}); }, []);
  if (!data) return <div className="empty-state"><Spinner label="جارٍ التحميل" /></div>;
  const t = data.totals ?? {};
  return (
    <div>
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>آخر 30 يوماً</p>
      <div className="stat-row">
        <StatCard featured label="عملية" value={formatNumber(Number(t.events) || 0)} />
        <StatCard label="إجمالي الرموز" value={formatNumber(Number(t.in_tok) + Number(t.out_tok))} />
        <StatCard label="التكلفة التقديرية" value={usd(t.cost)} />
      </div>

      {/* المفاتيح مخزَّنة بالإنجليزية وتُعرض بألفاظها المسجَّلة. وما لا لفظ له
          يُعرض بمفتاحه ليُرى فيُسجَّل — لا يُنسب إلى أقرب المسجَّل شكلاً. */}
      <div className="section-title">حسب نوع العملية</div>
      <div className="table-scroll">
        <Table>
          <TableHeader><TableRow><TableHead>العملية</TableHead><TableHead>العدد</TableHead><TableHead>التكلفة</TableHead></TableRow></TableHeader>
          <TableBody>{(data.by_kind ?? []).map((k: any) => (
            <TableRow key={k.kind}><TableCell>{usageKindLabel(k.kind)}</TableCell><TableCell><bdi>{formatNumber(Number(k.n) || 0)}</bdi></TableCell><TableCell><bdi>{usd(k.cost)}</bdi></TableCell></TableRow>
          ))}</TableBody>
        </Table>
      </div>

      {/* الأدوات تُنفق على النموذج ولا تُنشئ محادثة، فتقع في هذا العمود مع
          الاستشارات — ولذلك «النوع» لا «نوع الاستشارة». */}
      <div className="section-title">أكثر أنواع الاستشارات طلباً</div>
      <div className="table-scroll">
        <Table>
          <TableHeader><TableRow><TableHead>النوع</TableHead><TableHead>العدد</TableHead></TableRow></TableHeader>
          <TableBody>{(data.by_type ?? []).map((k: any) => (
            <TableRow key={k.consultation_type ?? 'none'}>
              <TableCell>{spendTypeLabel(k.consultation_type, labelIfKnown)}</TableCell>
              <TableCell><bdi>{formatNumber(Number(k.n) || 0)}</bdi></TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      </div>

      <div className="section-title">الاستهلاك حسب المستخدم</div>
      <div className="table-scroll">
        <Table>
          <TableHeader><TableRow><TableHead>المستخدم</TableHead><TableHead>العمليات</TableHead><TableHead>التكلفة</TableHead></TableRow></TableHeader>
          <TableBody>{(data.by_user ?? []).map((u: any, i: number) => (
            <TableRow key={i}><TableCell dir="ltr" style={{ textAlign: 'end' }}>{u.email ?? '—'}</TableCell><TableCell><bdi>{formatNumber(Number(u.n) || 0)}</bdi></TableCell><TableCell><bdi>{usd(u.cost)}</bdi></TableCell></TableRow>
          ))}</TableBody>
        </Table>
      </div>
    </div>
  );
}

function SettingsTab() {
  const notice = useNotice();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [firmName, setFirmName] = useState('');
  const lhInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    api.settings().then((r) => { setSettings(r.settings); setFirmName(r.settings.firm_name ?? ''); }).catch(() => {});
  }, []);

  const saveFirm = async () => { await api.saveSettings({ firm_name: firmName }); notice.show('تم الحفظ.', 'success'); };

  const uploadLetterhead = async (f: File | undefined) => {
    if (!f) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', f);
      /* المتجهة تُرفع ومعها نقطيّتها: Word لا يعرض SVG وحده — امتداده يوجب
         بديلاً نقطياً — ولا مُحرّك رسم في Worker. والمتصفّح هنا يملكه. */
      if (f.type.includes('svg')) fd.append('raster', await rasterizeSvg(f), 'letterhead.png');
      const res = await fetch('/api/admin/letterhead', { method: 'POST', body: fd, credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json()).error);
      notice.show('تم رفع الترويسة. تظهر في مخرجات Word وPDF', 'success');
      api.settings().then((r) => setSettings(r.settings));
    } catch (e: any) { notice.show(e.message ?? 'تعذّر الرفع. أعد المحاولة بعد قليل', 'error'); } finally { setUploading(false); }
  };

  // يفتح صفحة طباعة بالقالب الحالي — تُراجَع الهوامش قبل تصدير مسودّة حقيقية
  const previewTemplate = async () => {
    let template = PRINT_TEMPLATE_FALLBACK;
    let letterheadUrl: string | undefined;
    try {
      const r = await api.docTemplate();
      template = r.template;
      if (r.letterhead) letterheadUrl = await fetchLetterhead(api.letterheadUrl());
    } catch {}
    // فقرات مكرّرة تتجاوز الصفحة الواحدة: صفحة المتابعة هي موضع الخطأ عادةً
    const sample = Array.from({ length: 14 }, () => `<p>${DISCLAIMER_TEXT}</p>`);
    sample.splice(5, 0, '<h2>قالب المستند</h2>');
    printDocument({
      title: firmName || 'معاينة',
      html: sample.join('\n'),
      template,
      letterheadUrl,
      disclaimer: DISCLAIMER_TEXT,
    });
  };

  return (
    <div style={{ maxWidth: 'calc(var(--spacing) * 140)' }}>
      {notice.view}
      <div className="section-title">اسم الشركة</div>
      <Input className="mb-4" aria-label="اسم الشركة" value={firmName} onChange={(e) => setFirmName(e.target.value)} placeholder="شركة ناف القانونية" />
      <Button size="sm" onClick={saveFirm}>حفظ</Button>

      <div className="section-title">رأسية الشركة لقوالب Word و PDF (صورة A4)</div>
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>
        ارفع صورة رأسية بمقاس A4 (SVG أو PNG أو JPEG) لتُطبع خلف النص في كل صفحة من مستندات Word و PDF.
        {settings.letterhead_mime
          ? settings.letterhead_mime.includes('svg')
            ? ' رأسية متجهة مرفوعة حاليًا.'
            : ' رأسية مرفوعة حاليًا.'
          : ' لا توجد رأسية بعد.'}
      </p>
      <input ref={lhInput} type="file" hidden accept="image/svg+xml,image/png,image/jpeg" onChange={(e) => { uploadLetterhead(e.target.files?.[0]); e.target.value = ''; }} />
      <Button size="sm" onClick={() => lhInput.current?.click()} disabled={uploading}>
        {uploading ? <><Spinner /> جارٍ الرفع</> : <><Icon.upload size={ICON_SM} aria-hidden /> رفع صورة الرأسية</>}
      </Button>

      <DocTemplateFields />

      <div className="section-title">معاينة قالب المستند</div>
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>
        يفتح صفحة طباعة بنصّ نموذجي بالقالب الحالي ورأسيته — تُراجَع فيها الهوامش قبل تصدير مسودّة حقيقية.
      </p>
      <Button variant="outline" size="sm" onClick={previewTemplate}>
        <Icon.download size={ICON_SM} aria-hidden /> معاينة
      </Button>

      <div className="section-title">بوّابة الاعتماد قبل التصدير</div>
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>
        عند التفعيل، لا يمكن تصدير أي مسودّة (Word/PDF/نص) قبل اعتمادها من محامٍ عبر «تعديل واعتماد».
      </p>
      <label className="cfg-check mb-2">
        <Checkbox
          checked={settings.require_approval_before_export === 'true'}
          onChange={async (e) => {
            const val = e.target.checked ? 'true' : 'false';
            await api.saveSettings({ require_approval_before_export: val });
            setSettings((s) => ({ ...s, require_approval_before_export: val }));
          }}
        />
        إلزام اعتماد محامٍ قبل التصدير
      </label>

      <div className="section-title">فحص Workers AI (التضمين)</div>
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>يشغّل استدعاء تضمين صغيرًا للتأكّد من عمل Workers AI على الخادم.</p>
      <AiCheck />

      <div className="section-title">فحص Claude (التخطيط والتوليد)</div>
      <p className="source-note">
        يشغّل استدعاءً صغيرًا لكل نموذج مضبوط. إن ظهر «غير مربوط» هنا فالخلل في الخدمة أو المفتاح أو شكل الطلب، لا في صلاحية المستخدم.
      </p>
      <ClaudeCheck />
    </div>
  );
}

/** نصّ إخلاء المسؤولية — نفسه في الشاشة وفي كل مستند مُصدَّر. */
const DISCLAIMER_TEXT = 'هذا المحتوى مسودّة مساعِدة تتطلّب مراجعة محامٍ مختصّ قبل الاعتماد.';

/** مقاس A4 عند ١٥٠ نقطة/بوصة — يكفي طباعةً ولا يُثقل المستند. */
const A4_RASTER = { width: 1240, height: 1754 };

/**
 * يرسم SVG على لوحة بمقاس A4 ويعيدها PNG.
 *
 * ولا تُمرَّر رسالةُ الخطأ إلى الشاشة: الرفع فشل، والتفصيل في السجلّ — ونصّ
 * الشاشة مسجَّل سلفاً في مسار الرفع.
 */
async function rasterizeSvg(file: File): Promise<Blob> {
  let source = await file.text();
  // ملفٌ بلا مقاس صريح يعطيه المتصفّح عرضاً صفرياً فلا يُرسم منه شيء
  if (!/<svg[^>]*\swidth=/.test(source)) {
    source = source.replace(/<svg\b/, `<svg width="${A4_RASTER.width}" height="${A4_RASTER.height}"`);
  }
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error());
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = A4_RASTER.width;
    canvas.height = A4_RASTER.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error();
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error();
    return blob;
  } catch (e: any) {
    console.error('svg rasterize failed:', e?.message ?? e);
    throw new Error();
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * حقول قالب المستند — يقرأها تصدير Word وطباعة PDF معاً.
 *
 * والهوامش هي نطاق الكتابة: ما يُترك للرأسية أعلى الورقة وللذيل أسفلها. وهي
 * تختلف باختلاف الرأسية المرفوعة، فلا تُجمَّد في الكود.
 */
function DocTemplateFields() {
  const notice = useNotice();
  const [t, setT] = useState<DocTemplate | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.docTemplate().then((r) => setT(r.template)).catch(() => setT(PRINT_TEMPLATE_FALLBACK));
  }, []);

  if (!t) return null;
  const set = (patch: Partial<DocTemplate>) => setT({ ...t, ...patch });
  const nnum = (v: string, fallback: number) => (v.trim() === '' ? fallback : Number(v));

  const save = async () => {
    setSaving(true);
    try {
      await api.saveSettings({
        doc_heading_pt: String(t.headingPt),
        doc_body_pt: String(t.bodyPt),
        doc_margin_top_mm: String(t.marginTopMm),
        doc_margin_bottom_mm: String(t.marginBottomMm),
        doc_margin_side_mm: String(t.marginSideMm),
      });
      // الخادم يضبط القيم داخل حدودها، فتُقرأ ثانيةً لا يُفترض قبولها كما أُرسلت
      const r = await api.docTemplate();
      setT(r.template);
      notice.show('تم الحفظ.', 'success');
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر الحفظ. أعد المحاولة بعد قليل', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {notice.view}
      <div className="section-title">قالب المستند: الخط ونطاق الكتابة</div>
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>
        تسري على مستندات Word وصفحات الطباعة معًا. ونطاق الكتابة هو ما يُترك للرأسية أعلى الورقة وللذيل أسفلها.
      </p>

      <div className="flex flex-wrap gap-3">
        <Field className="mb-4 grow basis-36">
          <Label htmlFor="tpl-headingPt">حجم العناوين (نقطة)</Label>
          <Input id="tpl-headingPt" type="number" className="tabular-nums" min={8} max={48} step={1} value={t.headingPt}
            onChange={(e) => set({ headingPt: nnum(e.target.value, t.headingPt) })} />
        </Field>
        <Field className="mb-4 grow basis-36">
          <Label htmlFor="tpl-bodyPt">حجم المتن (نقطة)</Label>
          <Input id="tpl-bodyPt" type="number" className="tabular-nums" min={8} max={24} step={1} value={t.bodyPt}
            onChange={(e) => set({ bodyPt: nnum(e.target.value, t.bodyPt) })} />
        </Field>
      </div>

      <div className="flex flex-wrap gap-3">
        <Field className="mb-4 grow basis-30">
          <Label htmlFor="tpl-marginTopMm">هامش أعلى (ملّيمتر)</Label>
          <Input id="tpl-marginTopMm" type="number" className="tabular-nums" min={0} max={120} step={1} value={t.marginTopMm}
            onChange={(e) => set({ marginTopMm: nnum(e.target.value, t.marginTopMm) })} />
        </Field>
        <Field className="mb-4 grow basis-30">
          <Label htmlFor="tpl-marginBottomMm">هامش أسفل (ملّيمتر)</Label>
          <Input id="tpl-marginBottomMm" type="number" className="tabular-nums" min={0} max={120} step={1} value={t.marginBottomMm}
            onChange={(e) => set({ marginBottomMm: nnum(e.target.value, t.marginBottomMm) })} />
        </Field>
        <Field className="mb-4 grow basis-30">
          <Label htmlFor="tpl-marginSideMm">هامش الجانبين (ملّيمتر)</Label>
          <Input id="tpl-marginSideMm" type="number" className="tabular-nums" min={0} max={80} step={1} value={t.marginSideMm}
            onChange={(e) => set({ marginSideMm: nnum(e.target.value, t.marginSideMm) })} />
        </Field>
      </div>

      <Button size="sm" onClick={save} disabled={saving}>
        {saving ? <><Spinner /> جارٍ الحفظ</> : 'حفظ'}
      </Button>
    </>
  );
}

function AiCheck() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await api.aiCheck();
      setResult(r.ok ? `مربوط — النموذج ${r.model} · أبعاد المتجه ${r.dimensions} · ${r.ms}ms` : `غير مربوط — ${r.error}`);
    } catch (e: any) {
      setResult(`غير مربوط — ${e.message ?? ''}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <Button size="sm" onClick={run} disabled={busy}>
        {busy ? <><Spinner /> جارٍ الفحص</> : 'فحص Workers AI'}
      </Button>
      {result && <p style={{ marginTop: 'var(--space-2)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>{result}</p>}
    </div>
  );
}

/**
 * فحص Claude — سطرٌ لكل نموذج مضبوط.
 *
 * المعرّفات والأزمنة لاتينية داخل نصٍّ عربي، فكلٌّ منها في `bdi` وإلا أعاد
 * العربي ترتيبها (§٢ من قواعد الواجهة).
 */
function ClaudeCheck() {
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState<
    { model: string; ok: boolean; ms: number; served_by?: string; error?: string }[] | null
  >(null);
  const run = async () => {
    setBusy(true);
    setChecks(null);
    try {
      const r = await api.claudeCheck();
      setChecks(r.checks);
    } catch (e: any) {
      setChecks([{ model: '—', ok: false, ms: 0, error: e.message ?? '' }]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <Button size="sm" onClick={run} disabled={busy}>
        {busy ? <><Spinner /> جارٍ الفحص</> : 'فحص Claude'}
      </Button>
      {checks?.map((r) => (
        <p key={r.model} className="source-note">
          {r.ok ? (
            <>
              مربوط — النموذج <bdi>{r.model}</bdi> · <bdi>{r.ms}ms</bdi>
              {/* البديل التلقائي يخدم الطلب عند رفض المصنّف، فيُذكر متى اختلف. */}
              {r.served_by && r.served_by !== r.model && <> · خدمه <bdi>{r.served_by}</bdi></>}
            </>
          ) : (
            <>غير مربوط — النموذج <bdi>{r.model}</bdi> · <bdi>{r.error}</bdi></>
          )}
        </p>
      ))}
    </div>
  );
}

function AuditTab() {
  const [entries, setEntries] = useState<any[]>([]);
  useEffect(() => {
    api.audit().then((r) => setEntries(r.entries)).catch(() => {});
  }, []);

  return (
    <div className="table-scroll">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>الفاعل</TableHead>
            <TableHead>الفعل</TableHead>
            <TableHead>الهدف</TableHead>
            <TableHead>الوقت</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((e) => (
            <TableRow key={e.id}>
              <TableCell dir="ltr" style={{ textAlign: 'end' }}>{e.actor_email ?? e.actor_id ?? '—'}</TableCell>
              <TableCell><code>{e.action}</code></TableCell>
              <TableCell style={{ fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)', color: 'var(--muted-foreground)' }}>{e.target}</TableCell>
              <TableCell><bdi>{formatDate(e.created_at)} {formatTime(e.created_at)}</bdi></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * ما سبره الفحص من باب التفويض — بأسماء المواصفة لا بترجمتها.
 *
 * وهذه شاشةُ مسؤولٍ يُطابق ما هنا بوثيقةِ خادمٍ أمامه، فـ`registration_endpoint`
 * تُكتب كما هي: ترجمتُها تقطع المطابقة وتُضيف مصطلحاً لا يقابله شيء في
 * الوثيقة. وهو عينُ ما يُفعل بترويسة `WWW-Authenticate` في السطر فوقه.
 */
function ProbeReport({ found }: { found: DiscoveredAuth }) {
  const rows: [string, string][] = [];
  const add = (k: string, v?: string | string[] | null) => {
    if (v === undefined) return;
    if (v === null) rows.push([k, '—']);
    else if (Array.isArray(v)) { if (v.length) rows.push([k, v.join('، ')]); }
    else rows.push([k, v]);
  };
  add('resource', found.resource);
  add('authorization_servers', found.authorizationServers);
  add('scopes_supported', found.scopesSupported);
  add('issuer', found.issuer);
  add('authorization_endpoint', found.authorizationEndpoint);
  add('token_endpoint', found.tokenEndpoint);
  add('registration_endpoint', found.registrationEndpoint);
  add('grant_types_supported', found.grantTypesSupported);
  add('code_challenge_methods_supported', found.codeChallengeMethodsSupported);
  add('token_endpoint_auth_methods_supported', found.tokenEndpointAuthMethodsSupported);
  add('response_types_supported', found.responseTypesSupported);
  if (found.authorizationResponseIssParameterSupported !== undefined) {
    add('authorization_response_iss_parameter_supported', String(found.authorizationResponseIssParameterSupported));
  }
  add('metadata_url', found.metadataUrl);

  return (
    <div className="probe-report">
      {rows.map(([k, v]) => (
        <p className="legal-notice-meta" key={k}>
          <bdi>{k}</bdi>: <bdi>{v}</bdi>
        </p>
      ))}
      {found.notes.map((n, i) => (
        <p className="legal-notice-meta" key={`n${i}`}><bdi>{n}</bdi></p>
      ))}
    </div>
  );
}

/* ══ المصادر الخارجية ══
 *
 * الغرضُ من الجدول أن يُربط خادمٌ بلا نشرٍ جديد — فالشاشة هي بابُه.
 *
 * **والرمز لا يُعرض ولا يُدخَل هنا.** الصفّ يحمل اسم مفتاحه في السرّ
 * `MCP_TOKENS` لا قيمته، والقيمةُ تُضبط بـ`wrangler secret put`. فشاشةٌ
 * تعرض رمز وصولٍ تجعله يُقرأ فوق كتفٍ ويُلتقط في صورة.
 */
function SourcesTab() {
  const [rows, setRows] = useState<AdminSource[]>([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  /* ما سبره آخرُ فحصٍ من باب التفويض — بالمصدر، فلا يُعرض تحت صفٍّ آخر.
     وهو عابرٌ عمداً: لا يُقيَّد في الصفّ إلا سطرُ خادم التفويض، والتفصيلُ
     يُقرأ عند الفحص ثم يذهب. */
  const [probe, setProbe] = useState<Record<string, DiscoveredAuth>>({});

  const load = () => api.adminSources().then((r) => setRows(r.sources)).catch(() => {});
  useEffect(() => { load(); }, []);

  const patch = (id: string, change: Partial<AdminSource>) =>
    setRows((list) => list.map((r) => (r.id === id ? { ...r, ...change } : r)));

  const save = async (r: AdminSource) => {
    setBusy(r.id); setMsg('');
    try {
      await api.saveSource(r.id, {
        label: r.label, endpoint: r.endpoint, role: r.role, enabled: r.enabled,
        search_tool: r.searchTool, args_json: JSON.stringify(r.args),
        query_field: r.queryField, limit_field: r.limitField, max_results: r.maxResults, timeout_ms: r.timeoutMs,
        token_key: r.tokenKey, auth_scheme: r.authScheme,
      });
      setMsg(`تم الحفظ: ${r.label}`);
      await load();
    } catch (e: any) {
      setMsg(e.message ?? 'تعذّر الحفظ');
    } finally { setBusy(''); }
  };

  const authorize = async (r: AdminSource) => {
    setBusy(r.id); setMsg('');
    try {
      const res = await api.authorizeSource(r.id);
      /* عنوانٌ في الردّ يعني: الخادم يطلب إذنَ إنسان. والانتقال يقع هنا بعد
         `POST` لا برابطٍ يُفتح — فلا يبدأ تفويضٌ بمجرّد فتح صفحة. */
      if (res.url) { window.location.assign(res.url); return; }
      /* الخطوات تُعرض بالترتيب: يُعرف أين وقف لا أنه وقف. */
      const trail = res.steps.length ? ` — ${res.steps.join(' · ')}` : '';
      setMsg(res.ok ? `${r.label}: مربوط${trail}` : `${r.label}: ${res.error ?? 'تعذّر التفويض. أعد المحاولة بعد قليل'}${trail}`);
      await load();
    } catch (e: any) {
      setMsg(e.message ?? 'تعذّر التفويض. أعد المحاولة بعد قليل');
    } finally { setBusy(''); }
  };

  const revoke = async (r: AdminSource) => {
    setBusy(r.id); setMsg('');
    try {
      await api.revokeSource(r.id);
      setMsg(`${r.label}: سُحب التفويض`);
      await load();
    } catch (e: any) {
      setMsg(e.message ?? 'تعذّر سحب التفويض');
    } finally { setBusy(''); }
  };

  const test = async (r: AdminSource) => {
    setBusy(r.id); setMsg('');
    try {
      const res = await api.testSource(r.id);
      setMsg(res.ok ? `${r.label}: مربوط — النتائج: ${isolate(formatNumber(res.hits ?? 0))}` : `${r.label}: ${res.error ?? 'تعذّر الوصول إلى المصدر'}`);
      setProbe((p) => {
        const next = { ...p };
        if (res.discovered) next[r.id] = res.discovered;
        else delete next[r.id];
        return next;
      });
      await load();
    } catch (e: any) {
      setMsg(e.message ?? 'تعذّر الفحص');
    } finally { setBusy(''); }
  };

  return (
    <div className="admin-panel">
      <p className="muted-line">
        خوادم الكتب التي تُقرأ منها للتأصيل. و«مفتاح الرمز» اسمُ المفتاح داخل السرّ لا قيمتُه —
        والقيمة تُضبط بـ<bdi>wrangler secret put MCP_TOKENS</bdi> ولا تُعرض هنا. واتركه فارغاً لخادمٍ عامّ.
        والقيمة رمزٌ في «رمز حامل»، و<bdi>مستخدم:كلمة مرور</bdi> في «مصادقة أساسية».
        و«تفويض» لا سرَّ له: تُسجَّل المنصة عميلاً عند خادم التفويض فتأخذ رمزاً باسمها، ويُجدَّد وحده.
      </p>
      {msg && <div className="notice-line">{msg}</div>}
      {rows.map((r) => (
        <div className="cfg-card" key={r.id}>
          <h4>
            <Icon.externalSource size={ICON_SM} aria-hidden /> <bdi>{r.label}</bdi>
            {/* حال المصدر الخارجي — naf-icons.md «المواعيد والمسوّدات والاستيراد ورصد
                الأنظمة» (fahadaali/naf-ui#80). */}
            {r.lastStatus === 'ok' ? (
              <Badge variant="success"><Icon.connected size={ICON_SM} aria-hidden /> مربوط</Badge>
            ) : r.lastStatus === 'unconfigured' ? (
              <Badge variant="default"><Icon.disconnected size={ICON_SM} aria-hidden /> غير مربوط</Badge>
            ) : r.lastStatus ? (
              <Badge variant="destructive"><Icon.failed size={ICON_SM} aria-hidden /> تعذّر الوصول إلى المصدر</Badge>
            ) : (
              <Badge variant="default"><Icon.unknownStatus size={ICON_SM} aria-hidden /> لم يُفحص بعد</Badge>
            )}
          </h4>
          {r.lastError && <p className="legal-notice-meta"><bdi>{r.lastError}</bdi></p>}
          {probe[r.id] && <ProbeReport found={probe[r.id]} />}

          <Field className="mb-4">
            <Label htmlFor={`ep-${r.id}`}>عنوان الخادم</Label>
            <Input id={`ep-${r.id}`} value={r.endpoint ?? ''} placeholder="https://…/mcp"
              onChange={(e) => patch(r.id, { endpoint: e.target.value })} />
          </Field>
          <Field className="mb-4">
            <Label htmlFor={`tool-${r.id}`}>أداة البحث</Label>
            <Input id={`tool-${r.id}`} value={r.searchTool} onChange={(e) => patch(r.id, { searchTool: e.target.value })} />
          </Field>
          <Field className="mb-4">
            <Label htmlFor={`qf-${r.id}`}>حقل الاستعلام</Label>
            <Input id={`qf-${r.id}`} value={r.queryField} onChange={(e) => patch(r.id, { queryField: e.target.value })} />
          </Field>
          <Field className="mb-4">
            <Label htmlFor={`lf-${r.id}`}>حقل السقف</Label>
            <Input id={`lf-${r.id}`} value={r.limitField ?? ''} placeholder="اتركه فارغاً إن لم تقبل الأداة سقفاً"
              onChange={(e) => patch(r.id, { limitField: e.target.value || null })} />
          </Field>
          {/* و«مفتاح الاعتماد» يُخفى في التفويض: لا قيمةَ في سرٍّ يُسمّى مفتاحُها —
              الرمزُ يُسَكّ ويُختم. وحقلٌ لا يفعل شيئاً أسوأ من حقلٍ غائب. */}
          {r.authScheme !== 'oauth' && <Field className="mb-4">
            <Label htmlFor={`tk-${r.id}`}>مفتاح الاعتماد</Label>
            <Input id={`tk-${r.id}`} value={r.tokenKey ?? ''} placeholder="اتركه فارغاً لخادمٍ عامّ لا يطلب اعتماداً"
              onChange={(e) => patch(r.id, { tokenKey: e.target.value || null })} />
          </Field>}
          <Field className="mb-4">
            <Label htmlFor={`as-${r.id}`}>نوع المصادقة</Label>
            <Select id={`as-${r.id}`} value={r.authScheme}
              onChange={(e) => patch(r.id, { authScheme: e.target.value as AdminSource['authScheme'] })}>
              <option value="bearer">رمز حامل</option>
              <option value="basic">مصادقة أساسية</option>
              <option value="oauth">تفويض</option>
            </Select>
          </Field>
          <Field className="mb-4">
            <Label htmlFor={`role-${r.id}`}>الدور</Label>
            <Select id={`role-${r.id}`} value={r.role} onChange={(e) => patch(r.id, { role: e.target.value as 'fiqh' | 'legal' })}>
              <option value="fiqh">التأصيل الفقهي</option>
              <option value="legal">سياق نظامي</option>
            </Select>
          </Field>
          <label className="search-semantic">
            <Checkbox checked={r.enabled} onChange={(e) => patch(r.id, { enabled: e.target.checked })} />
            مفعّل
          </label>
          <div className="modal-foot">
            <Button variant="outline" size="sm" onClick={() => test(r)} disabled={busy === r.id}>فحص</Button>
            {r.authScheme === 'oauth' && (
              <>
                <Button variant="outline" size="sm" onClick={() => authorize(r)} disabled={busy === r.id}>بدء التفويض</Button>
                <Button variant="outline" size="sm" onClick={() => revoke(r)} disabled={busy === r.id}>سحب التفويض</Button>
              </>
            )}
            <Button size="sm" onClick={() => save(r)} disabled={busy === r.id}>حفظ</Button>
          </div>
        </div>
      ))}
    </div>
  );
}
