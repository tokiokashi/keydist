import type { FigureTableModel } from '../figure-table.ts';
import type { StructureExtracted } from './extract.ts';

/**
 * 図と表と値の一覧に渡す行を、抽出結果から作る（仕様 §11.14）。
 * 値は抽出が運んだ数をそのまま使い、割合は数どうしの割り算だけを行う。図・表・一覧は同じ行を読む。
 */

/** 割合（0〜1）を百分率で出す。 */
export const formatRate = (value: number): string => `${(value * 100).toFixed(1)}%`;

/** 構造の要素の行。アクションの割合は、要素に入るアクションの数 / 全アクション数。 */
export interface ElementRow {
  readonly id: 'long-roll' | 'two-roll' | 'arpeggio' | 'redirect';
  readonly label: string;
  /** 区間・組・出来事の数 */
  readonly count: number;
  /** 割合の分子のアクション数 */
  readonly strokes: number;
  /** 割合（0〜1）。全アクションが0件なら0 */
  readonly rate: number;
  /** 割合の図の行の名前。Redirectは折り返しのアクションだけを数えるので、区間を数える要素と名前を分ける */
  readonly rateLabel: string;
}

export function elementRowsOf({ aggregate, longRolls, twoRolls }: StructureExtracted): ElementRow[] {
  return [
    { id: 'long-roll', label: 'LongRoll', count: longRolls, ...aggregate.roll.longRoll, rateLabel: 'LongRoll' },
    { id: 'two-roll', label: 'TwoRoll', count: twoRolls, ...aggregate.roll.twoRoll, rateLabel: 'TwoRoll' },
    { id: 'arpeggio', label: 'Arpeggio', count: aggregate.arpeggio.spans, ...aggregate.arpeggio.coverage, rateLabel: 'Arpeggio' },
    { id: 'redirect', label: 'Redirect', count: aggregate.redirect.events, ...aggregate.redirect.pivots, rateLabel: 'Redirectの折り返し' },
  ];
}

export interface TransitionSegment {
  readonly id: 'inward' | 'outward' | 'same' | 'mixed' | 'empty';
  readonly label: string;
  readonly count: number;
  /** Chainの中の遷移の数に占める割合（0〜1）。遷移が0件なら0 */
  readonly share: number;
}

const TRANSITION_LABELS: Readonly<Record<TransitionSegment['id'], string>> = {
  inward: '内向き',
  outward: '外向き',
  same: '同じ指',
  mixed: '混在',
  empty: '向きなし',
};

export function transitionSegmentsOf({ aggregate }: StructureExtracted): TransitionSegment[] {
  const transitions = aggregate.directionalTransitions;
  return (['inward', 'outward', 'same', 'mixed', 'empty'] as const).map((id) => ({
    id,
    label: TRANSITION_LABELS[id],
    count: transitions[id],
    share: transitions.total === 0 ? 0 : transitions[id] / transitions.total,
  }));
}

/** 構造の要素の図を表で読む形。列は図の行の値と同じ書式にする。 */
export function elementTableModel(rows: readonly ElementRow[]): FigureTableModel {
  return {
    caption: '構造の要素の数と割合',
    rowHeader: '要素',
    columns: ['件数', 'アクションの割合', 'アクション数'],
    rows: rows.map((row) => ({
      key: row.id,
      header: row.rateLabel,
      cells: [`${row.count}件`, formatRate(row.rate), String(row.strokes)],
    })),
  };
}

/** Chainの中の遷移の図を表で読む形。 */
export function transitionTableModel(segments: readonly TransitionSegment[]): FigureTableModel {
  return {
    caption: 'Chainの中の遷移の向き',
    rowHeader: '向き',
    columns: ['遷移の数', '割合'],
    rows: segments.map((segment) => ({ key: segment.id, header: segment.label, cells: [String(segment.count), formatRate(segment.share)] })),
  };
}
