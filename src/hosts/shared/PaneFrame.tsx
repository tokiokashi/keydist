import { useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { EngineRequestState } from '#engine/request.ts';
import { describeEngineRequestError, engineRequestErrorDetail, paneStatusLabel, TRACE_ERRORS_SENTENCE } from './pane-status.ts';
import type { ConditionHeaderInfo, ConditionSummaryRow, ConditionTargetDiff } from './condition-summary.ts';
import { ConditionSummary } from './ConditionSummary.tsx';
import { isWaitingForReading, type ConditionProvenanceItem, type PaneReadingState } from './reading-evaluation.ts';
import type { ConditionEditorContext } from './ConditionEditor.tsx';
import { ErrorDetails } from './ErrorDetails.tsx';
import { PaneErrorBoundary } from './PaneErrorBoundary.tsx';
import { PaneHeaderLeadContext, PaneNameInLeadContext } from './pane-name-in-lead.ts';
import { useStatusBadgeFit } from './use-status-badge-fit.ts';
import { InfoButton, type InfoHelp } from '#ui/primitives/info-button.tsx';
import type { PaneOptionsBindingControl, PaneTargetBindingControl } from './panes/pane-environment.ts';
import { BindingGlyph, PaneMenu, SettingsIcon, type PaneMenuItem } from './PaneHeaderParts.tsx';
import { OPTIONS_SHARED_RESET_TITLE } from './options-binding.ts';
import { FloatingWindow } from './FloatingWindow.tsx';
import { FigureSettingsWindowContext, type FigureSettingsWindowProps } from '#ui/primitives/figure-settings.tsx';
import './pane-frame.css';

/**
 * ペインの枠（docs/architecture.md「ペイン」「Analyzerがペインに渡すもの」）。
 *
 * 見出しは個別画面が「Analyzer名 ⓘ / 対象 / 解析設定」、Workspaceのペインは末尾に⋯が付く。
 * Workspaceのペインは、名前とⓘを見出しの先頭（`PaneHeaderLeadContext`。つかみ所の絵と名前とⓘ）に出す
 * （`PaneNameInLeadContext`がtrue）。この時は枠の中の名前の行を出さず、読み上げ用の見出し（h2）は視覚的に隠して残す。
 * 見出しは先頭・対象・連動・条件・解析設定・⋯の1行で、状態バッジも入る。条件は1行に畳んだ形
 * （`ConditionSummary`の`compact`）で見出しに入れ、別の行にしない。
 * 狭いペインは、まず先頭の名前、次に対象の選択を縮めて1段のまま保ち、どちらも最小幅まで縮めても入らない幅（19.4rem以下。
 * スマホ幅の縦積みを含む）で、先頭を1段目、対象・条件・解析設定・⋯を2段目に置く（`pane-frame.css`）。
 * ⋯の無い個別画面は、固定する見出しを薄く保つため狭くても1行のまま。
 *
 * Analyzerから受け取るのは名前・短い説明・本体・解析設定のcomponentだけで、置く場所はここが決める。
 * engineの依頼を購読して本体へ渡す値を用意するのは呼び出し側（`hosts/<host>`）の仕事で、
 * このcomponentは「今の状態をどう見せるか」だけを担当する。
 */
export interface PaneFrameProps {
  /** Analyzer名。 */
  readonly name: string;
  /** Analyzerの短い説明。見出しのⓘで出す。 */
  readonly description: string;
  /** 短い説明に収まらない説明。あれば見出しのⓘはモーダルを開く。 */
  readonly help?: InfoHelp | undefined;
  /**
   * 本体の推奨幅 [rem]（`analyzers/recommended-width.ts`）。ペインがこれより広い時、本体はここで止まって中央に寄る。
   * 狭い時は効かず、ペインの幅に縮む。
   */
  readonly recommendedWidthRem: number;
  /** 個別画面ではペインのAnalyzer名がページのh1になる。Workspaceでは2、トップの節の中に置く時は3。 */
  readonly headingLevel?: 1 | 2 | 3 | undefined;
  /**
   * 読み上げ用の名前に添える対象の名前（「Bigram Flow — QWERTY」）。Workspaceでは
   * 解析設定の小窓にも出す（どのペインの設定か分かるように）。
   */
  readonly targetName?: string | undefined;
  /**
   * 見出しを文脈バーの下に固定する（個別画面）。図を下までスクロールしても対象と解析設定を変えられる。
   * Workspaceのペインは自分の枠の中でスクロールするので固定しない。
   */
  readonly stickyHeader?: boolean | undefined;
  /** 見出しの対象の欄（単一対象の選択、集合の要約とその選択）。 */
  readonly target: ReactNode;
  /** 見出しの対象の欄の隣に足す部品（Analyzerの`HeaderControl`をホストが値と結んだもの）。 */
  readonly targetExtra?: ReactNode;
  /** 対象が連動の組に従っているか固定かの表示と選択。Workspaceのペインだけが渡す。 */
  readonly targetBinding?: PaneTargetBindingControl | undefined;
  /** 解析設定が共有に従っているか、このペインだけかの表示と切り替え。小窓の先頭に出す。Workspaceのペインだけが渡す。 */
  readonly optionsBinding?: PaneOptionsBindingControl | undefined;
  /**
   * 解析設定のcomponent（Analyzerの`Settings`をホストが値と結んだもの）。渡さない枠（解析設定を持たない画面）は、
   * 見出しの「解析設定」ボタンと小窓を出さない。
   */
  readonly settings?: ReactNode;
  /** Workspaceのペインでは、小窓にペイン名を出す。個別画面ではページに1枚なので出さない。 */
  readonly showPaneNameInSettings?: boolean | undefined;
  /**
   * 本体の操作で開く小窓（キーの詳細）。解析設定の小窓と同じく、ペイン名を受け取って出す（Workspaceだけ名前が渡る）。
   * 本体を呼べる間だけ`undefined`以外を返す。
   */
  readonly floating?: ((paneName: string | undefined) => ReactNode) | undefined;
  /** ⋯のメニュー。空なら⋯を出さない（個別画面は出さない。Workspaceのペインが使う）。 */
  readonly menuItems?: readonly PaneMenuItem[] | undefined;
  /** 見出しの右端に置く操作（個別画面の「Workspaceに追加」）。⋯と同じ位置に出す。 */
  readonly headerAction?: ReactNode | undefined;
  /**
   * 解析設定をAnalyzerの既定値（`defaultOptions`）へ戻す。解析設定の小窓のヘッダーに「すべて初期化」を出す。
   * 戻す先は個別画面でもWorkspaceでも既定値で、URLで開いた時の値や保存した値へは戻さない。
   */
  readonly onResetOptions?: (() => void) | undefined;
  /**
   * 資産（保存済みの配列・Setup）の読み込みが済んでいるか。省略はtrue。falseの間は状態のバッジを出さない。
   * 読み込み前の状態は保存済みの結果が無いだけなので、「未計算」と出すと誤解を招く。
   * 読み込み後にバッジが消えて見出しの並びが動くこともなくなる（済むまで出さない）。
   */
  readonly assetsReady?: boolean | undefined;
  /** 対象の実体（配列・物理配列・指の割り当て）の名前。解決前（読み込み中）は省略する。 */
  readonly header?: ConditionHeaderInfo | undefined;
  /** Traceに効く条件の一覧。 */
  readonly conditionRows: readonly ConditionSummaryRow[];
  /** 条件のモーダルが全体のレベルの条件を書き換えるための手持ち。 */
  readonly conditionEditor: ConditionEditorContext;
  /** 条件の要約を読むだけにする（`ConditionSummary`の`readOnly`）。 */
  readonly conditionReadOnly?: boolean | undefined;
  /** 数値の出どころとして条件の要約に添える項目（読みの辞書の名前と版など）。条件の設定値ではないので、行とは別に渡す。 */
  readonly conditionProvenance?: readonly ConditionProvenanceItem[] | undefined;
  /**
   * 漢字を読みに直す段の状態。`loading` の間は本体を出さず、読み込み中だけを出す
   * （漢字を打てない文字に数えた暫定の数値を、読みに直した数値と取り違えないため）。
   * `failed` の間は本体を出したまま、漢字を読みに直していないことを伝える。
   */
  readonly reading?: PaneReadingState | undefined;
  /**
   * 計算の入力を器が用意している間の文（テキストの組の本文を取得中、など）。ある間は本体を出さず、この文だけを出す。
   * 用意が済むまで計算を依頼しないので、途中の値は出ない。
   */
  readonly preparing?: string | undefined;
  /** 複数の対象を持つペインの、対象ごとの差（`conditionRows`は共通の条件）。 */
  readonly conditionTargetDiffs?: readonly ConditionTargetDiff[] | undefined;
  /** 抽出の依頼の現在の状態。値そのもの（`value`）は本体側で使うので、ここでは見ない。 */
  readonly engineState: EngineRequestState<unknown>;
  /** 枠の要素。画面に入っているかを知るのに使う。 */
  readonly frameRef?: RefObject<HTMLElement | null> | undefined;
  /** 画面に入るまで計算を始めないペインが、まだ入っていなくて待っている。本体の欄に、見ると計算することを出す。 */
  readonly waitingForScreen?: boolean | undefined;
  /** Trace生成段の診断（配列定義の不備等）。値として表示する。 */
  readonly traceErrors?: readonly string[] | undefined;
  /** 共有リンクを開いた時に、取り込めなかったものを伝える文（解析設定・対象）。 */
  readonly linkNotices?: readonly string[] | undefined;
  /**
   * ペイン全体で対象が空の時に出すもの（対象を選ぶボタン等）。これがある間は本体を呼ばない。
   * 選べば分かる結果（「選ぶと表が出る」等）の説明は置かない。
   */
  readonly emptyContent?: ReactNode | undefined;
  /**
   * 本体。描ける値がそろってから渡す。`undefined`の間（計算中で前の結果も無い）は枠が計算中と出す。
   */
  readonly children?: ReactNode | undefined;
}

/**
 * 状態のバッジ。見出しの幅に文字が入る時だけ文字（`asText`）、入らない時は点で出す
 * （Workspaceのペインも個別画面も、`use-status-badge-fit.ts`が測る。`pane-frame.css`）。
 * 状態の文は文字の要素とtitleに残すので、点でも読み上げとホバーで分かる。
 */
function StatusBadge({
  status,
  label,
  asText = false,
}: {
  readonly status: EngineRequestState<unknown>['status'];
  readonly label: string;
  readonly asText?: boolean;
}) {
  return (
    <span className="pane-status-badge" data-status={status} data-text={asText || undefined} title={label}>
      <span className="pane-status-badge-text">{label}</span>
    </span>
  );
}

/** 解析設定の小窓の先頭で、設定の持ち方を切り替える（対象の固定と同じく、持ち方を明示して選ぶ）。 */
function OptionsBindingSwitch({ control }: { readonly control: PaneOptionsBindingControl }) {
  return (
    <div className="settings-window-binding" data-options-binding={control.shared ? 'shared' : 'own'}>
      <fieldset className="plain-group settings-window-binding-choices" aria-label="設定の持ち方">
        <button type="button" aria-pressed={control.shared} className="settings-window-binding-choice" onClick={() => control.onChange(true)}>
          共有に従う
        </button>
        <button type="button" aria-pressed={!control.shared} className="settings-window-binding-choice" onClick={() => control.onChange(false)}>
          このペインだけ
        </button>
      </fieldset>
      <p className="settings-window-binding-note">
        {control.shared ? '同じAnalyzerの共有に従うペインと、設定が一緒に変わります' : 'このペインの設定は、他のペインに合わせて変わりません'}
      </p>
    </div>
  );
}

export function PaneFrame({
  name,
  description,
  help,
  recommendedWidthRem,
  headingLevel = 2,
  stickyHeader = false,
  targetName,
  target,
  targetExtra,
  targetBinding,
  optionsBinding,
  settings,
  assetsReady = true,
  showPaneNameInSettings = false,
  floating,
  menuItems = [],
  headerAction,
  onResetOptions,
  header,
  conditionRows,
  conditionEditor,
  conditionReadOnly = false,
  conditionTargetDiffs,
  conditionProvenance,
  reading,
  preparing,
  engineState,
  frameRef,
  waitingForScreen = false,
  traceErrors,
  linkNotices,
  emptyContent,
  children,
}: PaneFrameProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  // 前の結果が無い計算中は、本文が「計算中…」を出している。見出しにも出すと重複し、
  // バッジの幅の分だけ対象ボタンが動いて、計算が済むと戻る。前の結果を表示している間と失敗は見出しで伝える
  const bodyShowsBusy = engineState.status === 'computing' && children === undefined;
  const readingLoading = isWaitingForReading(reading);
  // 配列の表を取得している間は、失敗ではなく読み込み中として出す
  const layoutLoadingMessage =
    engineState.status === 'failed' &&
    engineState.error.kind === 'resolution' &&
    engineState.error.error.kind === 'layout-table' &&
    engineState.error.error.status === 'loading'
      ? describeEngineRequestError(engineState.error)
      : undefined;
  const statusLabel =
    emptyContent === undefined && assetsReady && !bodyShowsBusy && !readingLoading && preparing === undefined && layoutLoadingMessage === undefined
      ? paneStatusLabel(engineState.status)
      : '';
  const errorMessage =
    emptyContent === undefined && engineState.status === 'failed' && layoutLoadingMessage === undefined
      ? describeEngineRequestError(engineState.error)
      : undefined;
  const paneName = targetName === undefined ? name : `${name} — ${targetName}`;
  const Heading = headingLevel === 1 ? 'h1' : headingLevel === 3 ? 'h3' : 'h2';
  const nameInLead = useContext(PaneNameInLeadContext);
  const headerLead = useContext(PaneHeaderLeadContext);
  // 文字で出せるかを見出しの実際の幅から測る。先頭を持つ見出し（Workspaceのペイン）と、名前の行に出す個別画面の見出しが対象
  const badgeAsText = useStatusBadgeFit(headerRef, statusLabel !== '' && (!nameInLead || headerLead !== null));

  // 固定した見出しの下端（文脈バーの高さを含む）をCSS変数で公開する。本体の中で固定する要素（帯グラフの凡例）が、見出しの下に位置を合わせられる。
  // 固定しない見出し（Workspaceのペイン）では公開しない（本体を載せる入れ物の上端に合わせるので、値が無い間はCSS側の既定0）。
  useEffect(() => {
    const header = headerRef.current;
    if (!stickyHeader || header === null) return undefined;
    const root = document.documentElement;
    const publish = () => {
      const top = Number.parseFloat(getComputedStyle(header).top);
      root.style.setProperty('--sticky-header-bottom', `${(Number.isFinite(top) ? top : 0) + header.getBoundingClientRect().height}px`);
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(header);
    const bar = document.querySelector('.context-bar');
    if (bar !== null) observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--sticky-header-bottom');
    };
  }, [stickyHeader]);

  // 本体の図の表示の小窓。解析設定の小窓と同じ部品で描き、Workspaceでは同じくペイン名を出す。
  // 関数を毎回作り直さないよう、ペイン名が変わる時だけ作る
  const figureWindowPaneName = showPaneNameInSettings ? paneName : undefined;
  const renderFigureWindow = useCallback(
    (props: FigureSettingsWindowProps) => (
      <FloatingWindow
        open={props.open}
        onClose={props.onClose}
        title={props.title}
        closeLabel={props.closeLabel}
        kind="figure-settings"
        titleHeading
        placement="below-start"
        anchor={props.anchor}
        {...(figureWindowPaneName === undefined ? {} : { paneName: figureWindowPaneName })}
      >
        <div className="option-groups">{props.children}</div>
      </FloatingWindow>
    ),
    [figureWindowPaneName],
  );

  const closeSettings = () => {
    setSettingsOpen(false);
    // 見出しを固定しないペインではボタンが画面外にあり、既定のfocus()はそこまでスクロールしてしまう。
    settingsButtonRef.current?.focus({ preventScroll: true });
  };

  const conditionSummary = (
    <ConditionSummary
      rows={conditionRows}
      header={header}
      targetDiffs={conditionTargetDiffs}
      provenance={conditionProvenance}
      editor={conditionEditor}
      compact={nameInLead}
      readOnly={conditionReadOnly}
    />
  );

  return (
    <section
      ref={frameRef}
      className="pane-frame"
      aria-label={paneName}
      data-pane-status={engineState.status}
      data-name-in-lead={nameInLead || undefined}
      style={{ '--pane-recommended-width': `${recommendedWidthRem}rem` } as CSSProperties}
    >
      <header
        ref={headerRef}
        className="pane-frame-header"
        data-sticky={stickyHeader || undefined}
        data-menu={menuItems.length > 0 || undefined}
        data-action={headerAction !== undefined || undefined}
        data-lead={(nameInLead && headerLead !== null) || undefined}
        data-extra={targetExtra !== undefined || undefined}
      >
        {nameInLead && headerLead !== null ? <div className="pane-frame-lead">{headerLead}</div> : null}
        {nameInLead ? (
          <Heading className="pane-frame-title pane-visually-hidden">{name}</Heading>
        ) : (
          <div className="pane-frame-name">
            <Heading className="pane-frame-title">{name}</Heading>
            <InfoButton name={name} description={description} help={help} />
            {statusLabel ? <StatusBadge status={engineState.status} label={statusLabel} asText={badgeAsText} /> : null}
          </div>
        )}
        <div className="pane-frame-target">
          {target}
          {targetExtra === undefined ? null : <div className="pane-frame-target-extra">{targetExtra}</div>}
          {targetBinding === undefined ? null : (
            <PaneMenu
              paneName={paneName}
              items={targetBinding.items}
              label={`${targetBinding.follows ? `連動 ${targetBinding.groupNumber}` : '固定'}（対象: ${targetBinding.summary}）`}
              title={
                targetBinding.follows
                  ? `連動 ${targetBinding.groupNumber}: 同じ番号のペインと、配列・Setupが一緒に変わります`
                  : '固定: このペインの対象は、他のペインに合わせて変わりません'
              }
              icon={<BindingGlyph kind={targetBinding.follows ? 'link' : 'pin'} number={targetBinding.follows ? targetBinding.groupNumber : undefined} />}
              className="pane-target-binding"
              data={{ 'data-follows': String(targetBinding.follows) }}
            />
          )}
          {nameInLead ? conditionSummary : null}
          {nameInLead && statusLabel ? <StatusBadge status={engineState.status} label={statusLabel} asText={badgeAsText} /> : null}
        </div>
        {settings === undefined ? null : (
          <button
            ref={settingsButtonRef}
            type="button"
            className="pane-settings-button"
            aria-label="解析設定"
            aria-expanded={settingsOpen}
            onClick={() => (settingsOpen ? closeSettings() : setSettingsOpen(true))}
          >
            <SettingsIcon />
            <span className="pane-settings-button-text">解析設定</span>
          </button>
        )}
        {menuItems.length === 0 && headerAction === undefined ? null : (
          <div className="pane-frame-menu">
            {menuItems.length === 0 ? null : <PaneMenu paneName={paneName} items={menuItems} />}
            {headerAction}
          </div>
        )}
      </header>

      {settings === undefined ? null : (
        <FloatingWindow
          open={settingsOpen}
          onClose={closeSettings}
          titleHeading
          anchor={settingsButtonRef.current}
          {...(onResetOptions === undefined ? {} : { onReset: onResetOptions })}
          {...(optionsBinding?.shared ? { resetTitle: OPTIONS_SHARED_RESET_TITLE } : {})}
          {...(showPaneNameInSettings ? { paneName } : {})}
        >
          {optionsBinding === undefined ? null : <OptionsBindingSwitch control={optionsBinding} />}
          {settings}
        </FloatingWindow>
      )}

      {floating?.(showPaneNameInSettings ? paneName : undefined)}

      {nameInLead ? null : conditionSummary}

      {traceErrors && traceErrors.length > 0 ? (
        <div className="pane-trace-errors" role="alert" data-pane-trace-errors="true">
          <p>{TRACE_ERRORS_SENTENCE}</p>
          <ErrorDetails lines={traceErrors} />
        </div>
      ) : null}

      {reading?.kind === 'failed' ? (
        <p className="pane-settings-diagnostics" role="status" data-pane-reading="failed">
          読みの辞書を読み込めませんでした。漢字は読みに直さず、打てない文字として数えています
        </p>
      ) : null}

      {linkNotices?.map((line) => (
        <p key={line} className="pane-settings-diagnostics" role="status" data-pane-link-notice="true">
          {line}
        </p>
      ))}

      {emptyContent !== undefined ? (
        <div className="pane-empty" data-pane-empty="true">
          {emptyContent}
        </div>
      ) : errorMessage ? (
        <div className="pane-error" role="alert" data-pane-error="true">
          <p>{errorMessage}</p>
          {engineState.status === 'failed' ? <ErrorDetails lines={engineRequestErrorDetail(engineState.error)} /> : null}
        </div>
      ) : reading?.kind === 'bodyFailed' ? (
        <div className="pane-error" role="alert" data-pane-error="true" data-pane-reading="bodyFailed">
          <p>テキストの本文を読み込めなかったため、数値を出していません。テキストを開いて、もう一度読み込んでください</p>
        </div>
      ) : layoutLoadingMessage !== undefined ? (
        <p className="pane-busy" aria-busy="true" data-pane-busy="true" data-pane-layout="loading">
          {layoutLoadingMessage}
        </p>
      ) : readingLoading ? (
        <p className="pane-busy" aria-busy="true" data-pane-busy="true" data-pane-reading="loading">
          読みの辞書を読み込み中…
        </p>
      ) : preparing !== undefined ? (
        <p className="pane-busy" aria-busy="true" data-pane-busy="true" data-pane-preparing="true">
          {preparing}
        </p>
      ) : children === undefined && waitingForScreen ? (
        <p className="pane-busy" data-pane-waiting="true">
          表示すると計算します
        </p>
      ) : children === undefined ? (
        <p className="pane-busy" aria-busy="true" data-pane-busy="true">
          計算中…
        </p>
      ) : (
        <PaneErrorBoundary>
          <div className="pane-body" data-pane-stale={engineState.status === 'stale' || undefined}>
            <FigureSettingsWindowContext.Provider value={renderFigureWindow}>{children}</FigureSettingsWindowContext.Provider>
          </div>
        </PaneErrorBoundary>
      )}
    </section>
  );
}
