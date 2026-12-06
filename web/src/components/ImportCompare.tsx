// نافذة إعادة رفع نظام: استبدالٌ أو مقارنة.
//
// إعادة الرفع تكتب فوق نصوص نظامية. وكتابةٌ بلا سؤال تجعل المستورِد يكتشف
// ما تغيّر بعد وقوعه — إن اكتشفه. فتُعرض المقارنة أولاً: كم مادة ستُضاف،
// وكم ستتغيّر وبأيّ حقل، وأيّ نصٍّ سيحلّ محلّ أيّ نصّ.
//
// والقديم لا يضيع على أي حال: يُؤرشَف في سجلّ تحديث النظام قبل الكتابة.
import { useState } from 'react';
import { type LegalImportDiff } from '../lib/api';
import { formatNumber } from '../lib/format';
import { Icon, ICON_SM } from '../lib/icons';
import { statutoryDate } from './LegalArticleView';
import { Badge } from '../naf/ui/badge';
import { Dialog, DialogContent, DialogTitle } from '../naf/ui/dialog';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../naf/ui/table';
import { Button } from '../naf/ui/button';

/** ألفاظ الحالة كما تظهر في بقيّة اللوحة — لا لفظان لمعنى واحد. */
const STATUS_LABELS: Record<string, string> = { active: 'ساري', amended: 'معدَّل', repealed: 'ملغى' };

/** أسماء الحقول التي تُقارَن، بالعربية. */
const FIELD_LABELS: Record<string, string> = {
  text: 'النصّ',
  article_no: 'رقم المادة',
  status: 'الحالة',
  is_repealed: 'النسخ',
  instrument_no: 'رقم الأداة',
  issue_date: 'تاريخ الإصدار',
  // المصطلحان المسجَّلان في naf-terms.md («تنبيهات المادة» · «تُلغى في ‹التاريخ›»)
  amend_note: 'تنبيهات المادة',
};

export function ImportCompare({
  filename,
  diff,
  onApply,
  onCancel,
}: {
  filename: string;
  diff: LegalImportDiff;
  onApply: () => void;
  onCancel: () => void;
}) {
  // «مقارنة» تُظهر التفصيل، و«استبدال» تعتمد بلا قراءته. والافتراض العرض:
  // من فتح النافذة أصلاً لأن في الملف ما يمسّ قائماً.
  const [detailed, setDetailed] = useState(false);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent className="modal-card intake max-w-dialog-default gap-0 p-0" aria-describedby={undefined}>
        <div className="modal-head">
          <DialogTitle className="modal-title">
            هذا النظام مستورد سابقاً — <bdi>{filename}</bdi>
          </DialogTitle>
        </div>

        <div className="modal-body intake-body">
          <div className="table-scroll">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>مواد جديدة</TableHead>
                  <TableHead>مواد تتغيّر</TableHead>
                  <TableHead>مواد بلا تغيير</TableHead>
                  <TableHead>مواد ليست في الملف</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell><bdi>{formatNumber(diff.added)}</bdi></TableCell>
                  <TableCell><bdi>{formatNumber(diff.changed)}</bdi></TableCell>
                  <TableCell><bdi>{formatNumber(diff.unchanged)}</bdi></TableCell>
                  <TableCell><bdi>{formatNumber(diff.missing)}</bdi></TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>

          {/* الغائب عن الملف يُحصى هنا ولا يُحذف: الحذف سؤالٌ مستقلّ في ختام
              الملف، بعد أن يُكتب كلُّه (§8). وقبل ذلك يجعل ملفٌّ جزئيّ سائرَ
              النظام «غائباً»، والحذف على هذا الظنّ يمحو نظاماً كاملاً. */}
          {diff.missing > 0 ? (
            <p>مواد قائمة في القاعدة ولا وجود لها في هذا الملف — يُعرض حذفها بعد اكتمال استيراده</p>
          ) : null}

          {diff.changed > 0 && !detailed ? (
            <Button variant="outline" size="sm" onClick={() => setDetailed(true)}>مقارنة</Button>
          ) : null}

          {detailed &&
            diff.changes.map((ch) => (
              <div key={ch.id} className="compare-row">
                <h4>
                  المادة <bdi>{ch.old_article_no ?? ch.id}</bdi>
                  {ch.fields.map((f) =>
                    f === 'scheduled_repeal_from' ? (
                      ch.new_scheduled_repeal_from ? (
                        <Badge key={f} variant="warning">
                          <Icon.scheduledRepeal size={ICON_SM} aria-hidden />
                          <span>
                            تُلغى في <bdi className="pill-date">{statutoryDate(ch.new_scheduled_repeal_from)}</bdi>
                          </span>
                        </Badge>
                      ) : null
                    ) : (
                      <Badge key={f} variant="outline">{FIELD_LABELS[f] ?? f}</Badge>
                    )
                  )}
                </h4>
                {ch.old_article_no !== ch.new_article_no ? (
                  <p>
                    رقم المادة: <bdi>{ch.old_article_no ?? '—'}</bdi> ← <bdi>{ch.new_article_no ?? '—'}</bdi>
                  </p>
                ) : null}
                {ch.old_status !== ch.new_status ? (
                  <p>
                    الحالة: {STATUS_LABELS[ch.old_status] ?? ch.old_status} ←{' '}
                    {STATUS_LABELS[ch.new_status] ?? ch.new_status}
                  </p>
                ) : null}
                {/* التنبيه الجديد نصُّه كما سيُكتب — بلا عنوانٍ آخر: الشارة فوقه تسمّيه. */}
                {ch.fields.includes('amend_note') && ch.new_amend_note ? <p>{ch.new_amend_note}</p> : null}
                {/* النصّان لا يُعرضان إلا إن تغيّر النصّ: عرضُ نصٍّ واحد
                    مرّتين تحت عنوانَي «الحالي» و«الجديد» يُوهم فرقاً لا وجود له. */}
                {ch.fields.includes('text') ? (
                  <div className="compare-pair">
                    <div>
                      <div className="compare-label">النصّ الحالي</div>
                      <p>{ch.old_text}</p>
                    </div>
                    <div>
                      <div className="compare-label">النصّ الجديد</div>
                      <p>{ch.new_text}</p>
                    </div>
                  </div>
                ) : null}
              </div>
            ))}

          {detailed && diff.changes_truncated > 0 ? (
            <p>
              ومواد أخرى متغيّرة لم تُعرَض: <bdi>{formatNumber(diff.changes_truncated)}</bdi>
            </p>
          ) : null}
        </div>

        <div className="modal-foot">
          <Button size="sm" onClick={onApply}>اعتماد</Button>
          <Button variant="outline" size="sm" onClick={onCancel}>إلغاء</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
