/* ============================================================
   المستخدمون والصلاحيات — شاشة مسؤول المنصة.

   المصادقة مركزية والصلاحيات موزّعة: الأعضاء يصلون من المركز، والصلاحية
   تُقرَّر هنا ولا شأن للمركز بها. والمركز لا يُبلَّغ إلا بسحب الوصول،
   ليظهر السبب للعضو في شبكته.

   كل نصّ هنا من naf-terms.md §١٠ «أعضاء المنصة»، وكل أيقونة من
   naf-icons.md عبر خريطة lib/icons. و«سحب» لا «تعطيل»: الأخيرة ممنوعة
   هناك صراحةً — «معطّل» تصف حالة العضوية لا الفعل الذي أنتجها.
   ============================================================ */

import { useEffect, useState } from 'react';
import { api, Member, PlatformRole, ROLE_LABELS } from '../lib/api';
import { formatDate } from '../lib/format';
import { Icon, ICON_SM, ICON_MD } from '../lib/icons';
import { Badge } from '../naf/ui/badge';
import { Spinner } from '../naf/ui/spinner';
import ErrorBox from './ErrorBox';
import { Dialog, DialogContent, DialogTitle } from '../naf/ui/dialog';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../naf/ui/table';
import { Button } from '../naf/ui/button';
import { Field, Label } from '../naf/ui/field';
import { Select } from '../naf/ui/select';
import { Textarea } from '../naf/ui/textarea';

const ROLES = Object.keys(ROLE_LABELS) as PlatformRole[];

/**
 * سبب سحب الوصول. نافذةٌ بنمط المنصة لا `window.prompt`: الأخيرة نافذة
 * متصفح تفلت من الثيم والاتجاه ومن حالة التركيز الظاهرة، ولا وجود لها
 * في السجلّ. والسبب يُعرض للعضو في شبكة المركز كما كُتب، فلا يُرسَل فارغاً.
 */
