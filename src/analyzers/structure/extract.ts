import { defineSingleAnalyzer, type SingleAnalyzerDefinition, type SingleAnalyzerExtractContext } from '#analyzers/contract.ts';
import { plainDisciplineContext } from '#analyzers/discipline-material.ts';
import type { AggregatedAnalysisResult, StructuralAggregate } from '#interpretation/structure/aggregate.ts';
import { DEFAULT_STRUCTURE_OPTIONS, structureOptions, type StructureOptions } from './options.ts';

/**
 * 打鍵の構造の抽出（仕様 §11.14）。
 *
 * 構造解析の結果（§10.2〜§10.6）は engine が計算して `analysis` に載せている。ここでは集計をそのまま運び、
 * 集計に無いLongRoll・TwoRollの件数だけを区間の数として数える。新しい判定は作らない。
 */

export interface StructureExtracted {
  /** §10.6の集計。値は加工しない */
  readonly aggregate: StructuralAggregate;
  /** §10.4のLongRollの区間の数 */
  readonly longRolls: number;
  /** §10.4のTwoRollの組の数 */
  readonly twoRolls: number;
}

export function structureExtractionOf(analysis: Pick<AggregatedAnalysisResult, 'aggregate' | 'longRolls' | 'twoRolls'>): StructureExtracted {
  return {
    aggregate: analysis.aggregate,
    longRolls: analysis.longRolls.length,
    twoRolls: analysis.twoRolls.length,
  };
}

/** 抽出の入力。解析設定は無い。 */
export type StructureExtractInput = Pick<SingleAnalyzerExtractContext<StructureOptions>, 'analysis'>;

export function computeStructureExtraction({ analysis }: StructureExtractInput): StructureExtracted {
  return structureExtractionOf(analysis);
}

/** engine（`engine/cache.ts` の `getExtraction`）が呼ぶ、Analyzer契約の実体。 */
export const structureDefinition: SingleAnalyzerDefinition<StructureOptions, StructureExtracted> = defineSingleAnalyzer({
  id: 'structure',
  options: structureOptions,
  extract: computeStructureExtraction,
  optionsDiscipline: {
    sample: DEFAULT_STRUCTURE_OPTIONS,
    alternates: DEFAULT_STRUCTURE_OPTIONS,
    context: plainDisciplineContext,
  },
});
