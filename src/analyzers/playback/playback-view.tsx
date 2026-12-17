import { Fragment, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { FINGER_LABEL } from '#input/shapes/finger-names.ts';
import { keyboardStandardForGeometryId } from '#input/shapes/key-labels.ts';
import { useFigureSettings } from '#ui/primitives/figure-settings.tsx';
import { OptionGroup } from '#ui/primitives/option-fields.tsx';
import { PersonalSpeedLink } from '#ui/primitives/personal-speed-link.tsx';
import type { SingleBodyProps } from '../pane-parts.tsx';
import { RangeSwitch } from '../range-switch.tsx';
import { SegmentationSourceButton } from '../segmentation-source-button.tsx';
import { useTextLanguage } from '../text-language-context.tsx';
import { kanaUnitOf } from '../unit-words.ts';
import type { PlaybackExtracted } from './extract.ts';
import { derivePlaybackFrame } from './frame.ts';
import { playbackCalculationNotes } from './calculation-notes.ts';
import { usePlaybackFields } from './option-fields.tsx';
import type { PlaybackOptions } from './options.ts';
import { PlaybackKeyboard } from './playback-keyboard.tsx';
import { FingerDistanceBars } from './finger-distance-bars.tsx';
import { fingerDistanceRangeTotals, fingerDistanceTotalsAt } from './finger-distance-totals.ts';
import { PlaybackBroadcastProvider, usePlaybackBroadcastStore } from './playback-broadcast.tsx';
import { createPlaybackBroadcast } from './playback-broadcast.ts';
import { PlaybackSetCell } from './playback-set-cell.tsx';
import { usePlaybackSession } from './use-playback-session.tsx';
import { pausePlayback, playbackToggleAction, seekPlayback, startPlayback, stepPlaybackBy, stopPlayback } from './session.ts';
import { PLAYBACK_FIGURE_GROUPS } from './settings-sections.ts';
import { playbackRangeCount, playbackShownRange } from './step-ranges.ts';
import { formatRate, rateChartAxisInsets } from './rate-chart-model.ts';
import { PlaybackRateChart } from './rate-chart.tsx';
import { rateChartTableCaption } from './table-model.ts';
import { FigureTableSwitch } from '../figure-table-view.tsx';
import './playback-view.css';

/**
 * 打鍵再生の本体。再生位置はこのペインのメモリの上だけに持つ（解析設定にも資産にもURLにも入れない）。
 * ペインを開き直す・複製する・再読み込みすると先頭から始まる。
 * 対象・テキスト・構造の条件が変わった時は先頭へ戻す。打鍵の列と構造が変わるので、
 * 前の位置は新しい列の中で同じ場所を指さない。
 * 配列図の表示の小窓で変える表示設定や、解析設定の小窓で変える再生の時間・速度の平均の設定（`options`）を変えた時は、打鍵の列も構造も同じなので、
 * 再生位置を保つ。時間と速度の平均の設定は抽出を作り直すが、同じ入力から作った結果は同じ`basisId`を持つ。
 * 時間の設定を変えた時は、カーソルと再生中かどうかを保ち、今のステップの中の経過時間を、
 * 変える前の進捗率のまま新しい時間表へ写す（`spec/playback-timing.md` §4.0）。
 */

const axisInsets = rateChartAxisInsets();

/** 時間を秒で、小数1桁まで出す。 */
function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}秒`;
}

/** 配列図の見出しのボタンから開く小窓の中身。表示だけが変わる項目を、解析設定の小窓と同じ形のグループで並べる。 */
function PlaybackFigureSettings({
  options,
  onOptionsChange,
}: {
  readonly options: PlaybackOptions;
  readonly onOptionsChange: (next: PlaybackOptions) => void;
}) {
  const fields = usePlaybackFields(options, onOptionsChange);
  return (
    <>
      {PLAYBACK_FIGURE_GROUPS.map((group) => (
        <OptionGroup key={group.id} title={group.title}>
          {group.keys.map((key) => (
            <Fragment key={key}>{fields[key]}</Fragment>
          ))}
        </OptionGroup>
      ))}
    </>
  );
}

function PlaybackBodyInner({
  layout,
  geometry,
  extracted,
  options,
  onOptionsChange,
  segmentation,
  playbackSeek,
  initialCharPosition,
  setTargets,
  setTargetPicker,
}: SingleBodyProps<PlaybackExtracted, PlaybackOptions>) {
  const {
    analysis,
    windowSize,
    timing,
    savedCalibration,
    overheadUse,
    personalSpeedUse,
    schedule,
    rateChart,
    ranges,
    basisId,
    timeTotals,
    overallRates,
    waitUse,
    bunsetsuUse,
    layerDefinitions,
    fingerDistance,
  } = extracted;
  // 打鍵の列は構造解析の結果が持つ同じ列を読む。Traceそのものはメインスレッドへ複製しない
  const trace = useMemo(() => ({ strokes: analysis.strokes, layerDefinitions }), [analysis, layerDefinitions]);
  const total = trace.strokes.length;
  const calculation = playbackCalculationNotes(
    options,
    personalSpeedUse,
    timing.calibration,
    savedCalibration,
    overheadUse,
    waitUse,
    bunsetsuUse !== undefined,
  );
  // 値を設定したのに、分割器を読み込めず時間へ入らない状態
  const bunsetsuWaitUnavailable = options.bunsetsuWaitMs > 0 && segmentation === 'failed';
  const figureSettings = useFigureSettings('配列図');
  const language = useTextLanguage();

  const { session, state, status, update, broadcast, availability } = usePlaybackSession({
    basisId,
    schedule,
    timing,
    analysis,
    strokes: trace.strokes,
    playbackSeek,
    initialCharPosition,
  });

  // 図に出す範囲。選んだ範囲を再生位置が出るまで保ち、出たら再生位置を含む範囲に替える。
  // 再生が範囲の終わりを越えた時、別の画面から位置を指定された時、シークバーや速度の図で範囲の外へ動かした時が、これにあたる
  const [chosenRange, setChosenRange] = useState(0);
  /** 速度グラフを表で読む表示にしているか。保存しない */
  const [rateAsTable, setRateAsTable] = useState(false);
  const shownRange = playbackShownRange(ranges, chosenRange, state.cursor);
  if (shownRange !== chosenRange) setChosenRange(shownRange);
  const rangeStart = ranges.bounds[shownRange] ?? 0;
  const rangeEnd = ranges.bounds[shownRange + 1] ?? total;

  const seekWasPlaying = useRef<boolean | undefined>(undefined);
  const seekId = useId();

  const frame = useMemo(
    () =>
      derivePlaybackFrame({
        layout,
        geometry,
        trace,
        analysis,
        windowSize,
        schedule,
        timing,
        options,
        cursor: state.cursor,
        elapsedMs: state.elapsedMs,
      }),
    [layout, geometry, trace, analysis, windowSize, schedule, timing, options, state.cursor, state.elapsedMs],
  );

  if (total === 0) {
    return (
      <section className="playback-feature" data-react-feature="playback">
        <p className="playback-empty">打てる文字がありません。</p>
      </section>
    );
  }

  const beginSeek = () => {
    if (seekWasPlaying.current !== undefined) return;
    seekWasPlaying.current = state.playing;
    if (state.playing) update(pausePlayback);
  };
  const finishSeek = () => {
    const resume = seekWasPlaying.current;
    seekWasPlaying.current = undefined;
    if (resume) update((previous) => startPlayback(previous, total));
  };

  // 範囲を替えると、その範囲の先頭へ移る
  const switchRange = (index: number) => {
    setChosenRange(index);
    update((previous) => seekPlayback(previous, ranges.bounds[index] ?? 0, total));
  };

  const atEnd = state.cursor >= total;
  // 全部のペインに伝える時は、押したペインだけでなく全部のペインの状態で押せるかを決める（自分の状態は報告より新しい）
  const canPlay = !atEnd || (broadcast !== undefined && availability.canPlay);
  const canStop = !status.atStart || state.playing || (broadcast !== undefined && availability.canStop);
  const toggle = () => {
    if (broadcast === undefined) update((previous) => (previous.playing ? pausePlayback(previous) : startPlayback(previous, total)));
    else broadcast.dispatch(playbackToggleAction(state));
  };
  const stop = () => {
    if (broadcast === undefined) update(stopPlayback);
    else broadcast.dispatch('stop');
  };

  return (
    <section className="playback-feature" data-react-feature="playback">
      {personalSpeedUse === 'missing' ? (
        <p className="playback-notice" data-playback-personal-speed="missing">
          測定した個人速度がありません。個人速度を使わない時間で再生しています。
          <PersonalSpeedLink className="playback-notice-link">個人速度の画面を開く</PersonalSpeedLink>
        </p>
      ) : null}
      {calculation.personalSpeedInUse || calculation.changes.length > 0 || bunsetsuWaitUnavailable ? (
        <p className="playback-notice" data-playback-calculation>
          {calculation.personalSpeedInUse ? <span data-playback-calculation-personal-speed>個人速度で計算しています。</span> : null}
          {calculation.keystrokeOverheadInUse ? (
            <span data-playback-calculation-overhead> 個人速度のうち、文章を打つ速さで測った打鍵の上乗せ（ミリ秒）を足しています。</span>
          ) : null}
          {calculation.simultaneousOverheadInUse ? (
            <span data-playback-calculation-simultaneous> 個人速度のうち、同時押しの上乗せ（ミリ秒）を足しています。</span>
          ) : null}
          {calculation.changes.length > 0 ? (
            <span data-playback-calculation-changes>
              {calculation.personalSpeedInUse ? ' ' : ''}既定と違う設定で計算しています。{calculation.changes.join('、')}
            </span>
          ) : null}
          {bunsetsuUse !== undefined ? (
            <span data-playback-calculation-bunsetsu>
              {' '}
              <SegmentationSourceButton splitter={bunsetsuUse.splitter} origin={bunsetsuUse.origin} />
            </span>
          ) : null}
          {bunsetsuWaitUnavailable ? (
            <span data-playback-calculation-bunsetsu-failed> 文節の区切りに使うデータを読み込めなかったので、文節の区切りの待機は足していません。</span>
          ) : null}
        </p>
      ) : null}
      <fieldset className="plain-group playback-controls" aria-label="打鍵再生の操作">
        <button
          type="button"
          data-playback-action="back"
          disabled={state.playing || state.cursor === 0}
          onClick={() => update((previous) => stepPlaybackBy(previous, -1, total))}
        >
          <span aria-hidden="true">◀</span> 1ステップ戻る
        </button>
        <button type="button" className="playback-primary" data-playback-action="toggle" disabled={!state.playing && !canPlay} onClick={toggle}>
          <span aria-hidden="true">{state.playing ? '⏸' : '▶'}</span> {state.playing ? '一時停止' : '再生'}
        </button>
        <button type="button" data-playback-action="stop" disabled={!canStop} onClick={stop}>
          <span aria-hidden="true">■</span> 停止
        </button>
        <button
          type="button"
          data-playback-action="forward"
          disabled={state.playing || atEnd}
          onClick={() => update((previous) => stepPlaybackBy(previous, 1, total))}
        >
          <span aria-hidden="true">▶</span> 1ステップ進む
        </button>
      </fieldset>

      <RangeSwitch
        index={shownRange}
        count={playbackRangeCount(ranges)}
        start={ranges.chars[shownRange]?.start ?? 0}
        end={ranges.chars[shownRange]?.end ?? 0}
        onChange={switchRange}
      />

      <div className="playback-seek" style={{ '--seek-axis-left': axisInsets.left, '--seek-axis-right': axisInsets.right } as CSSProperties}>
        {/* 数はラベルの横に置き、ラベルとスライダーの名前は「再生位置」のまま保つ（数を名前に入れると、数が変わるたびに読み上げ名が変わる） */}
        <div className="playback-seek-head">
          <label className="playback-seek-label" htmlFor={seekId}>
            再生位置
          </label>
          <span className="playback-position" aria-live="polite" data-playback-position>
            {state.cursor} / {total}ステップ
          </span>
          <span className="playback-position" data-playback-times>
            打鍵時間 <span data-playback-typing-time>{formatSeconds(timeTotals.typingMs)}</span>
            {' / '}総時間 <span data-playback-total-time>{formatSeconds(timeTotals.totalMs)}</span>
          </span>
          <span className="playback-position" data-playback-overall-rates>
            全文の平均 <span data-playback-overall-kana>{formatRate(overallRates.kanaPerSecond)}</span>
            {kanaUnitOf(language)}/秒
            {' / '}
            <span data-playback-overall-actions>{formatRate(overallRates.actionsPerSecond)}</span>アクション/秒
          </span>
        </div>
        <input
          id={seekId}
          type="range"
          data-playback-seek
          min={rangeStart}
          max={rangeEnd}
          step={1}
          value={state.cursor}
          onPointerDown={beginSeek}
          onChange={(event) => {
            // 更新関数はイベントの処理が終わってから呼ばれるので、値は先に読む
            const cursor = Number(event.currentTarget.value);
            update((previous) => seekPlayback(previous, cursor, total));
          }}
          onPointerUp={finishSeek}
          onPointerCancel={finishSeek}
        />
      </div>

      <div className="playback-status" aria-live="polite">
        <div className="playback-status-line">
          {frame.isRomaji ? (
            <span className="playback-romaji" data-playback-romaji>
              <span className="playback-current" data-playback-kana>
                {frame.kanaText}
              </span>
              {frame.romajiInputPreview !== undefined ? null : (
                <span className="playback-typed">
                  打鍵: <code data-playback-typed>{frame.typedText}</code>
                  {frame.plannedText === undefined ? null : (
                    <span className="playback-planned" data-playback-planned>
                      予定: {frame.plannedText}
                    </span>
                  )}
                </span>
              )}
            </span>
          ) : (
            <span className="playback-current" data-playback-current>
              {frame.currentText}
            </span>
          )}
          <span className="playback-attribution">
            帰属: <b data-playback-layer>{frame.layerLabel}</b>
          </span>
          <span className="playback-attribution">
            構造: <b data-playback-structure>{frame.structureLabel}</b>
          </span>
          <span className="playback-attribution">
            指:{' '}
            <b data-playback-fingers>{frame.pressedFingers.length === 0 ? '—' : frame.pressedFingers.map((finger) => FINGER_LABEL[finger]).join('、')}</b>
          </span>
        </div>
        <div className="playback-history" data-playback-history hidden={frame.inputPreview.length === 0}>
          <span className="playback-history-label">入力:</span>
          <span className="playback-history-done" data-playback-history-done>
            {frame.inputPreview.map(
              (segment, index) =>
                segment.kind === 'completed' && (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 入力の単位の位置が識別で、並びは先頭から順に進むだけ
                  <span key={`${segment.kind}-${index}`} className={`playback-input-segment playback-input-${segment.kind}`}>
                    {segment.text}
                  </span>
                ),
            )}
          </span>
          {frame.romajiInputPreview === undefined ? (
            <span className="playback-history-rest" data-playback-history-text>
              {frame.inputPreview.map(
                (segment, index) =>
                  segment.kind !== 'completed' && (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: 入力の単位の位置が識別で、並びは先頭から順に進むだけ
                      key={`${segment.kind}-${index}`}
                      className={`playback-input-segment playback-input-${segment.kind}`}
                      aria-current={segment.kind === 'current' ? 'step' : undefined}
                    >
                      {segment.text}
                    </span>
                  ),
              )}
            </span>
          ) : (
            <span className="playback-history-rest playback-history-rest-romaji" data-playback-history-text>
              {frame.romajiInputPreview.map(
                (segment, index) =>
                  segment.kind === 'current' && (
                    // biome-ignore lint/suspicious/noArrayIndexKey: 入力の単位の位置が識別で、並びは先頭から順に進むだけ
                    <span key={`${segment.kind}-${index}`} className="playback-input-segment playback-input-current" aria-current="step">
                      {segment.romaji === undefined ? (
                        segment.kana
                      ) : (
                        <>
                          <span className="playback-input-typed">{segment.romaji.typed}</span>
                          {segment.romaji.remaining}
                        </>
                      )}
                    </span>
                  ),
              )}
              <span className="playback-history-ahead">
                {frame.romajiInputPreview.map(
                  (segment, index) =>
                    segment.kind === 'planned' && (
                      // biome-ignore lint/suspicious/noArrayIndexKey: 入力の単位の位置が識別で、並びは先頭から順に進むだけ
                      <span key={`${segment.kind}-${index}`} className="playback-input-segment playback-input-planned">
                        {segment.romaji?.remaining ?? segment.kana}
                      </span>
                    ),
                )}
              </span>
            </span>
          )}
        </div>
      </div>

      <div className="playback-figure-heading">
        <h3 className="playback-figure-title">配列図</h3>
        {figureSettings.toggle}
      </div>
      {figureSettings.renderWindow(<PlaybackFigureSettings options={options} onOptionsChange={onOptionsChange} />)}
      <div className="playback-figure-row">
        <div className="playback-figure">
          <PlaybackKeyboard
            layout={layout}
            geometry={geometry}
            standard={keyboardStandardForGeometryId(geometry.id)}
            frame={frame}
            feedback={session.feedback}
            feedbackStyle={options.keyFeedbackStyle}
            scale={options.scale}
          />
        </div>
        {options.showFingerDistance ? (
          <FingerDistanceBars
            current={fingerDistanceTotalsAt(fingerDistance, ranges, shownRange, state.cursor)}
            rangeTotals={fingerDistanceRangeTotals(fingerDistance, ranges, shownRange)}
          />
        ) : null}
      </div>

      {setTargetPicker ?? null}
      {setTargets === undefined ? null : (
        <ul className="playback-set-grid" aria-label="並べた配列の再生">
          {setTargets.map((figure) => (
            <li key={figure.key} className="playback-set-cell" data-playback-set-target={figure.key} data-state={figure.state.status}>
              <p className="playback-set-name" title={figure.fullName}>
                {figure.label}
              </p>
              {figure.differences.length === 0 ? null : <p className="playback-set-diff">{figure.differences.join(' ・ ')}</p>}
              {figure.state.status === 'ready' ? (
                <PlaybackSetCell layout={figure.state.layout} geometry={figure.state.geometry} extracted={figure.state.extracted} options={options} />
              ) : (
                <p className="playback-empty">{figure.state.status === 'failed' ? figure.state.message : '計算中…'}</p>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="playback-rate-panel">
        <div className="figure-table-heading">
          <h3 className="playback-rate-heading">{kanaUnitOf(language)}/秒・アクション/秒の平均推移</h3>
          <FigureTableSwitch pressed={rateAsTable} onToggle={() => setRateAsTable((current) => !current)} target={rateChartTableCaption(language)} />
        </div>
        <PlaybackRateChart
          points={rateChart}
          cursor={state.cursor}
          showChain={options.showChain}
          showArpeggio={options.showArpeggio}
          span={{ start: rangeStart, end: rangeEnd }}
          asTable={rateAsTable}
          onSeek={(position) => update((previous) => seekPlayback(previous, position, total))}
        />
      </div>
    </section>
  );
}

/**
 * 打鍵再生の本体。個別画面で配列を並べている間は、並べた配列のセルへ再生・一時停止・停止を伝える所をここで置く
 * （Workspaceは器が置いた所を使う）。並べる配列が無い間は何も置かず、自分だけを動かす。
 */
export function PlaybackBody(props: SingleBodyProps<PlaybackExtracted, PlaybackOptions>) {
  const outer = usePlaybackBroadcastStore();
  const hasSetTargets = outer === undefined && props.setTargets !== undefined && props.setTargets.length > 0;
  // 並べる配列が現れるたびに作り直す。前の操作の番号を引き継がず、現れる前の操作が新しいセルに当たらない
  const own = useMemo(() => (hasSetTargets ? createPlaybackBroadcast() : undefined), [hasSetTargets]);
  return (
    <PlaybackBroadcastProvider value={outer ?? own}>
      <PlaybackBodyInner {...props} />
    </PlaybackBroadcastProvider>
  );
}
