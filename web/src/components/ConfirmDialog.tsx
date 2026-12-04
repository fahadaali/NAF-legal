import { useCallback, useId, useRef, useState, type ReactNode } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../naf/ui/dialog';
import { Button } from '../naf/ui/button';
import { Field, Label } from '../naf/ui/field';
import { Input } from '../naf/ui/input';

/* ═══ السؤال في نافذة المنصة لا في مربّع المتصفح ═══

   naf-terms.md §٤ «التأكيدات»: `confirm` و`prompt` يفتحان مربّعاً بخطّ النظام
   وأزرارٍ «موافق/إلغاء» بلغة المتصفح، لا يقبل عنواناً ولا وصفاً ولا زرّاً باسم
   الفعل، ولا يتبع الاتجاه ولا الوضع. فالسؤال هنا في Dialog من السجلّ: العنوان
   اسم الفعل، والزرّ يحمل الفعل نفسه لا «نعم». وطلبُ قيمةٍ كذلك: حقلٌ في النافذة.

   التأكيد:
     const [confirmAction, confirmDialog] = useConfirm();
     if (!(await confirmAction({ title: 'حذف البند', action: 'حذف' }))) return;

   طلب قيمة — يعود النصّ، أو null إن أُلغي:
     const [askValue, valueDialog] = usePrompt();
     const name = await askValue({ title: 'قضية جديدة', label: 'اسم القضية الجديدة', action: 'إنشاء' });

   والنافذة تُرسم في الشاشة: {confirmDialog}. والوصف اختياري، ولا يُكتب إلا
   ما سُجّل: وصفٌ مخترَع يَعِد بأثرٍ لا يقع. */

export interface ConfirmOptions {
  /** اسم الفعل، من naf-terms.md. */
  title: string;
  /** الأثر الحقيقي للفعل — اختياري. */
  description?: ReactNode;
  /** نصّ زرّ التأكيد: الفعل نفسه («حذف»، «تدقيق»، «استعادة»). */
  action: string;
}

export interface PromptOptions extends ConfirmOptions {
  /** عنوان الحقل. */
  label: string;
  defaultValue?: string;
  /** حقلٌ اختياريّ يقبل الفراغ؛ وإلا لا يُفعَّل الزرّ والحقل فارغ. */
  optional?: boolean;
}

type Pending = { options: PromptOptions; withInput: boolean };

function useAsk(): [(options: PromptOptions, withInput: boolean) => Promise<string | null>, ReactNode] {
  const [pending, setPending] = useState<Pending | null>(null);
  const [value, setValue] = useState('');
  const fieldId = useId();
  const resolver = useRef<((value: string | null) => void) | null>(null);

  const ask = useCallback((options: PromptOptions, withInput: boolean) => {
    resolver.current?.(null);
    setValue(options.defaultValue ?? '');
    setPending({ options, withInput });
    return new Promise<string | null>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const settle = useCallback((result: string | null) => {
    resolver.current?.(result);
    resolver.current = null;
    setPending(null);
  }, []);

  const o = pending?.options;
  const canSubmit = !pending?.withInput || !!o?.optional || value.trim() !== '';
  const dialog = (
    <Dialog open={pending !== null} onOpenChange={(open) => { if (!open) settle(null); }}>
      {o ? (
        <DialogContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit) settle(pending!.withInput ? value : '');
            }}
          >
            <DialogHeader>
              <DialogTitle>{o.title}</DialogTitle>
              {o.description ? <DialogDescription>{o.description}</DialogDescription> : null}
            </DialogHeader>
            {pending!.withInput ? (
              <Field>
                <Label htmlFor={fieldId}>{o.label}</Label>
                <Input id={fieldId} autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
              </Field>
            ) : null}
            <DialogFooter>
              <Button variant="outline" size="sm" type="button" onClick={() => settle(null)}>إلغاء</Button>
              <Button size="sm" type="submit" disabled={!canSubmit}>{o.action}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      ) : null}
    </Dialog>
  );

  return [ask, dialog];
}

export function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [ask, dialog] = useAsk();
  const confirmAction = useCallback(
    async (options: ConfirmOptions) => (await ask({ ...options, label: '' }, false)) !== null,
    [ask]
  );
  return [confirmAction, dialog];
}

export function usePrompt(): [(options: PromptOptions) => Promise<string | null>, ReactNode] {
  const [ask, dialog] = useAsk();
  const askValue = useCallback((options: PromptOptions) => ask(options, true), [ask]);
  return [askValue, dialog];
}
