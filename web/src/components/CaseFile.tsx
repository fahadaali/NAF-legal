import { useEffect, useState } from 'react';
import { api, Folder } from '../lib/api';
import { labelFor } from '../lib/consultations';
import { formatDate, formatNumber } from '../lib/format';
import { statutoryDate } from './LegalArticleView';
import { DeadlineStatus } from './Deadlines';
import { Icon, ICON_SM } from '../lib/icons';
import { Badge } from '../naf/ui/badge';
import { Spinner } from '../naf/ui/spinner';
import { StatCard } from '../naf/ui/stat-card';
import { Table, TableBody, TableRow, TableCell } from '../naf/ui/table';
import { Button } from '../naf/ui/button';
import { Select } from '../naf/ui/select';

// ملف القضية: عرض مجمّع لكل ما يتعلق بقضية + تصدير حزمة
export default function CaseFile({ onOpenConversation }: { onOpenConversation: (id: string) => void }) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [active, setActive] = useState<string>('');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.folders().then((r) => {
      setFolders(r.folders);
      if (r.folders.length && !active) setActive(r.folders[0].id);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!active) return;
    /* قضيةٌ بُدّلت قبل أن يصل ملفُّ سابقتها: ردُّ السابقة لا يُعرض تحت اسم اللاحقة. */
    let live = true;
    setLoading(true);
    api
      .caseFile(active)
      .then((d) => live && setData(d))
      .catch(() => live && setData(null))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [active]);

  return (
    <div className="admin-wrap">
      <div className="admin-inner">
        <h1 style={{ fontSize: 'var(--text-2xl)', lineHeight: 'var(--text-2xl--line-height)', marginTop: 0 }}>ملف القضية</h1>

        {folders.length === 0 ? (
          <div className="empty-state">لا قضايا بعد. أنشئ قضية من «قضية جديدة» في الشريط الجانبي، واربط بها محادثاتك.</div>
        ) : (
          <>
            <div className="user-add-row">
              <Select
                aria-label="القضية"
                wrapperClassName="w-auto min-w-64"
                value={active}
                onChange={(e) => setActive(e.target.value)}
              >
                {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </Select>
              {active && (
                <a href={api.caseExportUrl(active)} download>
                  <Button size="sm"><Icon.export size={ICON_SM} aria-hidden /> تصدير حزمة القضية (ZIP)</Button>
                </a>
              )}
            </div>

            {loading ? (
              <div className="empty-state"><Spinner label="جارٍ التحميل" /></div>
            ) : !data ? (
              <div className="empty-state">تعذّر تحميل القضية. أعد المحاولة بعد قليل.</div>
            ) : (
              <>
                <div className="stat-row" style={{ marginTop: 'var(--space-4)' }}>
                  <StatCard featured label="محادثة" value={formatNumber(data.conversations.length)} />
                  <StatCard label="مسودّة" value={formatNumber(data.drafts.length)} />
                  <StatCard label="مرفق" value={formatNumber(data.attachments.length)} />
                </div>

                <div className="section-title">المواعيد النظامية</div>
                {data.deadlines.length === 0 ? (
                  <div className="empty-state" style={{ padding: 'var(--space-5)' }}>لا مواعيد مرتبطة بهذه القضية. أضف أول موعد.</div>
                ) : (
                  <div className="table-scroll">
                    <Table>
                      <TableBody>
                        {data.deadlines.map((d: any) => (
                          <TableRow key={d.id}>
                            <TableCell style={{ fontWeight: 600 }}>{d.title}</TableCell>
                            <TableCell>{d.kind ?? '—'}</TableCell>
                            <TableCell className="whitespace-nowrap"><bdi>{statutoryDate(d.due_date)}</bdi></TableCell>
                            <TableCell><DeadlineStatus status={d.status} dueDate={d.due_date} /></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                <div className="section-title">المحادثات</div>
                {data.conversations.length === 0 ? (
                  <div className="empty-state" style={{ padding: 'var(--space-5)' }}>لا محادثات مرتبطة بهذه القضية. اربط أول محادثة من الشريط الجانبي.</div>
                ) : (
                  <div className="table-scroll">
                    <Table>
                      <TableBody>
                        {data.conversations.map((cv: any) => (
                          <TableRow key={cv.id}>
                            <TableCell style={{ fontWeight: 600 }}>{cv.title}</TableCell>
                            <TableCell>{labelFor(cv.consultation_type)}</TableCell>
                            <TableCell><bdi>{formatDate(cv.updated_at)}</bdi></TableCell>
                            <TableCell><Button variant="outline" size="sm" onClick={() => onOpenConversation(cv.id)}>فتح</Button></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                <div className="section-title">المسوّدات</div>
                {data.drafts.length === 0 ? (
                  <div className="empty-state" style={{ padding: 'var(--space-5)' }}>لا مسوّدات في هذه القضية بعد. ابدأ بإنشاء أول مسودّة.</div>
                ) : (
                  <div className="table-scroll">
                    <Table>
                      <TableBody>
                        {data.drafts.map((d: any) => (
                          <TableRow key={d.id}>
                            <TableCell>{labelFor(d.consultation_type)}</TableCell>
                            <TableCell style={{ fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)', color: 'var(--muted-foreground)' }}>{d.excerpt}…</TableCell>
                            <TableCell>{d.approved_at ? <Badge variant="success"><Icon.approved size={ICON_SM} aria-hidden /> معتمدة</Badge> : <Badge variant="default"><Icon.draft size={ICON_SM} aria-hidden /> مسودة</Badge>}</TableCell>
                            <TableCell><a href={api.exportUrl(d.id, 'docx')} download><Button variant="outline" size="sm">Word</Button></a></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                <div className="section-title">المرفقات</div>
                {data.attachments.length === 0 ? (
                  <div className="empty-state" style={{ padding: 'var(--space-5)' }}>لا مرفقات في هذا الملف. أضف أول مرفق.</div>
                ) : (
                  <div className="table-scroll">
                    <Table>
                      <TableBody>
                        {data.attachments.map((a: any) => (
                          <TableRow key={a.id}>
                            <TableCell><Icon.attachment size={ICON_SM} aria-hidden /> <bdi>{a.filename}</bdi></TableCell>
                            <TableCell>{Math.round((a.size ?? 0) / 1024)} كيلوبايت</TableCell>
                            <TableCell><bdi>{formatDate(a.created_at)}</bdi></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
