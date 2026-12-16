import { useState, type ReactNode } from 'react';
import { InfoButton } from '#ui/primitives/info-button.tsx';
import { FigureTable, FigureTableSwitch } from '../figure-table-view.tsx';
import { structureDefinition, type StructureExtracted } from './extract.ts';
import { DEFAULT_STRUCTURE_OPTIONS, structureOptions, type StructureOptions } from './options.ts';
import { STRUCTURE_PANE_META } from './pane-meta.ts';
import {
  elementRowsOf,
  elementTableModel,
  formatRate,
  transitionSegmentsOf,
  transitionTableModel,
  type ElementRow,
  type TransitionSegment,
} from './view-model.ts';
import { formatActionCount } from '../unit-words.ts';
import type { AnalyzerSettingsProps, SingleAnalyzerPaneParts, SingleBodyProps } from '../pane-parts.tsx';
import './structure-view.css';

/**
 * 打鍵の構造。
 *
 * `extracted`（`extract.ts` の計算結果）を並べるだけで、数の定義は持たない
 * （docs/architecture.md「可視化は計算しない」）。割合は、抽出が運んだ数どうしの割り算だけを行う。
 * 優劣を示す強調・順位は出さず、量どうしを足し合わせた値も出さない。
 */

const ELEMENT_TITLE = 'Roll・Arpeggio・Redirect';
const TRANSITION_TITLE = 'Chainの中の遷移';

const ELEMENT_READING =
  'Chainは、同じ手が続けて使われるアクションの区間を、条件の「チェーンの区切り」で切った区間です。Roll・Arpeggio・RedirectはChainをまたぎません。' +
  'LongRollは、指の並びが小指から人差し指へ、またはその逆へ、同じ向きに3アクション以上続く区間です。TwoRollは、LongRollに入らない同じ向きの2アクションの組です。' +
  'Arpeggioは、Rollに条件の「アルペジオ」を当てた区間で、既定では親指を含むRollを除きます。Redirectは、3アクションの中で指の並びの向きが真ん中のアクションで反転する所です。' +
  '割合は、全アクションのうち、その要素に入るアクションの数です。同じアクションが2つの区間に入っても1回だけ数えます。Redirectの割合は、真ん中の折り返しのアクションだけを数えます。' +
  'LongRollの最後のアクションが、逆向きのTwoRollの最初のアクションになることがあります。そのアクションは1回だけ数えるので、Rollが覆う割合はLongRollとTwoRollの割合の和以下になります。';

const TRANSITION_READING =
  'Chainの中の隣り合う2アクションを、指の並びで向きに分けます。小指から人差し指・親指へ向かう遷移が内向き、その逆が外向きです。' +
  '同じ手のキーを2つ以上押すアクションでは、押したキーの組ごとに向きを見て、向きが1つに決まらない遷移を混在に数えます。' +
  'チェーンの区切りが既定の時、親指以外の指が同じ指で別のキーへ動くアクションでChainが切れます。そのため同じ指に残るのは、主に同じキーの連打と親指の遷移で、比較表の同指とは数える範囲が違います。';

function Heading({ title, description, action }: { readonly title: string; readonly description: string; readonly action?: ReactNode }) {
  return (
    <div className="structure-heading">
      <h3>{title}</h3>
      <InfoButton name={title} description={description} />
      {action}
    </div>
  );
}

function Values({ rows }: { readonly rows: readonly { readonly id: string; readonly label: string; readonly text: string }[] }) {
  return (
    <dl className="structure-values">
      {rows.map((row) => (
        <div key={row.id} className="structure-item" data-structure-value={row.id}>
          <dt>{row.label}</dt>
          <dd>{row.text}</dd>
        </div>
      ))}
    </dl>
  );
}

