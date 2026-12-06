/* ============================================================
   أدوات الذكاء الاصطناعي — قسم العضو، وتبويبُ لوحة الإدارة.

   العضو يربط أداته (Claude، ChatGPT…) برابط الربط، فتبحث في أنظمة المنصة
   وتحفظ إجاباتها في محادثاته. وهنا يجد الرابط، ويرى أدواته، ويلغي ربطها.
   والمسؤول يضيف الضيوف ويرى كلَّ ربطٍ ويلغيه.

   كل نصٍّ هنا من naf-terms.md §١٥، وكل أيقونة من naf-icons.md عبر خريطة
   lib/icons: `aiTool` (Plug) للأداة، و`guest` (UserRound) للضيف، و
   `connected`/`disconnected` لحالها — الحالتان المسجّلتان وحدهما.
   ============================================================ */

import { useEffect, useState } from 'react';
import { api, McpConnection, McpGuest } from '../lib/api';
import { formatDate } from '../lib/format';
import { Icon, ICON_SM, ICON_MD } from '../lib/icons';
import ErrorBox from './ErrorBox';
import { Badge } from '../naf/ui/badge';
import { Spinner } from '../naf/ui/spinner';
import { Dialog, DialogContent, DialogTitle } from '../naf/ui/dialog';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../naf/ui/table';
import { Button } from '../naf/ui/button';
import { Field, Label } from '../naf/ui/field';
import { Input } from '../naf/ui/input';

/** «مربوط» أو «غير مربوط» — أيقونة ونصّ، لا لونٌ وحده (§6). */
function StatusPill({ status }: { status: 'connected' | 'not_connected' }) {
  return status === 'connected' ? (
    <Badge variant="success">
      <Icon.connected size={ICON_SM} aria-hidden /> مربوط
    </Badge>
  ) : (
    <Badge variant="default">
      <Icon.disconnected size={ICON_SM} aria-hidden /> غير مربوط
    </Badge>
  );
}

/** اسمُ الأداة بيانات لا مصطلح — كما أعلنته عن نفسها، معزولاً. */
function ToolName({ name }: { name: string | null }) {
  return (
    <span className="mcp-tool-name">
      <Icon.aiTool size={ICON_SM} aria-hidden />
      {name ? <bdi>{name}</bdi> : 'أداة مربوطة'}
    </span>
  );
}

const dateCell = (v: number | null) => (v ? <bdi>{formatDate(v)}</bdi> : '—');

/** رابط الربط مع زرّ نسخه — «نسخ الرابط» ثم «تم النسخ» (§١ و§١٥). */
function ConnectUrl() {
  const url = `${window.location.origin}/mcp`;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* الحافظة محجوبة: الرابط ظاهرٌ في الحقل ويُحدَّد باليد. */
    }
  };
  return (
    <div className="mcp-url">
      <Label htmlFor="mcp-url" className="mb-2 block">
        رابط الربط
      </Label>
      <div className="mcp-url-row">
        <Input
          id="mcp-url"
          className="min-w-0 grow basis-64"
          value={url}
          readOnly
          dir="ltr"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button size="sm" onClick={copy}>
          <Icon.copy size={ICON_SM} aria-hidden /> {copied ? 'تم النسخ' : 'نسخ الرابط'}
        </Button>
      </div>
      <span className="sr-only" role="status">
        {copied ? 'تم النسخ' : ''}
      </span>
    </div>
  );
}

