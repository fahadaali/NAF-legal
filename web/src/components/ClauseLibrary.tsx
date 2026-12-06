import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Icon, ICON_MD, ICON_SM } from '../lib/icons';
import { Badge } from '../naf/ui/badge';
import { useConfirm } from './ConfirmDialog';
import { Dialog, DialogContent, DialogTitle } from '../naf/ui/dialog';
import { Button } from '../naf/ui/button';
import { Input } from '../naf/ui/input';
import { Textarea } from '../naf/ui/textarea';

interface Clause {
  id: string;
  title: string;
  category?: string;
  body: string;
}

// بنك البنود: وضع الإدارة (تحرير) أو وضع الاختيار (إدراج في الصياغة)
export default function ClauseLibrary({
  mode,
  onPick,
  onClose,
}: {
  mode: 'admin' | 'pick';
  onPick?: (clause: Clause) => void;
  onClose?: () => void;
}) {
  const [confirmAction, confirmDialog] = useConfirm();
  const [items, setItems] = useState<Clause[]>([]);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Clause | null>(null);
  const [form, setForm] = useState({ title: '', category: '', body: '' });
  const [busy, setBusy] = useState(false);

  const load = () => api.clauses(q || undefined).then((r) => setItems(r.clauses)).catch(() => {});
  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const save = async () => {
    if (!form.title.trim() || !form.body.trim()) return alert('العنوان ونصّ البند مطلوبان');
    setBusy(true);
    try {
      if (editing) await api.updateClause(editing.id, form);
      else await api.createClause(form);
      setForm({ title: '', category: '', body: '' });
      setEditing(null);
      load();
    } catch (e: any) {
      alert(e.message ?? 'تعذّر الحفظ. أعد المحاولة بعد قليل');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (cl: Clause) => {
    setEditing(cl);
    setForm({ title: cl.title, category: cl.category ?? '', body: cl.body });
  };

  const body = (
    <>
      <Input className="mb-3" aria-label="بحث في البنود…" placeholder="بحث في البنود…" value={q} onChange={(e) => setQ(e.target.value)} />

      {mode === 'admin' && (
        <>
          <div className="section-title">{editing ? `تعديل: ${editing.title}` : 'إضافة بند'}</div>
          <div className="user-add-row">
            <Input size="sm" className="w-auto min-w-60" aria-label="عنوان البند" placeholder="عنوان البند" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <Input size="sm" className="w-auto" aria-label="التصنيف (تحكيم، سرّية…)" placeholder="التصنيف (تحكيم، سرّية…)" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
          </div>
          <Textarea className="mt-2 min-h-32 resize-y" aria-label="نصّ البند…" placeholder="نصّ البند…" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          <div className="admin-actions" style={{ marginTop: 'var(--space-2)' }}>
            <Button size="sm" type="button" onClick={save} disabled={busy}>
              {busy ? '…' : editing ? 'حفظ التعديل' : <><Icon.add size={ICON_SM} aria-hidden /> إضافة</>}
            </Button>
            {editing && <Button variant="outline" size="sm" onClick={() => { setEditing(null); setForm({ title: '', category: '', body: '' }); }}>إلغاء</Button>}
          </div>
        </>
      )}

      <div className="section-title">البنود (<bdi>{items.length}</bdi>)</div>
      {items.length === 0 ? (
        <div className="empty-state">لم تُضِف أي بند بعد. ابدأ بإضافة أول بند.</div>
      ) : (
        items.map((cl) => (
          <div key={cl.id} className="version-row">
            <div>
              <strong>{cl.title}</strong>
              {cl.category && <Badge variant="outline" style={{ marginInlineStart: 'var(--space-2)' }}>{cl.category}</Badge>}
            </div>
            <div style={{ fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)', color: 'var(--muted-foreground)', whiteSpace: 'pre-wrap' }}>{cl.body.slice(0, 260)}{cl.body.length > 260 ? '…' : ''}</div>
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              {mode === 'pick' ? (
                <Button size="sm" onClick={() => onPick?.(cl)}>إدراج في الصياغة</Button>
              ) : (
                <>
                  <Button variant="outline" size="sm" onClick={() => startEdit(cl)}>تعديل</Button>
                  <Button variant="outline" size="sm" onClick={async () => { if (await confirmAction({ title: 'حذف البند', action: 'حذف' })) api.deleteClause(cl.id).then(load); }}>حذف</Button>
                </>
              )}
            </div>
          </div>
        ))
      )}
    </>
  );

  if (mode === 'admin') return <div>{confirmDialog}{body}</div>;

  return (
    <>
    {confirmDialog}
    <Dialog open onOpenChange={(open) => { if (!open) onClose?.(); }}>
      <DialogContent className="modal-card intake max-w-dialog-default gap-0 p-0" aria-describedby={undefined}>
        <div className="modal-head">
          <DialogTitle className="modal-title"><Icon.clauseBank size={ICON_MD} aria-hidden /> بنك البنود</DialogTitle>
        </div>
        <div className="modal-body" style={{ padding: 'var(--space-4)' }}>{body}</div>
      </DialogContent>
    </Dialog>
    </>
  );
}
