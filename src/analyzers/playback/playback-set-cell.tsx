import { useMemo } from 'react';
import { keyboardStandardForGeometryId } from '#input/shapes/key-labels.ts';
import type { Geometry } from '#input/shapes/geometry.ts';
import type { Layout } from '#input/layouts/types.ts';
import type { PlaybackExtracted } from './extract.ts';
import { derivePlaybackFrame } from './frame.ts';
import type { PlaybackOptions } from './options.ts';
import { PlaybackKeyboard } from './playback-keyboard.tsx';
import { usePlaybackSession } from './use-playback-session.tsx';

/**
 * 単体の画面で、主の配列の下に並べる配列1つの再生。再生・一時停止・停止は主の配列の操作から全部へ伝わり
 * （`PlaybackBroadcast`）、このセルは自分の再生位置を自分のメモリで進める。操作の列と速度グラフは持たない。
 * 配列ごとの全文の平均や総時間は出さない（配列を速さで並べた評価として読まれないため）。
 */
export function PlaybackSetCell({
  layout,
  geometry,
  extracted,
  options,
}: {
  readonly layout: Layout;
  readonly geometry: Geometry;
  readonly extracted: PlaybackExtracted;
  readonly options: PlaybackOptions;
}) {
  const { analysis, windowSize, timing, schedule, basisId, layerDefinitions } = extracted;
  const trace = useMemo(() => ({ strokes: analysis.strokes, layerDefinitions }), [analysis, layerDefinitions]);
  const total = trace.strokes.length;
  const { session, state } = usePlaybackSession({ basisId, schedule, timing, analysis, strokes: trace.strokes });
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
  // 打鍵が無い配列は、再生位置の表示だけを出す（空の状態を文で言わない）
  if (total === 0) {
    return (
      <p className="playback-set-status">
        <span className="playback-position" data-playback-set-position>
          0 / 0ステップ
        </span>
      </p>
    );
  }
  return (
    <>
      <p className="playback-set-status" aria-live="off">
        <span className="playback-position" data-playback-set-position>
          {state.cursor} / {total}ステップ
        </span>
        <span className="playback-current" data-playback-set-current>
          {frame.isRomaji ? frame.kanaText : frame.currentText}
        </span>
      </p>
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
    </>
  );
}
