import { useEffect, useState } from 'react';
import { api, RegulationRequest, RegulationRequestStatus } from '../lib/api';
import { formatDate } from '../lib/format';
import RegulationRequestModal from './RegulationRequestModal';
import { Icon, ICON_SM, ICON_LG } from '../lib/icons';
import { Badge } from '../naf/ui/badge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../naf/ui/table';

// شارة حالة الطلب: لون + أيقونة + نص — لا لون وحده (CLAUDE.md §6)
export function RequestStatusPill({ status }: { status: RegulationRequestStatus }) {
  if (status === 'approved')
    return (
      <Badge variant="success">
        <Icon.approved size={ICON_SM} aria-hidden /> معتمد
      </Badge>
    );
  if (status === 'rejected')
    return (
      <Badge variant="destructive">
        <Icon.rejected size={ICON_SM} aria-hidden /> مرفوض
      </Badge>
    );
  return (
    <Badge variant="warning">
      <Icon.pendingReview size={ICON_SM} aria-hidden /> بانتظار المراجعة
    </Badge>
  );
}

// صفحة الدعم: طلبات المستخدم إلى مسؤول النظام
export default function Support() {
  const [requests, setRequests] = useState<RegulationRequest[]>([]);
  const [asking, setAsking] = useState(false);

  const load = () => api.regulationRequests().then((r) => setRequests(r.requests)).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="admin-wrap">
      <div className="admin-inner">
        <h1 style={{ fontSize: 'var(--text-2xl)', lineHeight: 'var(--text-2xl--line-height)', marginTop: 0 }}>الدعم</h1>

        <div className="cards">
          <button className="card" onClick={() => setAsking(true)}>
            <div className="card-icon">
              <Icon.support size={ICON_LG} aria-hidden />
            </div>
            <div className="card-title">طلب إضافة نظام</div>
            <div className="card-desc">
              نظام أو لائحة تحتاجها في عملك وغير موجودة في قاعدة المعرفة. يصل الطلب إلى مسؤول النظام.
            </div>
          </button>
        </div>

        <div className="section-title">طلباتي</div>
        {requests.length === 0 ? (
          <div className="empty-state">لم ترفع أي طلب بعد. ابدأ بطلب إضافة أول نظام.</div>
        ) : (
          <div className="table-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>النظام</TableHead>
                <TableHead>اللائحة التنفيذية</TableHead>
                <TableHead>الحالة</TableHead>
                <TableHead>ملاحظة مسؤول النظام</TableHead>
                <TableHead>تاريخ الطلب</TableHead>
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
                  <TableCell>
                    <RequestStatusPill status={r.status} />
                  </TableCell>
                  <TableCell style={{ color: 'var(--muted-foreground)' }}>{r.admin_note ?? '—'}</TableCell>
                  <TableCell>
                    <bdi>{formatDate(r.created_at)}</bdi>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
        )}
      </div>

      {asking && (
        <RegulationRequestModal
          source="support"
          onClose={() => setAsking(false)}
          onDone={load}
        />
      )}
    </div>
  );
}
