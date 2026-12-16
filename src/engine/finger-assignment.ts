import type { Layout } from '#input/layouts/types.ts';
import type { Diagnostic } from '#input/settings/index.ts';
import { shapeKeyIds } from '#input/shapes/finger-assignment-edit.ts';
import {
  ANGLE_MOD_FINGER_ASSIGNMENT,
  ANGLE_MOD_JIS_FINGER_ASSIGNMENT,
  assignmentHasKey,
  DEFAULT_FINGER_ASSIGNMENT,
  isPresetGeometryKind,
  JIS_FINGER_ASSIGNMENT,
  presetGeometryStandard,
  QWERTY_OPTIMIZED_FINGER_ASSIGNMENT,
  QWERTY_OPTIMIZED_JIS_FINGER_ASSIGNMENT,
  type FingerAssignment,
  type PhysicalShape,
} from '#input/shapes/geometry.ts';

/**
 * 指の割り当てid → 実体。
 *
 * 旧実装（`test/fixtures/analyzer-regression.json`）は fingerAssignmentId を
 * geometryShapeId とは独立した条件として記録している（同じ `row-staggered` 物理配列のまま
 * `jis-default` へ差し替える分岐が実在する）。しかし今のSetup / SetupCatalogは
 * `shapeId → PhysicalShape` までしか持たず、指の割り当てはその型に無い軸になっている。
 *
 * この差を埋めるため、指の割り当てidをカスケードの項目にする（`settings-items.ts` の
 * `fingerAssignmentId`）。「その配列に無い機能」ではなく「その物理配列に無い機能」でもないので
 * shape/layout/setupレベルでの上書きを許す（物理配列を変えずに運指だけ比べたい・組み込みJIS運指を
 * 既定にしたい、の両方を表現できる）。
 *
 * 自作の指の割り当て（`input/shapes/user-finger-assignments.ts`）はSetupCatalogのような
 * 固定のカタログを持たない。romajiRuleId ＋ `customRomajiRules`（`resolved-input.ts`）と同じ
 * 理由: 呼び出し側（`resolveEngineInput`）がその時点の手持ちを都度渡す形にし、
 * `engine/finger-assignment.ts` 自身は組み込みだけを知っていればよい。
 */
export const FINGER_ASSIGNMENT_REGISTRY: Readonly<Record<string, FingerAssignment>> = {
  [DEFAULT_FINGER_ASSIGNMENT.id]: DEFAULT_FINGER_ASSIGNMENT,
  [JIS_FINGER_ASSIGNMENT.id]: JIS_FINGER_ASSIGNMENT,
  [QWERTY_OPTIMIZED_FINGER_ASSIGNMENT.id]: QWERTY_OPTIMIZED_FINGER_ASSIGNMENT,
  [QWERTY_OPTIMIZED_JIS_FINGER_ASSIGNMENT.id]: QWERTY_OPTIMIZED_JIS_FINGER_ASSIGNMENT,
  [ANGLE_MOD_FINGER_ASSIGNMENT.id]: ANGLE_MOD_FINGER_ASSIGNMENT,
  [ANGLE_MOD_JIS_FINGER_ASSIGNMENT.id]: ANGLE_MOD_JIS_FINGER_ASSIGNMENT,
};

export interface ResolvedFingerAssignment {
  readonly assignment: FingerAssignment;
  /**
   * idが組み込み・自作のどちらにも見つからず、`assignment`をfallbackへ差し替えた時だけ
   * 持つ。カスケードの他項目と同じ`Diagnostic`型（`invalid-fallback`）を使い、呼び出し側
   * （`resolveEngineInput`）がこれを`ResolvedInput.cascade.fingerAssignmentId.diagnostics`へ
   * 合流させることで、ペインの表示が他の実現可能性エラーと同じ経路に乗る。
   */
  readonly diagnostic?: Diagnostic;
}

/**
 * idから指の割り当ての実体を引く。組み込み → `customAssignments`（自作の手持ち）の順で探し、
 * どちらにも無ければ`fallback`（既定は`DEFAULT_FINGER_ASSIGNMENT`）へ戻す。
 *
 * 診断なしで黙って`default`へ落としていた旧実装と違い、fallbackした事実を
 * 診断として返す。**未知のidは「存在しない自作割り当てを参照している」という壊れた状態を
 * 表しうる**（自作割り当てを削除した後、それを指すカスケードの上書きが残るケース。
 * `engine/commands.ts`の`deleteFingerAssignmentCommand`のコメント参照）ので、
 * 黙って解決してしまうと利用者が気づけない。
 */
export function resolveFingerAssignment(
  id: string,
  customAssignments: ReadonlyMap<string, FingerAssignment> = EMPTY_CUSTOM_ASSIGNMENTS,
  fallback: FingerAssignment = DEFAULT_FINGER_ASSIGNMENT,
): ResolvedFingerAssignment {
  const builtin = FINGER_ASSIGNMENT_REGISTRY[id];
  if (builtin) return { assignment: builtin };
  const custom = customAssignments.get(id);
  if (custom) return { assignment: custom };
  return {
    assignment: fallback,
    diagnostic: {
      kind: 'invalid-fallback',
      message: `選んでいた指の割り当てが見つからないため、既定の「${fallback.name}」で測りました`,
    },
  };
}

const EMPTY_CUSTOM_ASSIGNMENTS: ReadonlyMap<string, FingerAssignment> = new Map();

/**
 * 物理配列から既定の指の割り当てidを決める。プリセットのJIS系物理配列（`jis-`接頭辞）はJIS既定、
 * ANSIプリセットは列固定の既定を使う。自作の物理配列は規格を持たないので、キーを全部担当できる方を選ぶ
 * （`isJisShape`）。
 */
export function defaultFingerAssignmentId(shape: PhysicalShape): string {
  return isJisShape(shape) ? JIS_FINGER_ASSIGNMENT.id : DEFAULT_FINGER_ASSIGNMENT.id;
}

/**
 * 配列が持つ指の割り当ての推奨のid。物理配列の規格に合わせて、JISのプリセットならJIS用を、
 * それ以外（ANSIプリセット・自作物理配列）ならANSI用を返す。推奨を持たない配列は`undefined`。
 */
export function recommendedFingerAssignmentId(layout: Layout, shape: PhysicalShape): string | undefined {
  const ids = layout.recommendedFingerAssignmentIds;
  if (ids === undefined) return undefined;
  return isJisShape(shape) ? ids.jis : ids.ansi;
}

/**
 * JIS既定の指の割り当てで測る物理配列か。組み込みは規格（`jis-`接頭辞）で決まる。
 * 自作の物理配列は規格を持たないので、キーを全部担当できる方で決める: 列固定の既定（ANSIの12/12/11/10）が
 * 担当しないキーを持ち、JIS既定（13/12/12/11）なら担当できる物理配列は、JIS既定で測る。
 * JISの組み込みを複製した自作の物理配列が、担当する指の無いキーを持って測れなくなるのを防ぐ。
 */
function isJisShape(shape: PhysicalShape): boolean {
  if (isPresetGeometryKind(shape.id)) return presetGeometryStandard(shape.id) === 'jis';
  return !assignmentCoversShape(DEFAULT_FINGER_ASSIGNMENT, shape) && assignmentCoversShape(JIS_FINGER_ASSIGNMENT, shape);
}

/** 物理配列の、指を決めるキー（格子のキーと格子の外のキー）を、その割り当てが全部担当するか。 */
function assignmentCoversShape(assignment: FingerAssignment, shape: PhysicalShape): boolean {
  return shapeKeyIds(shape).every((id) => assignmentHasKey(assignment, id));
}
