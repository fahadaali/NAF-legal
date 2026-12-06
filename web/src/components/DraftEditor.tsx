import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { renderMarkdown } from '../lib/markdown';
import { formatDate, formatTime, isolate } from '../lib/format';
import { Icon, ICON_SM, ICON_MD } from '../lib/icons';
import { Badge } from '../naf/ui/badge';
import { confirmDialog, promptDialog } from '../naf/ui/dialogs';
import { Spinner } from '../naf/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../naf/ui/tabs';
import { Dialog, DialogContent, DialogTitle } from '../naf/ui/dialog';
import { Button } from '../naf/ui/button';
import { Textarea } from '../naf/ui/textarea';
import { useNotice } from '../naf/ui/notice';
import { FieldHint } from '../naf/ui/field';

interface Version {
  id: string;
  version: number;
  content: string;
  note?: string;
  created_at: number;
}
interface Approval {
  approved_at: number;
  approver?: string;
  note?: string;
}

// محرّر المسودّة داخل الموقع: تحرير · سجل النُسخ · مقارنة · اعتماد
export default function DraftEditor({
  messageId,
  title,
  onClose,
  onSaved,
}: {
  messageId: string;
  title: string;
  onClose: () => void;
  onSaved: (content: string) => void;
}) {
  const notice = useNotice();
  const [tab, setTab] = useState<'edit' | 'preview' | 'versions'>('edit');
  const [content, setContent] = useState('');
  const [original, setOriginal] = useState('');
  const [versions, setVersions] = useState<Version[]>([]);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [compareWith, setCompareWith] = useState<Version | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);

  const load = () =>
    api.draftVersions(messageId).then((r) => {
      setContent(r.current);
      setOriginal(r.current);
      setVersions(r.versions);
      setApproval(r.approval);
      setLoading(false);
    });

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageId]);

  const dirty = content !== original;

  const save = async () => {
    setBusy(true);
    try {
      await api.saveDraft(messageId, content);
      setOriginal(content);
      onSaved(content);
      await load();
      notice.show('تم حفظ النسخة', 'success');
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر الحفظ. أعد المحاولة بعد قليل', 'error');
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (dirty) return; // الزرّ معطّلٌ أصلاً ما دامت تعديلاتٌ غير محفوظة
    setBusy(true);
    try {
      await api.approveDraft(messageId);
      await load();
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر الاعتماد. أعد المحاولة بعد قليل', 'error');
    } finally {
      setBusy(false);
    }
  };

  const unapprove = async () => {
    setBusy(true);
    try {
      await api.unapproveDraft(messageId);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const proofread = async () => {
    if (!(await confirmDialog({ title: 'التدقيق اللغوي', description: 'سيُستبدل نصّ المحرّر بالنصّ المدقَّق. احفظه بعدها لتبقى نسخةً', confirmLabel: 'تدقيق' }))) return;
    setBusy(true);
    try {
      const r = await api.proofread(content);
      setContent(r.result);
      setTab('edit');
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر التدقيق اللغوي. أعد المحاولة بعد قليل', 'error');
    } finally {
      setBusy(false);
    }
  };

  const alternative = async () => {
    const answer = await promptDialog({ title: 'صياغة بديلة', fieldLabel: 'توجيه إضافي للصياغة البديلة (اختياري)', confirmLabel: 'توليد' });
    if (answer === null) return;
    const instruction = answer.trim() || undefined;
    setBusy(true);
    try {
      await api.draftAlternative(messageId, instruction);
      await load();
      setTab('versions');
      notice.show('تم توليد صياغة بديلة. قارنها في تبويب النسخ واستعدها إن ناسبتك', 'success');
    } catch (e: any) {
      notice.show(e.message ?? 'تعذّر توليد الصياغة البديلة. أعد المحاولة بعد قليل', 'error');
    } finally {
      setBusy(false);
    }
  };

  const restore = async (v: Version) => {
    if (!(await confirmDialog({ title: 'استعادة النسخة', description: 'ستُحفظ كنسخة أحدث', confirmLabel: 'استعادة' }))) return;
    setBusy(true);
    try {
      const r = await api.restoreDraft(messageId, v.id);
      setContent(r.content);
      setOriginal(r.content);
      onSaved(r.content);
      await load();
      setTab('edit');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {notice.view}
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="modal-card max-w-dialog-wide gap-0 p-0" aria-describedby={undefined}>
        <div className="modal-head">
          <DialogTitle className="modal-title"><Icon.edit size={ICON_SM} aria-hidden /> {title}</DialogTitle>
          <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
            {approval ? (
              <Badge variant="success" title={`اعتماد ${approval.approver ?? ''}`}><Icon.approved size={ICON_SM} aria-hidden /> معتمدة</Badge>
            ) : (
              <Badge variant="default"><Icon.draft size={ICON_SM} aria-hidden /> مسودة</Badge>
            )}
          </div>
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="min-h-0 flex-1 gap-0">
        <TabsList className="mx-4">
          <TabsTrigger value="edit">تعديل</TabsTrigger>
          <TabsTrigger value="preview">معاينة</TabsTrigger>
          <TabsTrigger value="versions">
            النُسخ (<bdi>{versions.length}</bdi>)
          </TabsTrigger>
        </TabsList>

        <TabsContent value={tab} className="modal-body" style={{ padding: 'var(--space-4)' }}>
          {loading ? (
            <div className="empty-state"><Spinner label="جارٍ التحميل" /></div>
          ) : tab === 'edit' ? (
            <Textarea
              ref={ta}
              aria-label="تعديل"
              className="draft-textarea"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              dir="auto"
            />
          ) : tab === 'preview' ? (
            <div className="msg-content" dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }} />
          ) : (
            <div>
              {versions.length === 0 && <div className="empty-state">لا نسخ سابقة بعد. تُحفظ نسخة مع كل تعديل</div>}
              {versions.map((v) => (
                <div key={v.id} className="version-row">
                  <div>
                    <strong>النسخة {v.version}</strong>
                    <span style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)', marginInlineStart: 'var(--space-2)' }}>
                      <bdi>{formatDate(v.created_at)} {formatTime(v.created_at)}</bdi> {v.note ? `— ${v.note}` : ''}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                    <Button variant="outline" size="sm" onClick={() => setCompareWith(compareWith?.id === v.id ? null : v)}>
                      {compareWith?.id === v.id ? 'إخفاء المقارنة' : 'مقارنة بالحالية'}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => restore(v)}>استعادة</Button>
                  </div>
                  {compareWith?.id === v.id && <DiffView oldText={v.content} newText={content} />}
                </div>
              ))}
            </div>
          )}
        </TabsContent>
        </Tabs>

        <div className="modal-foot">
          <Button variant="outline" size="sm" onClick={proofread} disabled={busy}><Icon.proofread size={ICON_SM} aria-hidden /> تدقيق لغوي</Button>
          <Button variant="outline" size="sm" onClick={alternative} disabled={busy}><Icon.rewrite size={ICON_SM} aria-hidden /> صياغة بديلة</Button>
          {approval ? (
            <Button variant="outline" size="sm" onClick={unapprove} disabled={busy}>إلغاء الاعتماد</Button>
          ) : (
            <>
              {/* لا اعتماد لنصٍّ لم يُحفظ: الزرّ معطّلٌ وسببُه ظاهرٌ بجانبه، بدل نافذةٍ
                  تُوقف القارئ بعد الضغط (naf-terms §٤، قرار المالك). */}
              <Button variant="outline" size="sm" onClick={approve} disabled={busy || dirty} aria-describedby={dirty ? 'approve-hint' : undefined}><Icon.approved size={ICON_SM} aria-hidden /> اعتماد المسودّة</Button>
              {dirty ? <FieldHint id="approve-hint">تحتاج حفظ التعديلات قبل الاعتماد.</FieldHint> : null}
            </>
          )}
          <Button variant="outline" size="sm" onClick={onClose}>إغلاق</Button>
          <Button size="lg" style={{ padding: '11px 24px' }} onClick={save} disabled={busy || !dirty}>
            {busy ? '…' : dirty ? 'حفظ نسخة جديدة' : 'النسختان متطابقتان'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}

// مقارنة سطرية بسيطة بين نسختين
function DiffView({ oldText, newText }: { oldText: string; newText: string }) {
  const a = oldText.split('\n');
  const b = newText.split('\n');
  const setB = new Set(b);
  const setA = new Set(a);
  const rows: { kind: 'same' | 'removed' | 'added'; text: string }[] = [];
  for (const line of a) rows.push({ kind: setB.has(line) ? 'same' : 'removed', text: line });
  for (const line of b) if (!setA.has(line)) rows.push({ kind: 'added', text: line });
  return (
    <div className="diff-view">
      {rows
        .filter((r) => r.kind !== 'same' || r.text.trim() === '')
        .filter((r) => r.text.trim() !== '')
        .map((r, i) => (
          <div key={i} className={`diff-line ${r.kind}`}>
            {r.kind === 'removed' ? '−' : '+'} {r.text}
          </div>
        ))}
      {rows.every((r) => r.kind === 'same') && <div style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>النسختان متطابقتان</div>}
    </div>
  );
}