function ElementFigure({ rows }: { readonly rows: readonly ElementRow[] }) {
  return (
    <figure className="structure-elements" data-structure-figure="elements">
      <figcaption>アクションに占める割合</figcaption>
      <div className="structure-element-rows">
        {rows.map((row) => (
          <div key={row.id} className="structure-element-row" data-structure-element={row.id} title={`${row.rateLabel}: ${row.strokes}アクション`}>
            <span className="structure-element-label">{row.rateLabel}</span>
            <span className="structure-element-track">
              {row.rate === 0 ? null : <span className="structure-element-fill" style={{ width: `${row.rate * 100}%` }} />}
            </span>
            <span className="structure-element-rate">{formatRate(row.rate)}</span>
            <span className="structure-element-count">{row.count}件</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

function TransitionFigure({ segments, total }: { readonly segments: readonly TransitionSegment[]; readonly total: number }) {
  return (
    <figure className="structure-transitions" data-structure-figure="transitions">
      <figcaption>遷移の向きの内訳</figcaption>
      {total === 0 ? (
        <p className="structure-empty">Chainの中の遷移はありません。</p>
      ) : (
        <>
          <div
            className="structure-transition-bar"
            role="img"
            aria-label={segments.map((segment) => `${segment.label} ${formatRate(segment.share)}`).join('、')}
          >
            {segments.map((segment) =>
              segment.count === 0 ? null : (
                <span
                  key={segment.id}
                  className={`structure-transition-segment structure-transition-${segment.id}`}
                  style={{ width: `${segment.share * 100}%` }}
                  title={`${segment.label}: ${segment.count}`}
                />
              ),
            )}
          </div>
          <ul className="structure-transition-legend">
            {segments.map((segment) => (
              <li key={segment.id} data-structure-transition={segment.id}>
                <i className={`structure-transition-swatch structure-transition-${segment.id}`} />
                <span className="structure-transition-label">{segment.label}</span>
                <span className="structure-transition-count">{segment.count}</span>
                <span className="structure-transition-share">{formatRate(segment.share)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </figure>
  );
}

export function StructureBody({ extracted }: SingleBodyProps<StructureExtracted, StructureOptions>) {
  /** 図の値を表で読む表示にしているか。図ごとに持ち、保存しない */
  const [elementsAsTable, setElementsAsTable] = useState(false);
  const [transitionsAsTable, setTransitionsAsTable] = useState(false);
  const { aggregate } = extracted;
  const elements = elementRowsOf(extracted);
  const segments = transitionSegmentsOf(extracted);
  const empty = aggregate.strokeCount === 0;
  return (
    <div className="structure-feature" data-react-feature="structure">
      <section className="structure-section">
        <Heading
          title={ELEMENT_TITLE}
          description={ELEMENT_READING}
          action={<FigureTableSwitch pressed={elementsAsTable} onToggle={() => setElementsAsTable((current) => !current)} target={ELEMENT_TITLE} />}
        />
        <Values
          rows={[
            { id: 'strokes', label: 'アクション', text: formatActionCount(aggregate.strokeCount) },
            { id: 'any-roll', label: 'Rollが覆う割合', text: empty ? '—' : formatRate(aggregate.roll.anyRoll.rate) },
            {
              id: 'arpeggio-mean',
              label: 'Arpeggioの平均の長さ',
              text: aggregate.arpeggio.spans === 0 ? '—' : `${aggregate.arpeggio.meanSpanLength.toFixed(2)}アクション`,
            },
          ]}
        />
        {elementsAsTable ? <FigureTable model={elementTableModel(elements)} /> : <ElementFigure rows={elements} />}
      </section>
      <section className="structure-section">
        <Heading
          title={TRANSITION_TITLE}
          description={TRANSITION_READING}
          action={
            <FigureTableSwitch pressed={transitionsAsTable} onToggle={() => setTransitionsAsTable((current) => !current)} target={TRANSITION_TITLE} />
          }
        />
        <Values rows={[{ id: 'transitions', label: '遷移の数', text: String(aggregate.directionalTransitions.total) }]} />
        {transitionsAsTable ? (
          <FigureTable model={transitionTableModel(segments)} />
        ) : (
          <TransitionFigure segments={segments} total={aggregate.directionalTransitions.total} />
        )}
      </section>
    </div>
  );
}

/** 設定できる項目は無い。 */
export function StructureSettings(_props: AnalyzerSettingsProps<StructureOptions>) {
  return <p className="structure-empty">このAnalyzerに解析設定はありません。</p>;
}

/** ペインに渡すもの（`analyzers/pane-parts.tsx`）。 */
export const structureAnalyzer = {
  definition: structureDefinition,
  ...STRUCTURE_PANE_META,
  Body: StructureBody,
  Settings: StructureSettings,
  defaultOptions: DEFAULT_STRUCTURE_OPTIONS,
  urlOptions: structureOptions,
} satisfies SingleAnalyzerPaneParts<StructureOptions, StructureExtracted>;
