import { useEffect, useRef, useState } from 'react';
import { preloadPdfReader } from '../lib/extractText';
import { mapPool, uploadAttachment, UPLOAD_CONCURRENCY } from '../lib/uploadAttachment';
import { api, ConsultConfig } from '../lib/api';
import { Icon, ICON_SM, ICON_MD } from '../lib/icons';
import { useReplyLength, REPLY_LENGTHS } from '../lib/replyLength';
import ErrorBox from './ErrorBox';
import { Dialog, DialogContent, DialogTitle } from '../naf/ui/dialog';
import { Button } from '../naf/ui/button';
import { SegmentedControl } from '../naf/ui/segmented-control';

// نافذة إدخال البيانات الأولية ورفع الملف قبل الدخول إلى المحادثة
export default function IntakeModal({
  config,
  onClose,
  onStart,
}: {
  config: ConsultConfig;
  onClose: () => void;
  /** ومعها معرِّفاتُ ما رُفع: تُختم برسالة البدء كما تُختم مرفقاتُ أيّ دور. */
  onStart: (conversationId: string, message: string, attachmentIds: string[]) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  /* ملفاتٌ لا ملف: المستندات المؤيِّدة وصفحاتُ الحكم المصوَّرة تأتي متعدّدة.
     وكلُّ اختيارٍ يُضاف إلى ما سبقه ولا يستبدله، فيُجمع من أكثر من مجلّد. */
  const [files, setFiles] = useState<File[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [useText, setUseText] = useState(false);
  const [busy, setBusy] = useState(false);
  /* الدرجة تُحفظ في التفضيل ولا تُمرَّر مع رسالة البدء.
     نافذةُ البدء تُغلق فتُركَّب `ChatView` من جديد (`key={activeConv}` في
     `App.tsx`)، وهي التي ترسل رسالة البدء — فتقرأ ما حُفظ هنا توّاً. */
  const [replyLength, setReplyLength] = useReplyLength();
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  // قارئ PDF يُحمَّل والمستخدم يملأ الحقول، لا بعد أن يضغط «بدء الاستشارة».
  useEffect(() => {
    if (config.file.enabled) preloadPdfReader();
  }, [config.file.enabled]);

  const setVal = (k: string, v: string) => setValues((s) => ({ ...s, [k]: v }));

  // الملفُّ نفسُه إن اختير مرّتين لا يُرفع مرّتين.
  const fileKey = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
  const addFiles = (picked: FileList | null) => {
    if (!picked?.length) return;
    setFiles((cur) => {
      const seen = new Set(cur.map(fileKey));
      return [...cur, ...Array.from(picked).filter((f) => !seen.has(fileKey(f)))];
    });
  };
  const removeFile = (f: File) => setFiles((cur) => cur.filter((x) => x !== f));

  const grow = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 320) + 'px';
  };

  const submit = async () => {
    setError('');
    // تحقّق الحقول المطلوبة
    for (const f of config.fields) {
      if (f.required && !values[f.key]?.trim()) {
        setError(`الحقل مطلوب: ${f.label}`);
        return;
      }
    }
    // تحقّق الملف/النص
    if (config.file.enabled && config.file.required) {
      const hasFile = files.length > 0;
      const hasText = config.file.allow_text && pastedText.trim().length > 0;
      if (!hasFile && !hasText) {
        setError(`مطلوب: ${config.file.label}${config.file.allow_text ? ' (ارفع ملفًا أو الصق النص)' : ''}`);
        return;
      }
    }

    setBusy(true);
    try {
      const conv = await api.createConversation(config.key);
      const ids: string[] = [];
      if (config.file.enabled) {
        /* الاستخراج هنا كما في صندوق الكتابة سواء — وإلا كان ملفُّ نافذة البدء
           وحده يمرّ على النموذج ويُكلِّف رموزاً لا يكلّفها الملفُّ نفسه لو
           أُرفق بعد سطرٍ واحد من المحادثة. ومعاً بحدٍّ أقصى كما هناك. */
        const results = await mapPool(files, UPLOAD_CONCURRENCY, (f) => uploadAttachment(conv.id, f));
        const failed = results.find((r) => !r.ok);
        if (failed && !failed.ok) throw failed.error;
        for (const r of results) if (r.ok) ids.push(r.value.id);
      }
      onStart(conv.id, composeMessage(config, values, files, pastedText), ids);
    } catch (e: any) {
      setError(e.message ?? 'تعذّر بدء الاستشارة. أعد المحاولة بعد قليل');
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="modal-card intake max-w-none gap-0 p-0" aria-describedby={undefined}>
        <div className="modal-head">
          <DialogTitle className="modal-title">{config.label} — البيانات الأولية</DialogTitle>
        </div>

        <div className="modal-body intake-body">
          <ErrorBox message={error} className="mb-4" />

          {config.fields.map((f) => (
            <div className="field" key={f.key}>
              <label>
                {f.label} {f.required && <span style={{ color: 'var(--destructive)' }}>*</span>}
              </label>
              {f.type === 'textarea' ? (
                <textarea
                  className="intake-textarea"
                  value={values[f.key] ?? ''}
                  placeholder={f.placeholder ?? ''}
                  onChange={(e) => {
                    setVal(f.key, e.target.value);
                    grow(e.target);
                  }}
                />
              ) : (
                <input
                  type={f.type === 'number' ? 'number' : 'text'}
                  value={values[f.key] ?? ''}
                  placeholder={f.placeholder ?? ''}
                  onChange={(e) => setVal(f.key, e.target.value)}
                />
              )}
            </div>
          ))}

          {config.file.enabled && (
            <div className="field">
              <label>
                {config.file.label} {config.file.required && <span style={{ color: 'var(--destructive)' }}>*</span>}
              </label>

              {config.file.allow_text && (
                <SegmentedControl
                  aria-label={config.file.label}
                  size="sm"
                  className="mb-2"
                  options={[
                    { value: 'file', label: 'رفع ملف' },
                    { value: 'text', label: 'لصق النص' },
                  ]}
                  value={useText ? 'text' : 'file'}
                  onValueChange={(v) => setUseText(v === 'text')}
                />
              )}

              {!useText ? (
                <>
                  <input
                    ref={fileInput}
                    type="file"
                    hidden
                    multiple
                    accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
                    onChange={(e) => {
                      addFiles(e.target.files);
                      // يُفرَّغ ليُختار الملفُّ نفسُه ثانيةً بعد حذفه.
                      e.target.value = '';
                    }}
                  />
                  {files.length > 0 && (
                    <div className="attachments-row">
                      {files.map((f) => (
                        <span className="attach-chip" key={fileKey(f)}>
                          <Icon.attachment size={ICON_SM} aria-hidden />
                          <bdi className="attach-name">{f.name}</bdi>
                          <button type="button" className="attach-remove" onClick={() => removeFile(f)} title="حذف المرفق" aria-label="حذف المرفق">
                            <Icon.delete size={ICON_SM} aria-hidden />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="dropzone" onClick={() => fileInput.current?.click()}>
                    <Icon.upload size={ICON_SM} aria-hidden /> اختر ملفات — PDF أو Word أو صورة أو نصّ
                  </div>
                </>
              ) : (
                <textarea
                  className="intake-textarea"
                  style={{ minHeight: 160 }}
                  value={pastedText}
                  placeholder="الصق نص المذكرة/اللائحة/الحكم هنا…"
                  onChange={(e) => setPastedText(e.target.value)}
                />
              )}
            </div>
          )}

          <div className="field">
            <label htmlFor="intake-reply-length">طول الرد</label>
            <select
              id="intake-reply-length"
              value={replyLength}
              onChange={(e) => setReplyLength(e.target.value as typeof replyLength)}
            >
              {REPLY_LENGTHS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="modal-foot">
          <Button variant="outline" size="sm" onClick={onClose}>إلغاء</Button>
          <Button size="lg" style={{ padding: '11px 26px' }} onClick={submit} disabled={busy}>
            {busy ? 'جارٍ بدء الاستشارة' : <>بدء الاستشارة <Icon.next size={ICON_SM} aria-hidden /></>}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// يبني رسالة البدء من الحقول والملف/النص
function composeMessage(config: ConsultConfig, values: Record<string, string>, files: File[], pastedText: string): string {
  const parts: string[] = [];
  for (const f of config.fields) {
    const v = values[f.key]?.trim();
    if (v) parts.push(`**${f.label}:**\n${v}`);
  }
  if (config.file.enabled) {
    if (files.length === 1) parts.push(`**${config.file.label}:** (مرفق ملف: ${files[0].name})`);
    else if (files.length > 1) {
      parts.push(`**${config.file.label}:**\n${files.map((f) => `- (مرفق ملف: ${f.name})`).join('\n')}`);
    }
    else if (config.file.allow_text && pastedText.trim()) {
      parts.push(`**${config.file.label} (نص):**\n${pastedText.trim()}`);
    }
  }
  const header = `أرجو إنجاز المطلوب (${config.label}) بناءً على البيانات التالية:`;
  return `${header}\n\n${parts.join('\n\n')}`;
}
