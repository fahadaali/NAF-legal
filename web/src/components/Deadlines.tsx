import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { Icon, ICON_SM } from '../lib/icons';
import { formatNumber } from '../lib/format';
import { statutoryDate } from './LegalArticleView';
import { Badge } from '../naf/ui/badge';
import { useConfirm } from './ConfirmDialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../naf/ui/tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../naf/ui/table';
import { Button } from '../naf/ui/button';

// لوحة المواعيد النظامية: إضافة · متابعة · إنجاز
/* «اليوم» بتوقيت الرياض لا بتوقيت غرينتش.
   `toISOString` يعطي تاريخ غرينتش، فبين منتصف الليل والثالثة فجراً بتوقيت
   الرياض كان اليوم السابق — فيظهر للمحامي يومٌ زائد على ميعادٍ نظاميّ.
   وهذا حسابٌ لا عرض: `en-CA` يعطي YYYY-MM-DD كتاريخ الاستحقاق المخزَّن. */
function daysLeft(due: string): number {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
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
    return <Badge variant="destructive"><Icon.deadlineOverdue size={ICON_SM} aria-hidden /> فات بـ <bdi>{formatNumber(Math.abs(left))}</bdi> يوم</Badge>;
  }
  if (left === 0) {
    return <Badge variant="warning"><Icon.deadlineUpcoming size={ICON_SM} aria-hidden /> يستحق اليوم</Badge>;
  }
  return (
    <Badge variant={left <= 3 ? 'warning' : 'default'}>
      <Icon.deadlineUpcoming size={ICON_SM} aria-hidden /> بعد <bdi>{formatNumber(left)}</bdi> يوم
    </Badge>
  );
}

export default function Deadlines() {
  const [confirmAction, confirmDialog] = useConfirm();
  const [items, setItems] = useState<any[]>([]);
  const [status, setStatus] = useState('open');
  const [form, setForm] = useState({ title: '', kind: 'اعتراض', base_date: '', days: '', due_date: '', notes: '' });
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
    if (!form.title.trim()) return alert('أدخل عنوان الموعد');
    if (!form.due_date && !(form.base_date && form.days)) {
      return alert('أدخل تاريخ الاستحقاق، أو تاريخ التبليغ مع عدد الأيام');
    }
    setBusy(true);
    try {
      await api.createDeadline(form);
      setForm({ title: '', kind: 'اعتراض', base_date: '', days: '', due_date: '', notes: '' });
      load();
    } catch (e: any) {
      alert(e.message ?? 'تعذّر الحفظ. أعد المحاولة بعد قليل.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-wrap">
      {confirmDialog}
      <div className="admin-inner">
        <h1 style={{ fontSize: 'var(--text-2xl)', lineHeight: 'var(--text-2xl--line-height)', marginTop: 0 }}>المواعيد النظامية</h1>
        <p className="source-note">
          تُحفظ المواعيد بالتقويمين الميلادي والهجري (أم القرى)، ويُنبّهك النظام تلقائياً قبل <bdi>{formatNumber(7)}</bdi> أيام و<bdi>{formatNumber(3)}</bdi> أيام ويوم واحد من الاستحقاق، وعند فوات الميعاد.
        </p>

        <div className="section-title">إضافة موعد</div>
        <div className="user-add-row">
          <input placeholder="العنوان (مثال: اعتراض على الحكم رقم…)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} style={{ minWidth: 260 }} />
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            {['اعتراض', 'استئناف', 'جلسة', 'تسليم مذكرة', 'أخرى'].map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <input placeholder="تاريخ التبليغ (هجري/ميلادي)" value={form.base_date} onChange={(e) => setForm({ ...form, base_date: e.target.value })} />
          <input placeholder="عدد الأيام" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} style={{ minWidth: 110 }} />
          <span style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>أو</span>
          <input placeholder="تاريخ الاستحقاق مباشرة" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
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
                        <Button variant="outline" size="sm" onClick={async () => { if (await confirmAction({ title: 'حذف الموعد', action: 'حذف' })) api.deleteDeadline(d.id).then(load); }}>حذف</Button>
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
