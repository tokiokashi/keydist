import { useMemo, useState } from 'react';
import { googleImeRomajiTable } from '#input/layouts/google-ime-romaji-table.ts';
import type { PhysicalKeyboardStandard } from '#input/shapes/geometry.ts';
import { InfoButton } from '#ui/primitives/info-button.tsx';
import { DEFAULT_FILE_NAME, type FaceLayoutKindFieldsContext } from '../face-layout/FaceLayoutForm.tsx';
import { ProblemList } from '../face-layout/FacePanel.tsx';

/** 句読点と記号のキーの規則を、Google日本語入力が設定の文字に置き換える規則の説明。 */
const PUNCTUATION_RULE =
  'Google日本語入力は、「,」「.」「/」「[」「]」の文字を送るキーについて、テーブルに規則が無い時と、規則の出力が順に読点・句点・中黒・開き鉤括弧・閉じ鉤括弧の時に、句読点と記号の設定の文字を出します。句読点の設定が読点と句点の組でない時と、記号の設定が鉤括弧と中黒の組でない時は、書き出した文字と違う文字が出ます。';

export interface GoogleImeTableSectionProps extends FaceLayoutKindFieldsContext {
  readonly onDownload: (filename: string, text: string) => void;
}

/** かなの種類の配列を、Google日本語入力のローマ字テーブルとして書き出す欄。 */
export function GoogleImeTableSection({ draft, check, onDownload }: GoogleImeTableSectionProps) {
  const [standard, setStandard] = useState<PhysicalKeyboardStandard>('ansi');
  // コピーの結果は、コピーした時のテーブルと今のテーブルが同じ間だけ出す
  const [copied, setCopied] = useState<{ readonly text: string; readonly ok: boolean } | undefined>(undefined);
  const content = check.content;
  const result = useMemo(() => (content?.kind === 'kana' ? googleImeRomajiTable(content, standard) : undefined), [content, standard]);
  const text = result?.ok === true ? result.text : undefined;
  const copyResult = copied !== undefined && copied.text === text ? (copied.ok ? 'copied' : 'failed') : undefined;

  const copy = async () => {
    if (text === undefined) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied({ text, ok: true });
    } catch {
      setCopied({ text, ok: false });
    }
  };

  return (
    <details className="face-layout-json" data-google-ime-table>
      <summary>Google日本語入力のローマ字テーブルの書き出し</summary>
      <label className="face-layout-inline kana-layout-table-standard">
        キーボードの規格
        <select value={standard} data-google-ime-standard onChange={(event) => setStandard(event.currentTarget.value as PhysicalKeyboardStandard)}>
          <option value="ansi">ANSI（US）</option>
          <option value="jis">JIS</option>
        </select>
      </label>
      {result?.ok === false ? (
        <>
          <p className="face-layout-error" role="alert" data-google-ime-result="error">
            この形式で表せない打ち方があるため、書き出せません。
          </p>
          <ProblemList problems={result.problems} severity="error" />
        </>
      ) : null}
      {result?.ok === false ? null : (
        <div className="kana-layout-table-field">
          <div className="face-layout-label-row">
            書き出すテーブル
            <InfoButton name="句読点と記号のキー" description={PUNCTUATION_RULE} />
          </div>
          <textarea
            rows={8}
            readOnly
            spellCheck={false}
            aria-label="書き出すテーブル"
            value={text ?? ''}
            placeholder="誤りが無くなると、ここにテーブルが出ます"
            data-google-ime-text
          />
        </div>
      )}
      <div className="face-layout-actions">
        <button type="button" data-google-ime-copy disabled={text === undefined} onClick={() => void copy()}>
          コピーする
        </button>
        <button
          type="button"
          data-google-ime-download
          disabled={text === undefined}
          onClick={() => text !== undefined && onDownload(`${draft.name.trim() || DEFAULT_FILE_NAME.kana}.txt`, text)}
        >
          ファイルに保存する
        </button>
        {copyResult === 'copied' ? <span className="face-layout-note">コピーしました</span> : null}
        {copyResult === 'failed' ? <span className="face-layout-warning">コピーできませんでした。上の欄から選んでコピーしてください</span> : null}
      </div>
    </details>
  );
}
