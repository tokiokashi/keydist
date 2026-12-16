import { defineOptions } from '#analyzers/options.ts';

/**
 * 打鍵の構造Analyzerの解析設定。設定できる項目は無い。
 * 値を動かす解釈（チェーンの区切り・アルペジオ）は、条件としてペインの見出しの条件から変える。
 */
export const structureOptions = defineOptions({});

export type StructureOptions = typeof structureOptions.defaultOptions;

export const DEFAULT_STRUCTURE_OPTIONS: StructureOptions = structureOptions.defaultOptions;
