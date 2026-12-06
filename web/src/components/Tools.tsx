import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { renderMarkdown } from '../lib/markdown';
import { formatDate } from '../lib/format';
import { Icon, ICON_SM } from '../lib/icons';
import { extractPdfText, readableLocally } from '../lib/extractText';
import PeerReviewStatus from './PeerReviewStatus';
import { confirmDialog } from '../naf/ui/dialogs';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../naf/ui/tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../naf/ui/table';
import { Button } from '../naf/ui/button';
import { Field, Label, FieldMessage } from '../naf/ui/field';
import { Input } from '../naf/ui/input';
import { Textarea } from '../naf/ui/textarea';
import { useNotice } from '../naf/ui/notice';

// أدوات قانونية مستقلّة: مقارنة نسختين + حاسبة المواعيد
export default function Tools() {
  const [tab, setTab] = useState<'compare' | 'deadlines' | 'shares'>('compare');
  return (
    <div className="admin-wrap">
      <div className="admin-inner">
        <h1 style={{ fontSize: 'var(--text-2xl)', lineHeight: 'var(--text-2xl--line-height)', marginTop: 0 }}>أدوات قانونية</h1>
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="gap-6">
          <TabsList>
            <TabsTrigger value="compare">مقارنة نسختين</TabsTrigger>
            <TabsTrigger value="deadlines">حاسبة المواعيد</TabsTrigger>
            <TabsTrigger value="shares">مشاركاتي للمراجعة</TabsTrigger>
          </TabsList>
          <TabsContent value={tab}>
            {tab === 'compare' && <Compare />}
            {tab === 'deadlines' && <Deadlines />}
            {tab === 'shares' && <Shares />}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function Shares() {
  const notice = useNotice();
  const [shares, setShares] = useState<any[]>([]);
  const load = () => api.listShares().then((r) => setShares(r.shares)).catch(() => {});
  useEffect(() => { load(); }, []);

  const copyLink = (token: string) => {
    navigator.clipboard.writeText(`${location.origin}/review/${token}`).catch(() => {});
    // «زميل له حساب» لا «مراجِع» مجرَّداً: مسار المراجعة خلف الدخول الموحّد،
    // فمن لا حساب له يبلغ صفحة الرفض. والرسالة تقول ذلك قبل أن يُرسَل الرابط.
    notice.show('تم نسخ رابط المراجعة. يفتحه زميلٌ له حساب في المنصة', 'success');
  };
  const del = async (id: string) => {
    if (!(await confirmDialog({ title: 'حذف رابط المشاركة', confirmLabel: 'حذف', destructive: true }))) return;
    await api.deleteShare(id);
    load();
  };

  if (shares.length === 0) return <div className="empty-state">لم تُنشئ أي رابط مراجعة بعد. ابدأ من «<Icon.share size={ICON_SM} aria-hidden /> مشاركة للمراجعة» أسفل أي مسودة</div>;
  return (
    <div className="table-scroll">
      {notice.view}
      <Table>
        <TableHeader>
          <TableRow><TableHead>المحادثة</TableHead><TableHead>المراجِع</TableHead><TableHead>الحالة</TableHead><TableHead>التعليقات</TableHead><TableHead>التاريخ</TableHead><TableHead></TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {shares.map((s) => (
            <TableRow key={s.id}>
              <TableCell style={{ fontWeight: 600 }}>{s.title}</TableCell>
              <TableCell>{s.reviewer_label ?? '—'}</TableCell>
              <TableCell>
                <PeerReviewStatus status={s.status} />
              </TableCell>
              <TableCell>{s.comment_count}</TableCell>
              <TableCell><bdi>{formatDate(s.updated_at)}</bdi></TableCell>
              <TableCell style={{ whiteSpace: 'nowrap' }}>
                <Button variant="outline" size="sm" onClick={() => copyLink(s.token)}>نسخ الرابط</Button>{' '}
                <Button variant="outline" size="sm" onClick={() => del(s.id)}>حذف</Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Compare() {
  const notice = useNotice();
  const [ta, setTa] = useState('');
  const [tb, setTb] = useState('');
  // بعد أوّل محاولةٍ تظهر رسالة الحقل الفارغ، وتذهب حين يُملأ — كتابةً أو برفع ملف.
  const [tried, setTried] = useState(false);
  const missingA = tried && !ta.trim();
  const missingB = tried && !tb.trim();
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const fa = useRef<HTMLInputElement>(null);
  const fb = useRef<HTMLInputElement>(null);

  /**
   * يقرأ الملف ويضع نصّه في الصندوق.
   *
   * **وكان يضع نصّاً نائباً مكانه.** الشرط كان `text/` أو `.txt`، وما عداه
   * يُكتب في الصندوق `[سيُقرأ الملف: … عند المقارنة]` اعتماداً على استخراجٍ
   * خادميّ — ولا استخراج يقع: `api.compare` ترسل الصندوقين نصّاً في JSON.
   * فكان كلود يقارن جملة النائب بجملة النائب ويكتب تقريراً عن الفروق.
   * ومخرَجٌ واثقٌ عن مستندٍ لم يُقرأ أخطرُ من رسالة خطأ.
   *
   * و`.md` يقع في ذلك الفرع بعينه: المتصفّحات تعطيه `type` فارغاً غالباً،
   * وهو مسموحٌ في `accept` صراحةً.
   *
   * والقراءة الآن كما في صندوق المحادثة: النصُّ نصّاً، وPDF بـMuPDF في
   * المتصفّح بلا كلفة نموذج. وما لا يُقرأ هنا يُقال صراحةً ولا يُدَّعى.
   */
  const readFile = async (f: File, set: (s: string) => void) => {
    setBusy(true);
    try {
      if (f.type.startsWith('text/') || /\.(txt|md)$/i.test(f.name)) {
        set(await f.text());
        return;
      }
      if (readableLocally(f)) {
        const text = await extractPdfText(f);
        if (text?.trim()) {
          set(text);
          return;
        }
        notice.show('تعذّر استخراج نصّ من هذا الملف. الصق النصّ في الصندوق', 'error');
        return;
      }
      notice.show('يُقبل هنا النصّ و Markdown و PDF. لغيرها الصق النصّ في الصندوق', 'error');
    } catch {
      notice.show('تعذّر قراءة الملف. الصق النصّ في الصندوق', 'error');
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    /* الحقل الناقص رسالةٌ تحت الحقل نفسه لا نافذة (naf-terms §٤). */
    setTried(true);
    if (!ta.trim() || !tb.trim()) return;
    setBusy(true);
    setResult('');
    try {
      const r = await api.compare(ta, tb);
      setResult(r.result);
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّرت المقارنة. أعد المحاولة بعد قليل', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {notice.view}
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>الصق نصّ النسختين، أو ارفع ملفّ نصّ أو Markdown أو PDF، لإبراز الفروق وأثرها القانوني.</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)' }}>
        <div>
          <Field className="mb-4">
            <Label htmlFor="cmp-ta">النسخة (أ)</Label>
            <Textarea id="cmp-ta" className="min-h-48 resize-y" value={ta} onChange={(e) => setTa(e.target.value)} placeholder="النسخة الأولى…" aria-invalid={missingA || undefined} aria-describedby={missingA ? 'cmp-ta-msg' : undefined} />
            {missingA ? <FieldMessage id="cmp-ta-msg" tone="error">هذا الحقل مطلوب</FieldMessage> : null}
          </Field>
          <input ref={fa} type="file" hidden accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0], setTa)} />
          <Button variant="outline" size="sm" onClick={() => fa.current?.click()}><Icon.upload size={ICON_SM} aria-hidden /> رفع ملف</Button>
        </div>
        <div>
          <Field className="mb-4">
            <Label htmlFor="cmp-tb">النسخة (ب)</Label>
            <Textarea id="cmp-tb" className="min-h-48 resize-y" value={tb} onChange={(e) => setTb(e.target.value)} placeholder="النسخة الثانية…" aria-invalid={missingB || undefined} aria-describedby={missingB ? 'cmp-tb-msg' : undefined} />
            {missingB ? <FieldMessage id="cmp-tb-msg" tone="error">هذا الحقل مطلوب</FieldMessage> : null}
          </Field>
          <input ref={fb} type="file" hidden accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0], setTb)} />
          <Button variant="outline" size="sm" onClick={() => fb.current?.click()}><Icon.upload size={ICON_SM} aria-hidden /> رفع ملف</Button>
        </div>
      </div>
      <Button size="lg" className="mt-4" onClick={run} disabled={busy}>
        {busy ? 'جارٍ المقارنة' : 'مقارنة النسختين'}
      </Button>
      {result && <div className="msg-content" style={{ marginTop: 'var(--space-4)' }} dangerouslySetInnerHTML={{ __html: renderMarkdown(result) }} />}
    </div>
  );
}

function Deadlines() {
  const notice = useNotice();
  const [form, setForm] = useState({ judgment_type: '', notification_date: '', court: '', notes: '' });
  const [tried, setTried] = useState(false);
  const missingDate = tried && !form.notification_date;
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setTried(true);
    if (!form.notification_date) return;
    setBusy(true);
    setResult('');
    try {
      const r = await api.deadlines(form);
      setResult(r.result);
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر حساب المواعيد. أعد المحاولة بعد قليل', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 'var(--page-narrow)' }}>
      {notice.view}
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>احسب مواعيد الاعتراض/الاستئناف النظامية بناءً على تاريخ التبليغ.</p>
      <Field className="mb-4">
        <Label htmlFor="dl-judgment_type">نوع الحكم/القرار</Label>
        <Input id="dl-judgment_type" value={form.judgment_type} onChange={(e) => setForm({ ...form, judgment_type: e.target.value })} placeholder="مثال: حكم ابتدائي في دعوى عمّالية" />
      </Field>
      <Field className="mb-4">
        <Label htmlFor="dl-court">الجهة/المحكمة</Label>
        <Input id="dl-court" value={form.court} onChange={(e) => setForm({ ...form, court: e.target.value })} placeholder="مثال: المحكمة العمّالية" />
      </Field>
      <Field className="mb-4">
        <Label htmlFor="dl-notification_date">تاريخ التبليغ</Label>
        <Input id="dl-notification_date" value={form.notification_date} onChange={(e) => setForm({ ...form, notification_date: e.target.value })} placeholder="مثال: 1447/01/15هـ أو 2025-07-10" aria-invalid={missingDate || undefined} aria-describedby={missingDate ? 'dl-notification_date-msg' : undefined} />
        {missingDate ? <FieldMessage id="dl-notification_date-msg" tone="error">هذا الحقل مطلوب</FieldMessage> : null}
      </Field>
      <Field className="mb-4">
        <Label htmlFor="dl-notes">ملاحظات (اختياري)</Label>
        <Input id="dl-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
      </Field>
      <Button size="lg" onClick={run} disabled={busy}>
        {busy ? 'جارٍ الحساب' : 'حساب المواعيد'}
      </Button>
      {result && <div className="msg-content" style={{ marginTop: 'var(--space-4)' }} dangerouslySetInnerHTML={{ __html: renderMarkdown(result) }} />}
    </div>
  );
}
