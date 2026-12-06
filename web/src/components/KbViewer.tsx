import { useEffect, useState } from 'react';
import { ICON_MD, ICON_SM, Icon } from '../lib/icons';
import { Spinner } from '../naf/ui/spinner';
import { Dialog, DialogContent, DialogTitle } from '../naf/ui/dialog';
import { Button } from '../naf/ui/button';

export type ViewKind = 'pdf' | 'image' | 'text';

export interface ViewerTarget {
  title: string;
  kind: ViewKind;
  fileUrl: string; // للـ PDF/الصورة
  textUrl: string; // للنص
}

// يحدّد نوع العرض من امتداد ملف R2
export function fileKind(r2key: string | null | undefined): ViewKind {
  const ext = (r2key ?? '').split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
  return 'text'; // نص · docx · بلا ملف → نعرض النص المستخرَج
}

// نافذة منبثقة لتصفّح محتوى قاعدة المعرفة داخل الموقع
export default function KbViewer({ target, onClose }: { target: ViewerTarget; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [loading, setLoading] = useState(target.kind === 'text');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (target.kind !== 'text') return;
    setLoading(true);
    fetch(target.textUrl, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((t) => setText(t))
      .catch(() => setText('تعذّر تحميل النص. أعد المحاولة بعد قليل.'))
      .finally(() => setLoading(false));
  }, [target.textUrl, target.kind]);

  const copyAll = async () => {
    if (text) {
      await navigator.clipboard.writeText(text).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="modal-card max-w-dialog-wide gap-0 p-0" aria-describedby={undefined}>
        <div className="modal-head">
          <DialogTitle className="modal-title">
            {target.kind === 'pdf' ? 'PDF ' : target.kind === 'image' ? <Icon.fileImage size={ICON_SM} aria-hidden /> : <Icon.fileText size={ICON_SM} aria-hidden />}{' '}
            {target.title}
          </DialogTitle>
          <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
            {target.kind === 'text' && (
              <Button variant="outline" size="sm" onClick={copyAll}>{copied ? 'تم النسخ' : 'نسخ الكل'}</Button>
            )}
            <a href={target.kind === 'text' ? target.textUrl : target.fileUrl} target="_blank" rel="noopener">
              <Button variant="outline" size="sm">فتح في تبويب</Button>
            </a>
          </div>
        </div>

        <div className="modal-body">
          {target.kind === 'pdf' && <iframe className="modal-frame" src={target.fileUrl} title={target.title} />}
          {target.kind === 'image' && (
            <div className="modal-imgwrap"><img src={target.fileUrl} alt={target.title} /></div>
          )}
          {target.kind === 'text' &&
            (loading ? (
              <div className="empty-state"><Spinner label="جارٍ التحميل" /></div>
            ) : (
              <pre className="kb-text-view" dir="auto">{text}</pre>
            ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
