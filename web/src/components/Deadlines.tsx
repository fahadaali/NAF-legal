import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { Icon, ICON_SM } from '../lib/icons';
import { COUNT_FORMS, formatCount, formatDate, formatNumber } from '../lib/format';
import { statutoryDate } from './LegalArticleView';
import { Badge } from '../naf/ui/badge';
import { confirmDialog } from '../naf/ui/dialogs';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../naf/ui/tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../naf/ui/table';
import { Button } from '../naf/ui/button';
import { Input } from '../naf/ui/input';
import { Select } from '../naf/ui/select';
import { useNotice } from '../naf/ui/notice';
import { FieldMessage } from '../naf/ui/field';

// لوحة المواعيد النظامية: إضافة · متابعة · إنجاز
/* «اليوم» بتوقيت الرياض لا بتوقيت غرينتش.
   `toISOString` يعطي تاريخ غرينتش، فبين منتصف الليل والثالثة فجراً بتوقيت
   الرياض كان اليوم السابق — فيظهر للمحامي يومٌ زائد على ميعادٍ نظاميّ.
   والتاريخ من naf-format (مضبوط على الرياض) بصيغة YYYY-MM-DD كتاريخ
   الاستحقاق المخزَّن — لا `Intl` في المكوّن (§8). */
function daysLeft(due: string): number {
  const today = formatDate(new Date()).replace(/\//g, '-');
  return Math.round((Date.parse(due + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
}

/**
 * حال الموعد النظامي — naf-terms.md «حالات مستشار ناف» وnaf-icons.md
 * «المواعيد والمسوّدات والاستيراد ورصد الأنظمة» (fahadaali/naf-ui#79).
 * لفظٌ واحد في جدول المواعيد وفي ملف القضية. ولا شارة «مفتوح» ولا «—»:
 * الموعد المفتوح يقول حاله بما بقي له، والمغلق «منجز».
 * التحذير في الأيام الثلاثة الأخيرة وحدها، والمحايد قبلها.
 */
export function DeadlineStatus({ status, dueDate }: { status: string; dueDate: string }) {
  if (status !== 'open') {
    return <Badge variant="success"><Icon.done size={ICON_SM} aria-hidden /> منجز</Badge>;
  }
  const left = daysLeft(dueDate);
  if (left < 0) {
    return <Badge variant="destructive"><Icon.deadlineOverdue size={ICON_SM} aria-hidden /> مضى {formatCount(Math.abs(left), COUNT_FORMS.day)}</Badge>;
  }
  if (left === 0) {
    return <Badge variant="warning"><Icon.deadlineUpcoming size={ICON_SM} aria-hidden /> يستحق اليوم</Badge>;
  }
  return (
    <Badge variant={left <= 3 ? 'warning' : 'default'}>
      <Icon.deadlineUpcoming size={ICON_SM} aria-hidden /> بقي {formatCount(left, COUNT_FORMS.day)}
    </Badge>
  );
}

export default function Deadlines() {
  const notice = useNotice();
  const [items, setItems] = useState<any[]>([]);
  const [status, setStatus] = useState('open');
  const [form, setForm] = useState({ title: '', kind: 'اعتراض', base_date: '', days: '', due_date: '', notes: '' });
  const [missing, setMissing] = useState({ title: false, due: false });
  const [busy, setBusy] = useState(false);

  /* رمزُ آخر طلب — ردٌّ لحالةٍ سابقة (مفتوحة ثم «الكل») لا يكتب فوق الأحدث. */
  const loadToken = useRef(0);
  const load = () => {
    const token = ++loadToken.current;
    return api
      .deadlinesList(status)
      .then((r) => token === loadToken.current && setItems(r.deadlines))
      .catch(() => {});
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const add = async () => {
    /* الحقل الناقص رسالةٌ تحت الحقل نفسه لا نافذة (naf-terms §٤). */
    const missing = { title: !form.title.trim(), due: !form.due_date && !(form.base_date && form.days) };
    setMissing(missing);
    if (missing.title || missing.due) return;
    setBusy(true);
    try {
      await api.createDeadline(form);
      setForm({ title: '', kind: 'اعتراض', base_date: '', days: '', due_date: '', notes: '' });
      load();
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر الحفظ. أعد المحاولة بعد قليل.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-wrap">
      {notice.view}
      <div className="admin-inner">
        <h1 style={{ fontSize: 'var(--text-2xl)', lineHeight: 'var(--text-2xl--line-height)', marginTop: 0 }}>المواعيد النظامية</h1>
        <p className="source-note">
          تُحفظ المواعيد بالتقويمين الميلادي والهجري (أم القرى)، ويُنبّهك النظام تلقائياً قبل <bdi>{formatNumber(7)}</bdi> أيام و<bdi>{formatNumber(3)}</bdi> أيام ويوم واحد من الاستحقاق، وعند فوات الميعاد.
        </p>

        <div className="section-title">إضافة موعد</div>
        <div className="user-add-row">
          {/* صفٌّ مضغوط بجوار زرٍّ sm: الحقول بمقاسه. والاسم المقروء هو النائب
              نفسه، فلا عنوان مرئيّ فوق كل حقل في الصفّ. */}
          <div className="flex flex-col gap-1">
            <Input size="sm" className="w-auto min-w-64" aria-label="العنوان (مثال: اعتراض على الحكم رقم…)" placeholder="العنوان (مثال: اعتراض على الحكم رقم…)" aria-invalid={missing.title || undefined} aria-describedby={missing.title ? 'deadline-title-msg' : undefined} value={form.title} onChange={(e) => { setForm({ ...form, title: e.target.value }); setMissing((m) => ({ ...m, title: false })); }} />
            {missing.title ? <FieldMessage id="deadline-title-msg" tone="error">هذا الحقل مطلوب</FieldMessage> : null}
          </div>
          <Select size="sm" wrapperClassName="w-auto" aria-label="النوع" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            {['اعتراض', 'استئناف', 'جلسة', 'تسليم مذكرة', 'أخرى'].map((k) => <option key={k} value={k}>{k}</option>)}
          </Select>
          <Input size="sm" className="w-auto" aria-label="تاريخ التبليغ (هجري/ميلادي)" placeholder="تاريخ التبليغ (هجري/ميلادي)" value={form.base_date} onChange={(e) => setForm({ ...form, base_date: e.target.value })} />
          <Input size="sm" className="w-auto min-w-28" aria-label="عدد الأيام" placeholder="عدد الأيام" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} />
          <span className="text-sm text-muted-foreground">أو</span>
          <div className="flex flex-col gap-1">
            <Input size="sm" className="w-auto" aria-label="تاريخ الاستحقاق مباشرة" placeholder="تاريخ الاستحقاق مباشرة" aria-invalid={missing.due || undefined} aria-describedby={missing.due ? 'deadline-due-msg' : undefined} value={form.due_date} onChange={(e) => { setForm({ ...form, due_date: e.target.value }); setMissing((m) => ({ ...m, due: false })); }} />
            {missing.due ? <FieldMessage id="deadline-due-msg" tone="error">أدخل تاريخ الاستحقاق، أو تاريخ التبليغ مع عدد الأيام</FieldMessage> : null}
          </div>
          <Button size="sm" type="button" onClick={add} disabled={busy}>
            {busy ? '…' : <><Icon.add size={ICON_SM} aria-hidden /> إضافة</>}
          </Button>
        </div>

        <Tabs value={status} onValueChange={setStatus} className="mt-4">
          <TabsList>
            {[['open', 'المفتوحة'], ['done', 'المنجزة'], ['all', 'الكل']].map(([v, l]) => (
              <TabsTrigger key={v} value={v}>{l}</TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value={status}>

        {items.length === 0 ? (
          <div className="empty-state">لم تُضِف أي موعد بعد. ابدأ بإضافة أول موعد.</div>
        ) : (
          <div className="table-scroll">
            <Table>
              <TableHeader>
                <TableRow><TableHead>العنوان</TableHead><TableHead>النوع</TableHead><TableHead>الاستحقاق</TableHead><TableHead>المتبقّي</TableHead><TableHead>القضية</TableHead><TableHead></TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {items.map((d) => {
                  return (
                    <TableRow key={d.id}>
                      <TableCell style={{ fontWeight: 600 }}>{d.title}</TableCell>
                      <TableCell>{d.kind ?? '—'}</TableCell>
                      {/* تاريخ قضائي: ميلاديّ يتبعه الهجريّ بين قوسين، من naf-format (CLAUDE.md §8). والهجريّ
                          يُحسب بأم القرى من الميلاديّ نفسه كما يحسبه الخادم في due_hijri. */}
                      <TableCell className="whitespace-nowrap"><bdi>{statutoryDate(d.due_date)}</bdi></TableCell>
                      <TableCell>
                        <DeadlineStatus status={d.status} dueDate={d.due_date} />
                      </TableCell>
                      <TableCell>{d.folder_name ?? '—'}</TableCell>
                      <TableCell style={{ whiteSpace: 'nowrap' }}>
                        {d.status === 'open' && (
                          <Button variant="outline" size="sm" onClick={() => api.setDeadlineStatus(d.id, 'done').then(load)}>إنجاز</Button>
                        )}{' '}
                        <Button variant="outline" size="sm" onClick={async () => { if (await confirmDialog({ title: 'حذف الموعد', confirmLabel: 'حذف', destructive: true })) api.deleteDeadline(d.id).then(load); }}>حذف</Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
