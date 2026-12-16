import { useCallback, useEffect, useId, useState } from 'react';
import { reconcilePlaybackStateAfterAnalysisRefresh, type PlaybackState, type PlaybackTimingStep } from '#interpretation/timing/playback.ts';
import type { AggregatedAnalysisResult } from '#interpretation/structure/aggregate.ts';
import type { Stroke } from '#trace/generate.ts';
import type { PlaybackSeekDelivery } from '../pane-parts.tsx';
import type { PlaybackFeedback } from './playback-keyboard.tsx';
import { usePlaybackAvailability, usePlaybackBroadcastStore, usePlaybackCommand } from './playback-broadcast.tsx';
import { applyPlaybackAction, initialPlaybackState, playbackPaneReport, playbackPaneStatus, seekPlaybackToChar, tickPlayback } from './session.ts';
import type { PlaybackTimingConditions } from './timing-conditions.ts';

/**
 * 打鍵再生の再生位置と、その進め方。主の配列の本体と、並べた配列のセルが同じ部品を使う。
 * 再生位置はメモリの上だけに持つ（解析設定にも資産にもURLにも入れない）。
 */
export interface PlaybackSession {
  /** この再生位置が属する打鍵の列と構造の入力（`PlaybackExtracted.basisId`）。別の入力に替わったら先頭へ戻す */
  readonly basisId: string;
  /** この再生位置の経過時間が基づく時間表。別の時間表に替わったら、進捗率を保って写す */
  readonly schedule: readonly PlaybackTimingStep[];
  readonly state: PlaybackState;
  readonly feedback: PlaybackFeedback;
}

const NO_KEYS: ReadonlySet<string> = new Set();

function freshSession(basisId: string, schedule: readonly PlaybackTimingStep[], state: PlaybackState): PlaybackSession {
  return { basisId, schedule, state, feedback: { revision: 0, keys: NO_KEYS } };
}

export interface PlaybackSessionInput {
  readonly basisId: string;
  readonly schedule: readonly PlaybackTimingStep[];
  readonly timing: PlaybackTimingConditions;
  readonly analysis: AggregatedAnalysisResult;
  readonly strokes: readonly Stroke[];
  /** 別のペインの図で押された文字位置へ移る操作（Workspace）。受けない時は渡さない */
  readonly playbackSeek?: PlaybackSeekDelivery | undefined;
  /** 開いた時の最初の文字位置（個別画面）。最初に描く時にだけ読む */
  readonly initialCharPosition?: number | undefined;
}

/**
 * 再生位置を持ち、再生中は描画フレームごとに時間を進める。
 * 全部の打鍵再生へ伝える再生・一時停止・停止（`PlaybackBroadcast`）が置かれていれば、同じ描画の確定の中で当て、
 * 押せる条件に使う状態を報告する。
 */
