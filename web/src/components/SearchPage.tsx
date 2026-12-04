// البحث في المنصة — محادثاتك ومخرجاتك وقاعدة المعرفة.
//
// لفظيٌّ بالافتراض: تُطابَق كلماتك كما كتبتَها، فلا انتظارَ نموذجٍ ولا كلفةَ
// نداء. و«بحث دلالي» خيارٌ يُطلب لا سلوكٌ يُبدَّل — من يبحث عن رقم مادةٍ
// يحفظه لا يريد تقريباً بالمعنى. والاسترجاع في المحادثة يبقى كما هو: ذاك
// استشهادٌ في إجابةٍ مولَّدة، وهذا بحثٌ مباشر.
//
// والمصادر الخارجية مجموعاتٌ على حدة بأسمائها وحالاتها، وترتيبُ العرض
// يضع موادَّ الأنظمة أولاً: شاشةُ منصّةٍ سعودية يتصدّرها النظام.
import { useEffect, useMemo, useState } from 'react';
import { api, type PlatformSearch, type ExternalGroup, type LegalLaw, type LegalSearchFilters } from '../lib/api';
import { formatDate } from '../lib/format';
import { Icon, ICON_SM } from '../lib/icons';
import { docTypeLabel } from '../lib/labels';
import { PrincipleCard } from './PrincipleView';
import { ArticleFlags, ArticleName, ArticleNotices, LawIdentity, LawTags, LegalText, groupArticleParts } from './LegalArticleView';
import { Badge } from '../naf/ui/badge';
import { Spinner } from '../naf/ui/spinner';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../naf/ui/table';
import { buttonVariants } from '../naf/ui/button';
import { SegmentedControl } from '../naf/ui/segmented-control';
import { Checkbox } from '../naf/ui/checkbox';
import { Input } from '../naf/ui/input';
import { Select } from '../naf/ui/select';

const INTERNAL_SCOPES: [string, string][] = [
  ['all', 'الكل'],
  ['chats', 'المحادثات'],
  ['outputs', 'المخرجات'],
  ['kb', 'قاعدة المعرفة'],
];

