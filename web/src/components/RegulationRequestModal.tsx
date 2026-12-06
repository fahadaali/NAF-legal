import { useId, useState } from 'react';
import { api } from '../lib/api';
import { Icon, ICON_MD } from '../lib/icons';
import ErrorBox from './ErrorBox';
import { Dialog, DialogContent, DialogTitle } from '../naf/ui/dialog';
import { Button } from '../naf/ui/button';
import { SegmentedControl } from '../naf/ui/segmented-control';
import { Field, Label } from '../naf/ui/field';
import { Input } from '../naf/ui/input';
import { Textarea } from '../naf/ui/textarea';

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
  const id = useId();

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
      <DialogContent className="modal-card intake max-w-dialog-default gap-0 p-0" aria-describedby={undefined}>
        <div className="modal-head">
          <DialogTitle className="modal-title">طلب إضافة نظام إلى قاعدة المعرفة</DialogTitle>
        </div>

        <div className="modal-body intake-body">
          <ErrorBox message={error} className="mb-4" />

          <p className="mb-4 text-sm text-muted-foreground">
            يصل الطلب إلى مسؤول النظام لرفع النظام إلى قاعدة المعرفة. اسم النظام وحده مطلوب، وبقيّة الحقول اختيارية.
          </p>

          <Field className="mb-4">
            <Label htmlFor={`${id}-name`}>
              اسم النظام <span className="text-destructive">*</span>
            </Label>
            <Input
              id={`${id}-name`}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: نظام المعاملات المدنية"
              autoFocus
            />
          </Field>

          <Field className="mb-4">
            <Label id={`${id}-bylaw`}>هل يوجد له لائحة تنفيذية؟</Label>
            <SegmentedControl
              aria-label="هل يوجد له لائحة تنفيذية"
              size="sm"
              className="self-start"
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
          </Field>

          {/* الرابط لاتينيّ فيُكتب من اليسار، ويحاذي حافّة الحقل في الصفحة العربية. */}
          <Field className="mb-4">
            <Label htmlFor={`${id}-url`}>رابط النظام (اختياري)</Label>
            <Input id={`${id}-url`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" dir="ltr" className="text-end" />
          </Field>

          {hasBylaw === true && (
            <Field className="mb-4">
              <Label htmlFor={`${id}-bylaw-url`}>رابط اللائحة (اختياري)</Label>
              <Input
                id={`${id}-bylaw-url`}
                value={bylawUrl}
                onChange={(e) => setBylawUrl(e.target.value)}
                placeholder="https://"
                dir="ltr"
                className="text-end"
              />
            </Field>
          )}

          <Field>
            <Label htmlFor={`${id}-note`}>ملاحظة (اختياري)</Label>
            <Textarea
              id={`${id}-note`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="سبب الحاجة إليه أو المادة المطلوبة تحديداً…"
            />
          </Field>
        </div>

        <div className="modal-foot">
          <Button variant="outline" size="sm" onClick={onClose}>
            إلغاء
          </Button>
          <Button size="lg"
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