export function usePlaybackSession({ basisId, schedule, timing, analysis, strokes, playbackSeek, initialCharPosition }: PlaybackSessionInput) {
  const total = strokes.length;
  // 別の画面の図から開いた時は、その文字位置を含むステップで一時停止した状態から始める（本体を最初に描く時だけ）
  const [session, setSession] = useState<PlaybackSession>(() => {
    const start = initialPlaybackState(timing);
    return freshSession(basisId, schedule, initialCharPosition === undefined ? start : seekPlaybackToChar(start, strokes, initialCharPosition));
  });
  if (session.basisId !== basisId) {
    setSession(freshSession(basisId, schedule, initialPlaybackState(timing)));
  } else if (session.schedule !== schedule) {
    // 構造は同じで時間だけが変わった。位置と再生中かどうかを保ち、経過時間を新しい時間表へ写す
    setSession({
      ...session,
      schedule,
      state: reconcilePlaybackStateAfterAnalysisRefresh(
        session.state,
        initialPlaybackState(timing),
        analysis,
        analysis,
        session.state.cursor,
        session.schedule,
        schedule,
      ),
    });
  }
  const { state } = session;

  // 押した直後の合図。進む向きに動いた時だけ、そのステップで押したキーを光らせる
  const withFeedback = useCallback(
    (previous: PlaybackSession, next: PlaybackState): PlaybackSession => {
      if (next.cursor <= previous.state.cursor) return { ...previous, state: next };
      const stroke = strokes[next.cursor - 1];
      const keys = new Set(stroke?.presses.flatMap((press) => press.keys.map((key) => key.id)) ?? []);
      return { ...previous, state: next, feedback: { revision: previous.feedback.revision + 1, keys } };
    },
    [strokes],
  );

  // 再生・一時停止・停止を全部の打鍵再生へ伝える。伝えられた操作は購読で同じ描画の確定の中に届き、ここで再生位置へ当てる
  // （副作用で遅れて当てると、ペインどうしの開始が1フレーム以上ずれる）。伝える相手が無ければ、自分だけを動かす。
  const broadcast = usePlaybackBroadcastStore();
  const command = usePlaybackCommand(broadcast);
  const availability = usePlaybackAvailability(broadcast);
  const [appliedRevision, setAppliedRevision] = useState(command.revision);
  if (appliedRevision !== command.revision) {
    const { action } = command;
    setAppliedRevision(command.revision);
    if (action !== undefined) {
      setSession((previous) => withFeedback(previous, applyPlaybackAction(previous.state, action, total)));
    }
  }
  // Workspaceの別のペインの図（Run Chart）で押された文字位置へ移る。宛先は同じ対象を映すペインで、移ったら一時停止にする。
  // 本体を描いた時点までの操作は当てない（後から開いたペインが、前の操作で動かないように）
  const [appliedSeekRevision, setAppliedSeekRevision] = useState(playbackSeek?.revision ?? 0);
  if (playbackSeek !== undefined && appliedSeekRevision !== playbackSeek.revision) {
    const { charPosition } = playbackSeek;
    setAppliedSeekRevision(playbackSeek.revision);
    if (charPosition !== undefined) {
      setSession((previous) => withFeedback(previous, seekPlaybackToChar(previous.state, strokes, charPosition)));
    }
  }
  // 押せる条件に使う状態を報告する。本体を描いている間だけ加わり、打鍵の無いペインは加わらない
  const reportOwner = useId();
  const status = playbackPaneStatus(state, total);
  const reported = playbackPaneReport(state, total);
  const reportedAtStart = reported?.atStart;
  const reportedPlaying = reported?.playing;
  const reportedAtEnd = reported?.atEnd;
  useEffect(() => {
    if (broadcast === undefined) return;
    broadcast.report(
      reportOwner,
      reportedAtStart === undefined || reportedPlaying === undefined || reportedAtEnd === undefined
        ? undefined
        : { atStart: reportedAtStart, playing: reportedPlaying, atEnd: reportedAtEnd },
    );
  }, [broadcast, reportOwner, reportedAtStart, reportedPlaying, reportedAtEnd]);
  useEffect(() => {
    if (broadcast === undefined) return undefined;
    return () => broadcast.report(reportOwner, undefined);
  }, [broadcast, reportOwner]);

  // 再生中は描画フレームごとに時間を進める
  useEffect(() => {
    if (!state.playing) return undefined;
    let frame = 0;
    let last: number | undefined;
    const tick = (timestamp: number) => {
      if (last !== undefined) {
        const elapsed = timestamp - last;
        setSession((previous) =>
          previous.basisId !== basisId ? previous : withFeedback(previous, tickPlayback(previous.state, elapsed, analysis, schedule)),
        );
      }
      last = timestamp;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // 再生の開始・停止と、読む対象の替わりでだけ張り直す（フレームごとに張り直すと、経過時間が積算されない）
  }, [state.playing, basisId, analysis, schedule, withFeedback]);

  const update = (change: (previous: PlaybackState) => PlaybackState) => setSession((previous) => withFeedback(previous, change(previous.state)));

  return { session, state, status, update, broadcast, availability };
}