export default function SearchPage({ initial, onOpenConversation }: { initial: string; onOpenConversation: (id: string) => void }) {
  const [q, setQ] = useState(initial);
  const [scope, setScope] = useState<string>('all');
  const [semantic, setSemantic] = useState(false);
  const [result, setResult] = useState<PlatformSearch | null>(null);
  const [busy, setBusy] = useState(false);
  /* رقاقاتُ المصادر تُبنى ممّا ردّه البحث لا من قائمةٍ ثابتة: مصدرٌ يُضاف من
     لوحة الإدارة تظهر رقاقتُه بلا نشرٍ جديد، ومصدرٌ يُعطَّل تختفي. وتُحفظ بين
     الاستعلامات لأن حصرَ النطاق في مصدرٍ بعينه يُخرج البقيّةَ من الردّ. */
  const [known, setKnown] = useState<[string, string][]>([]);
  /* مرشّحات مواد الأنظمة (§6-1): النظام والنوع والباب، و«النافذة فقط»
     افتراضاً. والتصفية في طبقة الاسترجاع لا هنا — هذه تقول ما يُطلب وحده. */
  const [legal, setLegal] = useState<LegalSearchFilters>({});
  const [laws, setLaws] = useState<LegalLaw[]>([]);
  const [books, setBooks] = useState<string[]>([]);
  const kbInScope = scope === 'all' || scope === 'kb';

  useEffect(() => {
    if (!kbInScope || laws.length) return;
    api.legalLaws().then((r) => setLaws(r.laws)).catch(() => {});
  }, [kbInScope, laws.length]);

  useEffect(() => {
    setBooks([]);
    if (!legal.lawId) return;
    api.legalLawBooks(legal.lawId).then((r) => setBooks(r.books)).catch(() => {});
  }, [legal.lawId]);

  /** أنواع الأدوات المستوردة فعلاً — لا قائمةٌ مكتوبة تشيخ مع أوّل نوعٍ جديد. */
  const docTypes = useMemo(
    () => Array.from(new Set(laws.map((l) => l.doc_type).filter((t): t is string => !!t))).sort(),
    [laws]
  );
  /* نظامان باسمٍ واحد يُفرَّق بينهما في القائمة بأداتهما وتاريخهما (§7-2):
     خياران بلفظٍ واحد لا يُختار بينهما. */
  const lawOption = useMemo(() => {
    const count = new Map<string, number>();
    for (const l of laws) count.set(l.law_title || l.law_id, (count.get(l.law_title || l.law_id) ?? 0) + 1);
    return (l: LegalLaw) => {
      const title = l.law_title || l.law_id;
      if ((count.get(title) ?? 0) < 2) return title;
      const id = [[l.instrument, l.instrument_no].filter(Boolean).join(' '), l.issue_date_hijri].filter(Boolean).join(' — ');
      return `${title} — ${id || l.law_id}`;
    };
  }, [laws]);

  useEffect(() => {
    if (!q.trim()) {
      setResult(null);
      setBusy(false);
      return;
    }
    // مهلةٌ قصيرة قبل النداء: كل حرفٍ يُكتب نداءٌ، والبحث يمسح جداول.
    // و`live`: نتيجةُ كلمةٍ سابقة أبطأَ من اللاحقة لا تكتب فوقها.
    let live = true;
    const t = setTimeout(() => {
      setBusy(true);
      api
        .search(q, scope, undefined, semantic, kbInScope ? legal : {})
        .then((r) => {
          if (!live) return;
          setResult(r);
          if (r.external?.length) {
            setKnown((prev) => {
              const map = new Map(prev);
              for (const g of r.external) map.set(g.sourceId, g.sourceLabel);
              return [...map.entries()];
            });
          }
        })
        .catch(() => live && setResult(null))
        .finally(() => live && setBusy(false));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, scope, semantic, legal, kbInScope]);

  const empty =
    result &&
    !result.chats.length &&
    !result.outputs.length &&
    !result.kb.articles.length &&
    !result.kb.documents.length &&
    !(result.kb.principles ?? []).length &&
    !(result.external ?? []).some((g) => g.hits.length);

  return (
    <div className="admin-wrap">
      <div className="admin-inner">
        <h1 className="page-title">بحث</h1>

        <div className="search-page-box">
          <Input
            autoFocus
            aria-label="ابحث في محادثاتك ومخرجاتك وقاعدة المعرفة"
            placeholder="ابحث في محادثاتك ومخرجاتك وقاعدة المعرفة"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>

        {/* النطاق قائمةٌ لا رقاقات: خياراته تزيد بعدد المصادر المربوطة ولا سقف
            لها، والقاعدة أن ما زاد على خمسة خيارات Select. */}
        <Select
          aria-label="نطاق البحث"
          wrapperClassName="mb-4 sm:max-w-xs"
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        >
          {[...INTERNAL_SCOPES, ...known].map(([s, label]) => (
            <option key={s} value={s}>
              {label}
            </option>
          ))}
        </Select>

        {/* ترشيحُ مواد الأنظمة حين تكون في النطاق (§6-1). و«تشمل الملغاة» تُطلب
            ولا تُفرض: الملغاة لا يُستشهد بها، ويحتاجها الباحث القانوني لنزاعٍ
            وقع قبل إلغائها — فتظهر كلٌّ منها بوسم «ملغاة». */}
        {kbInScope ? (
          <>
            <div className="review-filters">
              <label className="import-option">
                النظام
                <Select size="sm" wrapperClassName="w-auto"
                  value={legal.lawId ?? ''}
                  onChange={(e) => setLegal({ ...legal, lawId: e.target.value || null, book: null })}
                >
                  <option value="">كل الأنظمة</option>
                  {laws.map((l) => (
                    <option key={l.law_id} value={l.law_id}>
                      {lawOption(l)}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="import-option">
                النوع
                <Select size="sm" wrapperClassName="w-auto" value={legal.docType ?? ''} onChange={(e) => setLegal({ ...legal, docType: e.target.value || null })}>
                  <option value="">كل الأنواع</option>
                  {docTypes.map((t) => (
                    <option key={t} value={t}>
                      {docTypeLabel(t)}
                    </option>
                  ))}
                </Select>
              </label>
              {/* الباب داخل نظامٍ بعينه: أبوابُ الأنظمة كلِّها معاً قائمةٌ لا تُقرأ. */}
              {legal.lawId && books.length ? (
                <label className="import-option">
                  الباب
                  <Select size="sm" wrapperClassName="w-auto" value={legal.book ?? ''} onChange={(e) => setLegal({ ...legal, book: e.target.value || null })}>
                    <option value="">كل الأبواب</option>
                    {books.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </Select>
                </label>
              ) : null}
            </div>
            <SegmentedControl
              aria-label="الأنظمة"
              size="sm"
              options={[
                { value: 'effective', label: 'النافذة فقط' },
                { value: 'all', label: 'تشمل الملغاة' },
              ]}
              value={legal.includeRepealed ? 'all' : 'effective'}
              onValueChange={(v) => setLegal({ ...legal, includeRepealed: v === 'all' })}
            />
          </>
        ) : null}

        {/* الدلاليُّ يُطلب ولا يُفرض: يمرّ بنموذج تضمين فيأخذ زمناً، ولا يفيد
            من يبحث عن رقم مادةٍ يعرفه. والاسم «دلالي» لا «ذكي» — §6. */}
        <label className="search-semantic">
          <Checkbox checked={semantic} onChange={(e) => setSemantic(e.target.checked)} />
          بحث دلالي
        </label>

        {busy ? <p className="muted-line"><Spinner /> جارٍ التحميل</p> : null}

        {empty ? <div className="empty-state">لا نتائج مطابقة لبحثك. جرّب كلمات أخرى.</div> : null}

        {result?.kb.articles.length ? (
          <>
            <div className="kb-section">قاعدة المعرفة</div>
            {/* أجزاءُ المادة المقسّمة بطاقةٌ واحدة (§5-8): طبقةُ الاسترجاع تردّها
                متتابعةً مرتّبة، والجزء مقطعٌ من مادة لا مادة. */}
            {groupArticleParts(result.kb.articles).map(([a, ...rest]) => (
              <article key={a.id} className="legal-article">
                <h4>
                  <bdi>{a.lawTitle ?? ''}</bdi>
                  <LawTags repealed={a.lawRepealed} pending={a.lawPending} from={a.lawEffectiveFrom} />
                  {/* الملحق بعنوانه لا برقمه الاصطلاحيّ (§3-12). */}
                  <Badge variant="outline"><ArticleName a={a} /></Badge>
                  <ArticleFlags a={a} />
                </h4>
                {/* نظامان باسمٍ واحد يُفرَّق بينهما بأداتهما وتاريخهما (§7-2). */}
                <LawIdentity a={a} />
                {/* التنبيه يلاحق النصّ حيث عُرض: هذه شاشةُ كل مستخدم، ونصٌّ
                    أصليّ بلا تنبيهه يُنسخ إلى مذكّرةٍ على أنه الجاري. */}
                <ArticleNotices a={a} />
                {[a, ...rest].map((part) => (
                  <LegalText key={part.id} text={part.text} />
                ))}
              </article>
            ))}
          </>
        ) : null}

        {/* المبادئ القضائية بعد الموادّ لا بينها (§5-٩ في دليل nezam): سوابقُ
            تُعين على فهم كيف قُضي، والسندُ المادة. وكلٌّ بحاله وتحذيره فوق نصّه. */}
        {result?.kb.principles?.length ? (
          <>
            <div className="kb-section">
              <Icon.principle size={ICON_SM} aria-hidden /> المبادئ القضائية
            </div>
            {result.kb.principles.map((p) => (
              <PrincipleCard key={p.id} p={p} />
            ))}
          </>
        ) : null}

        {result?.kb.documents.length ? (
          <>
            <div className="kb-section">الوثائق المرفوعة</div>
            <div className="table-scroll">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>النظام</TableHead>
                    <TableHead>التصنيف</TableHead>
                    <TableHead>الجهة</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.kb.documents.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell><bdi>{d.title}</bdi></TableCell>
                      <TableCell>{d.category ?? '—'}</TableCell>
                      <TableCell>{d.source_authority ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        ) : null}

        {/* مجموعةٌ لكلّ مصدر — ومصدرٌ لم يُجب تُقال حالُه ولا تُقرأ مجموعتُه
            الفارغة «لا نتائج»، فيظنّ القارئ أن الكتب خَلَت من مسألته وهي لم
            تُسأل أصلاً. */}
        {(result?.external ?? []).map((g: ExternalGroup) => (
          <div key={g.sourceId}>
            <div className="kb-section">
              <Icon.externalSource size={ICON_SM} aria-hidden /> {g.sourceLabel}
            </div>
            {g.status !== 'ok' ? (
              <p className="legal-notice-meta">
                {g.status === 'unconfigured' ? 'المصدر غير مربوط' : 'تعذّر الوصول إلى المصدر'}
              </p>
            ) : !g.hits.length ? (
              <p className="muted-line">لا نتائج في هذا المصدر. جرّب كلمات أخرى</p>
            ) : (
              g.hits.map((h, i) => (
                <article key={i} className="legal-article">
                  <h4>
                    <bdi>{h.title}</bdi>
                    {h.ref ? <Badge variant="outline">ص. <bdi>{h.ref}</bdi></Badge> : null}
                    {h.section === 'حاشية' ? <span className="chip-note">حاشية</span> : null}
                  </h4>
                  {h.author || h.category ? (
                    <p className="legal-notice-meta">
                      <bdi>{[h.author, h.category].filter(Boolean).join(' — ')}</bdi>
                    </p>
                  ) : null}
                  <p>{h.text}</p>
                  {h.url ? (
                    <a className={buttonVariants({ variant: 'outline', size: 'sm' })} href={h.url} target="_blank" rel="noreferrer">
                      <Icon.externalLink size={ICON_SM} aria-hidden /> المصدر في {g.sourceLabel}
                    </a>
                  ) : null}
                </article>
              ))
            )}
          </div>
        ))}

        {result?.chats.length ? (
          <>
            <div className="kb-section">المحادثات</div>
            {result.chats.map((m) => (
              <button key={m.message_id} className="search-hit" onClick={() => onOpenConversation(m.conversation_id)}>
                <span className="search-hit-title">
                  <bdi>{m.title ?? 'محادثة'}</bdi>
                  <span className="compare-label"><bdi>{formatDate(m.created_at)}</bdi></span>
                </span>
                <span className="search-hit-snippet">{m.snippet}</span>
              </button>
            ))}
          </>
        ) : null}

        {result?.outputs.length ? (
          <>
            <div className="kb-section">المخرجات</div>
            {result.outputs.map((d) => (
              <button key={d.id} className="search-hit" onClick={() => onOpenConversation(d.conversation_id)}>
                <span className="search-hit-title">
                  <bdi>{d.title ?? 'محادثة'}</bdi>
                  <span className="compare-label"><bdi>{formatDate(d.created_at)}</bdi></span>
                </span>
                <span className="search-hit-snippet">{d.snippet}</span>
              </button>
            ))}
          </>
        ) : null}
      </div>
    </div>
  );
}
