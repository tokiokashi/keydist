import { Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { ComparisonBody, type ComparisonRowContext } from '#analyzers/comparison/definition.tsx';
import { comparisonDefinition, type ComparisonExtracted, type ComparisonRow } from '#analyzers/comparison/extract.ts';
import { DEFAULT_COMPARISON_OPTIONS, type ComparisonOptions } from '#analyzers/comparison/options.ts';
import { COMPARISON_PANE_META } from '#analyzers/comparison/pane-meta.ts';
import { TextLanguageProvider } from '#analyzers/text-language-context.tsx';
import type { ExtractionRequestState } from '#engine/engine-requests.ts';
import type { EngineSetMemberInput } from '#engine/request.ts';
import type { LayoutDraftMeasureRequest, UserLayoutDraft } from '#input/layouts/layout-draft.ts';
import { setPaneConditionScope } from '#hosts/shared/changed-condition.ts';
import { nonDefaultConditionRows, summarizeNonDefaultConditions, traceConditionSummary } from '#hosts/shared/condition-summary.ts';
import { describeEngineRequestError } from '#hosts/shared/pane-status.ts';
import { isWaitingForReading } from '#hosts/shared/reading-evaluation.ts';
import { useAnalyzerSetPane } from '#hosts/shared/use-analyzer-set-pane.ts';
import { sharedEngineComputer } from '../standalone/engine-computer.ts';
import { draftCatalog, layoutMember } from './draft-measure.ts';
import type { DraftMeasureEnvironment } from './use-draft-measure-environment.ts';
import './layout-draft-measure.css';

/** 下書きの変更を測り直すまで待つ時間。入力のたびに計算を出し直さない。 */
const DRAFT_SETTLE_MS = 400;

const NO_MEMBERS: readonly EngineSetMemberInput[] = [];

const SAVED_KEY = 'saved';
const DRAFT_KEY = 'draft';

const ROW_CONTEXT: ReadonlyMap<string, ComparisonRowContext> = new Map([
  [SAVED_KEY, { targetKey: SAVED_KEY, label: '保存済み', fullName: '保存済み' }],
  [DRAFT_KEY, { targetKey: DRAFT_KEY, label: '編集中', fullName: '編集中' }],
]);

/**
 * 同じ配列の下書きの変化は、止まってから渡す。編集する配列が替わった時は待たずに渡す。
 * 下書きの中身は、編集欄が変更の無い間は同じ参照で渡すので、参照で比べる。
 */
function useSettledDraft(savedLayoutId: string | undefined, draft: UserLayoutDraft | undefined): UserLayoutDraft | undefined {
  const [settled, setSettled] = useState({ savedLayoutId, draft });
  const sameLayout = settled.savedLayoutId === savedLayoutId;
  const settledContent = settled.draft?.content;
  const content = draft?.content;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 下書きの入れ物は描画のたびに作り直されるので、待ち始めるかは中身の参照で決める。中身が同じ間の入れ物の違いでは待ち直さない
  useEffect(() => {
    if (!sameLayout || settledContent === content) return undefined;
    const timer = setTimeout(() => setSettled({ savedLayoutId, draft }), DRAFT_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [sameLayout, settledContent, content, savedLayoutId]);
  if (!sameLayout) {
    setSettled({ savedLayoutId, draft });
    return draft;
  }
  return settled.draft;
}

/** 1件の対象を測った結果を、表の行にする。まだ値が無い間は行を持たず、表が計算中と出す。 */
function rowOf(state: ExtractionRequestState<ComparisonExtracted>, key: string): ComparisonRow | undefined {
  if (state.status !== 'ready' && state.status !== 'stale') return undefined;
  const row = state.value.extracted.rows[0];
  return row === undefined ? undefined : { ...row, targetKey: key };
}

export interface LayoutDraftMeasureProps {
  readonly env: DraftMeasureEnvironment;
  readonly request: LayoutDraftMeasureRequest;
}

/**
 * 編集中の配列の下書きを、保存済みの版と並べて測る表。列と値は比較表と同じで、保存済みの版を基準にした割合を添える。
 * 下書きは、保存済みの配列と同じidのまま中身だけを差し替えたカタログで測る（`draft-measure.ts`）。
 * テキスト・条件・計算の窓口は単体ページと同じものを使う。
 */
export function LayoutDraftMeasure({ env, request }: LayoutDraftMeasureProps) {
  const { ready, assets, catalog, overrides, evaluation } = env;
  const { savedLayoutId } = request;
  const draft = useSettledDraft(savedLayoutId, request.draft);
  const text = evaluation.text;
  const active = ready && !isWaitingForReading(evaluation.state);
  const [options, setOptions] = useState<ComparisonOptions>(DEFAULT_COMPARISON_OPTIONS);

  const savedMembers = useMemo(
    () => (savedLayoutId === undefined ? NO_MEMBERS : [layoutMember(savedLayoutId, catalog, overrides, text)]),
    [savedLayoutId, catalog, overrides, text],
  );
  const draftMembers = useMemo(() => {
    const built = draft === undefined ? undefined : draftCatalog(assets, savedLayoutId, draft);
    return built === undefined ? NO_MEMBERS : [layoutMember(built.layoutId, built.catalog, overrides, text)];
  }, [draft, assets, savedLayoutId, overrides, text]);

  // 比較表の抽出の値は解析設定に依らないので、既定の解析設定で依頼する
  const saved = useAnalyzerSetPane(
    sharedEngineComputer,
    comparisonDefinition,
    DEFAULT_COMPARISON_OPTIONS,
    savedMembers,
    active && savedMembers.length > 0,
  );
  const drafted = useAnalyzerSetPane(
    sharedEngineComputer,
    comparisonDefinition,
    DEFAULT_COMPARISON_OPTIONS,
    draftMembers,
    active && draftMembers.length > 0,
  );

  // 測った条件。下書きは保存済みの版と同じidなので、配列のレベルの上書きも含めて同じ条件になる
  const resolution = (draftMembers[0] ?? savedMembers[0])?.resolution;
  const shapeName = resolution?.ok ? resolution.input.geometry.name : undefined;
  const conditions = useMemo(() => {
    if (resolution?.ok !== true) return undefined;
    const rows = traceConditionSummary(resolution.input.cascade, catalog.setupCatalog, setPaneConditionScope(text.language));
    return summarizeNonDefaultConditions(nonDefaultConditionRows(rows)) ?? 'すべて既定値';
  }, [resolution, catalog.setupCatalog, text.language]);

  if (!ready) return null;

  // 表の行。依頼そのものが失敗した行は表に置かず、失敗の文を表の上に出す
  const lines = [
    { key: SAVED_KEY, measured: savedMembers.length > 0, state: saved.extraction },
    { key: DRAFT_KEY, measured: draftMembers.length > 0, state: drafted.extraction },
  ].filter((line) => line.measured);
  const order = lines.filter((line) => line.state.status !== 'failed').map((line) => line.key);
  const rows = lines.flatMap((line) => rowOf(line.state, line.key) ?? []);
  const failures = lines.flatMap((line) => (line.state.status === 'failed' ? [describeEngineRequestError(line.state.error)] : []));
  const stale = lines.some((line) => line.state.status === 'stale');
  const hasSaved = savedLayoutId !== undefined;

  return (
    <section className="layout-draft-measure" aria-labelledby="layout-draft-measure-title" data-layout-draft-measure>
      <h3 id="layout-draft-measure-title">{hasSaved ? '保存済みと編集中の数値' : '編集中の数値'}</h3>
      <p className="face-layout-note" data-layout-draft-measure-conditions>
        <span>テキスト: {text.name}</span>
        {shapeName === undefined ? null : <span>物理配列: {shapeName}</span>}
        {conditions === undefined ? null : <span>条件: {conditions}</span>}
        <Link to="/analyzer/comparison">{COMPARISON_PANE_META.name}</Link>
      </p>
      {evaluation.state.kind === 'failed' ? (
        <p className="face-layout-warning" role="status" data-layout-draft-measure-reading="failed">
          読みの辞書を読み込めませんでした。漢字は読みに直さず、打てない文字として数えています
        </p>
      ) : null}
      {draft === undefined ? (
        <p className="face-layout-warning" role="status" data-layout-draft-measure-blocked>
          保存できない入力があるため、編集中の数値を表示していません
        </p>
      ) : null}
      {failures.map((message) => (
        <p key={message} className="face-layout-error" role="alert" data-layout-draft-measure-error>
          {message}
        </p>
      ))}
      {evaluation.state.kind === 'bodyFailed' ? (
        <p className="face-layout-error" role="alert" data-layout-draft-measure-reading="bodyFailed">
          テキストの本文を読み込めなかったため、数値を表示していません
        </p>
      ) : !active ? (
        <p className="layout-draft-measure-busy" aria-busy="true" data-layout-draft-measure-reading="loading">
          読みの辞書を読み込み中…
        </p>
      ) : order.length === 0 ? null : (
        <div className="layout-draft-measure-table" aria-busy={stale || undefined} data-stale={stale || undefined}>
          <TextLanguageProvider value={text.language}>
            <ComparisonBody
              extracted={{ rows }}
              order={order}
              rowContext={ROW_CONTEXT}
              baselineTargetKey={hasSaved ? SAVED_KEY : undefined}
              options={options}
              onOptionsChange={setOptions}
            />
          </TextLanguageProvider>
        </div>
      )}
    </section>
  );
}
