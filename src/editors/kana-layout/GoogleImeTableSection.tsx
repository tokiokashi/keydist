import { useMemo, useState } from 'react';
import { googleImeRomajiTable } from '#input/layouts/google-ime-romaji-table.ts';
import type { PhysicalKeyboardStandard } from '#input/shapes/geometry.ts';
import { InfoButton } from '#ui/primitives/info-button.tsx';
import type { FaceLayoutKindFieldsContext } from '../face-layout/FaceLayoutForm.tsx';
import { ProblemList } from '../face-layout/FacePanel.tsx';

/** 句読点と記号のキーの規則を、Google日本語入力が設定の文字に置き換える規則の説明。 */
const PUNCTUATION_RULE =
  'Google日本語入力は、「,」「.」「/」「[」「]」のキーの規則のうち、出力が順に「、」「。」「・」「「」「」」のものを、句読点と記号の設定の文字を出す規則に置き換えます。設定が「、。」と「「」・」でない時は、書き出した文字と違う文字が出ます。';

export interface GoogleImeTableSectionProps extends FaceLayoutKindFieldsContext {
  readonly onDownload: (filename: string, text: string) => void;
}

/** かなの種類の配列を、Google日本語入力のローマ字テーブルとして書き出す欄。 */
export function GoogleImeTableSection({ draft, check, onDownload }: GoogleImeTableSectionProps) {
  const [standard, setStandard] = useState<PhysicalKeyboardStandard>('ansi');
  const [copyResult, setCopyResult] = useState<'copied' | 'failed' | undefined>(undefined);
  const content = check.content;
  const result = useMemo(() => (content?.kind === 'kana' ? googleImeRomajiTable(content, standard) : undefined), [content, standard]);
  const text = result?.ok === true ? result.text : undefined;

  const copy = async () => {
    if (text === undefined) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopyResult('copied');
    } catch {
      setCopyResult('failed');
    }
  };

  return (
    <details className="face-layout-json" data-google-ime-table>
      <summary>Google日本語入力のローマ字テーブルの書き出し</summary>
      <label className="face-layout-inline kana-layout-table-standard">
        キーボードの規格
        <select
          value={standard}
          data-google-ime-standard
          onChange={(event) => {
            setStandard(event.currentTarget.value as PhysicalKeyboardStandard);
            setCopyResult(undefined);
          }}
        >
          <option value="ansi">ANSI（US）</option>
          <option value="jis">JIS</option>
        </select>
      </label>
      {result?.ok === false ? (
        <>
          <p className="face-layout-error" role="alert" data-google-ime-result="error">
            この形式で表せない面があるため、書き出せません。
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
          onClick={() => text !== undefined && onDownload(`${draft.name.trim() || 'かな配列'}.txt`, text)}
        >
          ファイルに保存する
        </button>
        {copyResult === 'copied' ? <span className="face-layout-note">コピーしました</span> : null}
        {copyResult === 'failed' ? <span className="face-layout-warning">コピーできませんでした。上の欄から選んでコピーしてください</span> : null}
      </div>
    </details>
  );
}
