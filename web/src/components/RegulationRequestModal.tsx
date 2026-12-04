import { useState } from 'react';
import { api } from '../lib/api';
import { Icon, ICON_MD } from '../lib/icons';
import ErrorBox from './ErrorBox';
import { Dialog, DialogContent, DialogTitle } from '../naf/ui/dialog';
import { Button } from '../naf/ui/button';
import { SegmentedControl } from '../naf/ui/segmented-control';

// نافذة طلب إضافة نظام غير موجود في قاعدة المعرفة.
// تُفتح من موضعين بالبيانات نفسها: من داخل المحادثة حين يتبيّن أن الإسناد
// يتطلّب نظامًا غير موجود، ومن صفحة الدعم ابتداءً.
// اسم النظام وحده مطلوب، وكل ما عداه اختياري، والنافذة تُغلق في أي وقت.
export default function RegulationRequestModal({
  initialName = '',
  source,
  conversationId,
  onClose,
  onDone,
}: {
  initialName?: string;
  source: 'chat' | 'support';
  conversationId?: string | null;
  onClose: () => void;
  onDone?: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [url, setUrl] = useState('');
  const [hasBylaw, setHasBylaw] = useState<boolean | null>(null);
  const [bylawUrl, setBylawUrl] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    if (!name.trim()) {
      setError('هذا الحقل مطلوب');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await api.createRegulationRequest({
        name: name.trim(),
        url: url.trim() || undefined,
        has_bylaw: hasBylaw === true,
        bylaw_url: hasBylaw === true ? bylawUrl.trim() || undefined : undefined,
        note: note.trim() || undefined,
        source,
        conversation_id: conversationId ?? undefined,
      });
      onDone?.();
      onClose();
    } catch (e: any) {
      setError(e.message ?? 'تعذّر الاتصال. تحقق من الشبكة وأعد المحاولة');
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="modal-card intake max-w-none gap-0 p-0" aria-describedby={undefined}>
        <div className="modal-head">
          <DialogTitle className="modal-title">طلب إضافة نظام إلى قاعدة المعرفة</DialogTitle>
        </div>

        <div className="modal-body intake-body">
          <ErrorBox message={error} className="mb-4" />

          <p style={{ color: 'var(--muted-foreground)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)', marginTop: 0 }}>
            يصل الطلب إلى مسؤول النظام لرفع النظام إلى قاعدة المعرفة. اسم النظام وحده مطلوب، وبقيّة الحقول اختيارية.
          </p>

          <div className="field">
            <label>
              اسم النظام <span style={{ color: 'var(--destructive)' }}>*</span>
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: نظام المعاملات المدنية"
              autoFocus
            />
          </div>

          <div className="field">
            <label>هل يوجد له لائحة تنفيذية؟</label>
            <SegmentedControl
              aria-label="هل يوجد له لائحة تنفيذية"
              size="sm"
              options={[
                { value: 'yes', label: 'نعم' },
                { value: 'no', label: 'لا' },
              ]}
              value={hasBylaw === true ? 'yes' : hasBylaw === false ? 'no' : ''}
              onValueChange={(v) => {
                setHasBylaw(v === 'yes');
                if (v === 'no') setBylawUrl('');
              }}
            />
          </div>

          <div className="field">
            <label>رابط النظام (اختياري)</label>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" dir="ltr" style={{ textAlign: 'end' }} />
          </div>

          {hasBylaw === true && (
            <div className="field">
              <label>رابط اللائحة (اختياري)</label>
              <input
                value={bylawUrl}
                onChange={(e) => setBylawUrl(e.target.value)}
                placeholder="https://"
                dir="ltr"
                style={{ textAlign: 'end' }}
              />
            </div>
          )}

          <div className="field">
            <label>ملاحظة (اختياري)</label>
            <textarea
              className="intake-textarea"
              style={{ minHeight: 90 }}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="سبب الحاجة إليه أو المادة المطلوبة تحديداً…"
            />
          </div>
        </div>

        <div className="modal-foot">
          <Button variant="outline" size="sm" onClick={onClose}>
            إلغاء
          </Button>
          <Button size="lg"
            style={{ padding: '11px 26px' }}
            onClick={submit}
            disabled={busy}
          >
            {busy ? 'جارٍ الإرسال' : 'إرسال الطلب'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