function RevokeModal({
  member,
  onCancel,
  onConfirm,
}: {
  member: Member;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const submit = () => {
    if (!reason.trim()) {
      setError('اكتب سبب السحب — يُعرض للعضو في شبكته');
      return;
    }
    onConfirm(reason.trim());
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent className="modal-card intake max-w-dialog-default gap-0 p-0" aria-describedby={undefined}>
        <div className="modal-head">
          {/* التأكيد يسمّي الفعل والمفعول به، ولا يكتفي بسؤال عام */}
          <DialogTitle className="modal-title">
            سحب الوصول
          </DialogTitle>
        </div>

        <div className="modal-body intake-body">
          <ErrorBox message={error} className="mb-4" />
          <p className="mb-4 text-sm text-muted-foreground">
            {member.display_name ?? member.email ?? ''}
          </p>
          <Field>
            <Label htmlFor="revoke-reason">السبب</Label>
            <Textarea
              id="revoke-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              autoFocus
            />
          </Field>
        </div>

        <div className="modal-foot">
          <Button variant="outline" size="sm" onClick={onCancel}>
            إلغاء
          </Button>
          {/* زرّ التأكيد يحمل اسم الفعل لا «نعم» */}
          <Button size="sm" onClick={submit}>
            سحب
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function Members() {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<Member | null>(null);

  const load = () => {
    /* الدوّار للتحميل الأول وحده (الحالة تبدأ به): إعادةُ الجلب بعد فعلٍ تجري بهدوء،
       فلا يختفي الجدول خلف دوّارٍ ولا يضيع موضعُ التمرير بعد كل تغيير. */
    api
      .members()
      .then((r) => setMembers(r.members))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const changeRole = async (m: Member, role: PlatformRole) => {
    setError('');
    setBusy(m.user_id);
    try {
      await api.setMemberRole(m.user_id, role);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const toggleActive = async (m: Member, reason = '') => {
    setError('');
    setPendingRevoke(null);
    setBusy(m.user_id);
    try {
      const r = await api.setMemberActive(m.user_id, !m.is_active, reason);
      // النصّان المسجَّلان في naf-terms.md §١٠ · رسائل الصلاحية.
      // و`m.is_active` هي الحال قبل التبديل — فصدقُها يعني أننا نسحب.
      //
      // وصار للمنح نصّه بعد أن كان بلا نظير: التبليغ يقع في الحالين، وترْكُ
      // إحداهما بلا نصّ يجعل المسؤول يقرأ نجاحاً حيث لم يبلغ المركزَ خبر.
      if (r.reported === false) {
        setError(
          m.is_active
            ? 'سُحب الوصول في هذه المنصة، ولم يبلغ السحبُ المركزَ. أعد المحاولة'
            : 'مُنح الوصول في هذه المنصة، ولم يبلغ المنحُ المركزَ. أعد المحاولة'
        );
      }
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="center-load">
        <Spinner label="جارٍ التحميل" />
      </div>
    );
  }

  return (
    <div className="admin-inner">
      {pendingRevoke && (
        <RevokeModal
          member={pendingRevoke}
          onCancel={() => setPendingRevoke(null)}
          onConfirm={(reason) => toggleActive(pendingRevoke, reason)}
        />
      )}

      <div className="section-title">
        <Icon.permissions size={ICON_SM} aria-hidden /> المستخدمون والصلاحيات
      </div>
      <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', marginTop: 0 }}>
        العضوية تأتي من نظام الدخول الموحّد، والصلاحية تُقرّر هنا
      </p>

      <ErrorBox message={error} className="mb-4" />

      {members.length === 0 ? (
        <div className="empty-state">لا أعضاء بعد. يظهر العضو هنا بعد أول دخول له.</div>
      ) : (
        <>
        <div className="section-title">
          <Icon.members size={ICON_SM} aria-hidden /> أعضاء المنصة
        </div>
        <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', marginTop: 0 }}>
          «مسؤول» يملك كل الصلاحيات · «محرّر» يعمل دون إدارة الأعضاء · «مستخدم (اطّلاع)» يطّلع فقط.
        </p>
        <div className="table-scroll">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>الاسم</TableHead>
                <TableHead>البريد الإلكتروني</TableHead>
                <TableHead>الصلاحية</TableHead>
                <TableHead>الحالة</TableHead>
                <TableHead>آخر نشاط</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.user_id}>
                  <TableCell>{m.display_name ?? '—'}</TableCell>
                  {/* البريد لاتيني داخل صفحة عربية — يُعزل أو انقلب ترتيبه */}
                  <TableCell>
                    <bdi>{m.email ?? '—'}</bdi>
                  </TableCell>
                  <TableCell>
                    <Select
                      size="sm"
                      wrapperClassName="w-auto inline-block"
                      value={m.role}
                      disabled={busy === m.user_id || m.is_self}
                      onChange={(e) => changeRole(m, e.target.value as PlatformRole)}
                      aria-label="الصلاحية"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </Select>
                  </TableCell>
                  <TableCell>
                    {/* أيقونة ونصّ — لا حالة تُبلَّغ باللون وحده */}
                    {m.is_active ? (
                      <Badge variant="success">
                        <Icon.enabled size={ICON_SM} aria-hidden /> مفعّل
                      </Badge>
                    ) : (
                      <Badge variant="default">
                        <Icon.disabled size={ICON_SM} aria-hidden /> معطّل
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>{m.last_seen_at ? <bdi>{formatDate(m.last_seen_at)}</bdi> : '—'}</TableCell>
                  <TableCell>
                    {!m.is_self && (
                      <Button variant="outline" size="sm"
                        disabled={busy === m.user_id}
                        onClick={() => (m.is_active ? setPendingRevoke(m) : toggleActive(m))}
                      >
                        {/* «منح» و«سحب» لا أيقونة لهما في naf-icons.md، فلا
                            تُختار لهما واحدة بالشبه. النصّ وحده — والشارة
                            المجاورة تحمل حالةَ العضو بأيقونتها المسجّلة. */}
                        {m.is_active ? 'سحب' : 'منح'}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        </>
      )}
    </div>
  );
}