/** قسم العضو: الرابط، وأدواته المربوطة، وإلغاء ربطها. */
export function AiToolsMember() {
  const [rows, setRows] = useState<McpConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = () => {
    /* الدوّار للتحميل الأول وحده (الحالة تبدأ به): إعادةُ الجلب بعد فعلٍ تجري بهدوء،
       فلا يختفي الجدول خلف دوّارٍ ولا يضيع موضعُ التمرير بعد كل تغيير. */
    api
      .mcpConnections()
      .then((r) => setRows(r.connections))
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const revoke = async (id: string) => {
    setError('');
    setStatus('');
    setBusy(id);
    try {
      await api.mcpRevoke(id);
      setStatus('تم إلغاء الربط');
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="admin-wrap">
      <div className="admin-inner">
        <h1 className="admin-title">أدوات الذكاء الاصطناعي</h1>
        <p className="mcp-lead">
          انسخ رابط الربط والصقه في أداة الذكاء الاصطناعي التي تستعملها — في خانة الموصّلات المخصّصة أو خوادم{' '}
          <bdi>MCP</bdi> — لتبحث في أنظمة المنصة وتحفظ إجاباتها في محادثاتك.
        </p>
        <ConnectUrl />

        <ErrorBox message={error} className="mb-4" />
        {status && (
          <p className="mcp-status" role="status">
            <Icon.approved size={ICON_SM} aria-hidden /> {status}
          </p>
        )}

        {loading ? (
          <div className="center-load">
            <Spinner label="جارٍ التحميل" />
          </div>
        ) : rows.length === 0 ? (
          <div className="empty-state">لم تربط أداةً بعد. انسخ رابط الربط والصقه في أداتك لتبدأ.</div>
        ) : (
          <div className="table-scroll">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الأداة</TableHead>
                  <TableHead>تاريخ الربط</TableHead>
                  <TableHead>آخر نشاط</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <ToolName name={r.client_name} />
                    </TableCell>
                    <TableCell>{dateCell(r.created_at)}</TableCell>
                    <TableCell>{dateCell(r.last_used_at)}</TableCell>
                    <TableCell>
                      <StatusPill status={r.status} />
                    </TableCell>
                    <TableCell>
                      {r.status === 'connected' && (
                        <Button variant="outline" size="sm" disabled={busy === r.id} onClick={() => revoke(r.id)}>
                          إلغاء الربط
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}

/** تأكيدُ حذف الضيف — يسمّي الأثر: كلُّ ربطٍ له يُلغى فوراً (§١٥). */
function RemoveGuestModal({ guest, onCancel, onConfirm }: { guest: McpGuest; onCancel: () => void; onConfirm: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent className="modal-card intake max-w-dialog-default gap-0 p-0" aria-describedby={undefined}>
        <div className="modal-head">
          <DialogTitle className="modal-title">حذف</DialogTitle>
        </div>
        <div className="modal-body intake-body">
          <p className="mcp-muted">
            <bdi>{guest.email}</bdi>
          </p>
          <p>سيُحذف بريد الضيف، ويُلغى كلُّ ربطٍ له فوراً.</p>
        </div>
        <div className="modal-foot">
          <Button variant="outline" size="sm" onClick={onCancel}>
            إلغاء
          </Button>
          <Button size="sm" onClick={onConfirm}>
            حذف
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** تبويبُ لوحة الإدارة: الضيوف، والأدوات المربوطة لكل الأعضاء والضيوف. */
export function AiToolsAdmin() {
  const [guests, setGuests] = useState<McpGuest[]>([]);
  const [rows, setRows] = useState<McpConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<McpGuest | null>(null);

  const load = () => {
    /* الدوّار للتحميل الأول وحده (الحالة تبدأ به): إعادةُ الجلب بعد فعلٍ تجري بهدوء،
       فلا يختفي الجدول خلف دوّارٍ ولا يضيع موضعُ التمرير بعد كل تغيير. */
    Promise.all([api.mcpGuests(), api.mcpAdminConnections()])
      .then(([g, c]) => {
        setGuests(g.guests);
        setRows(c.connections);
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const run = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setError('');
    setStatus('');
    setBusy(key);
    try {
      await fn();
      setStatus(done);
      load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run('add', () => api.mcpAddGuest(email), 'تمت الإضافة')) setEmail('');
  };

  if (loading) {
    return (
      <div className="center-load">
        <Spinner label="جارٍ التحميل" />
      </div>
    );
  }

  return (
    <div>
      {pendingRemove && (
        <RemoveGuestModal
          guest={pendingRemove}
          onCancel={() => setPendingRemove(null)}
          onConfirm={() => {
            const g = pendingRemove;
            setPendingRemove(null);
            run(g.id, () => api.mcpRemoveGuest(g.id), 'تم الحذف');
          }}
        />
      )}

      <ErrorBox message={error} className="mb-4" />
      {status && (
        <p className="mcp-status" role="status">
          <Icon.approved size={ICON_SM} aria-hidden /> {status}
        </p>
      )}

      <div className="section-title mcp-section">
        <Icon.guest size={ICON_SM} aria-hidden /> الضيوف
      </div>
      <p className="mcp-lead">
        الضيف يربط أداته ببريده ورمز تحقق، فيقرأ الأنظمة واللوائح ومكتبة البنود ولا يُحفظ له شيء. لا حساب له في المنصة.
      </p>
      <form className="mcp-guest-form" onSubmit={add}>
        <Field className="grow basis-64">
          <Label htmlFor="mcp-guest-email">البريد الإلكتروني</Label>
          <Input
            id="mcp-guest-email"
            type="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            required
          />
        </Field>
        <Button size="sm" type="submit" disabled={busy === 'add' || !email.trim()}>
          <Icon.add size={ICON_SM} aria-hidden /> إضافة ضيف
        </Button>
      </form>

      {guests.length === 0 ? (
        <div className="empty-state">لا ضيوف بعد. أضف بريد من تريد أن يربط أداته بالمنصة.</div>
      ) : (
        <div className="table-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>البريد الإلكتروني</TableHead>
                <TableHead>تاريخ الإضافة</TableHead>
                <TableHead>الحالة</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {guests.map((g) => (
                <TableRow key={g.id}>
                  <TableCell>
                    <bdi>{g.email}</bdi>
                  </TableCell>
                  <TableCell>{dateCell(g.created_at)}</TableCell>
                  <TableCell>
                    <StatusPill status={g.status} />
                  </TableCell>
                  <TableCell>
                    <Button variant="outline" size="sm" disabled={busy === g.id} onClick={() => setPendingRemove(g)} title="حذف">
                      <Icon.delete size={ICON_SM} aria-hidden /> حذف
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="section-title mcp-section">
        <Icon.aiTool size={ICON_SM} aria-hidden /> الأدوات المربوطة
      </div>
      {rows.length === 0 ? (
        <div className="empty-state">لم يربط أحدٌ أداةً بعد.</div>
      ) : (
        <div className="table-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>صاحب الربط</TableHead>
                <TableHead>الأداة</TableHead>
                <TableHead>تاريخ الربط</TableHead>
                <TableHead>آخر نشاط</TableHead>
                <TableHead>الحالة</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <span className="mcp-tool-name">
                      {r.subject_kind === 'guest' && <Icon.guest size={ICON_SM} aria-label="ضيف" />}
                      <bdi>{r.owner_name ?? '—'}</bdi>
                    </span>
                  </TableCell>
                  <TableCell>
                    <ToolName name={r.client_name} />
                  </TableCell>
                  <TableCell>{dateCell(r.created_at)}</TableCell>
                  <TableCell>{dateCell(r.last_used_at)}</TableCell>
                  <TableCell>
                    <StatusPill status={r.status} />
                  </TableCell>
                  <TableCell>
                    {r.status === 'connected' && (
                      <Button variant="outline" size="sm"
                        disabled={busy === r.id}
                        onClick={() => run(r.id, () => api.mcpAdminRevoke(r.id), 'تم إلغاء الربط')}
                      >
                        إلغاء الربط
                      </Button>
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
