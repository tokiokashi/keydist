import { LAYOUT_BY_ID } from '#input/layouts/index.ts';
import { KANJI_DIRECT_DECLARATIONS, kanjiDirectLayout } from '#input/layouts/kanji-direct-tables.ts';
import type { Layout } from '#input/layouts/types.ts';
import { buildUserCatalog } from '#input/layouts/user-catalog.ts';
import { PHYSICAL_SHAPES, type PhysicalShape } from '#input/shapes/geometry.ts';
import type { KeydistAssets } from '#engine/commands.ts';
import type { PaneCatalog } from '#hosts/shared/resolve-pane-input.ts';

const BUILTIN_SHAPES: ReadonlyMap<string, PhysicalShape> = new Map(Object.values(PHYSICAL_SHAPES).map((shape) => [shape.id, shape] as const));

/**
 * 組み込みの漢直の配列の今の姿。表を取得済みの配列は表から作った配列、まだの配列は取得する前の配列。
 * 取得の状態が変わったらカタログを作り直す（`use-pane-catalog.ts`）。
 */
function currentKanjiDirectLayouts(): [string, Layout][] {
  return KANJI_DIRECT_DECLARATIONS.map((declaration) => [declaration.id, kanjiDirectLayout(declaration.id)!]);
}

/**
 * ペイン（個別画面・Workspace）が`resolveEngineInput`へ渡すカタログの組み立て。
 *
 * 配列・ローマ字規則・物理配列は、組み込みに資産の自作を足す。自作の指の割り当てとコンボの組は、渡された時だけ解決と条件の選択肢に使う。
 * 個人速度の保存値も持つ（再生の時間を決める抽出の入力になる）。
 * 手持ちが変わった時だけ作り直せるよう、呼び出し側は読む資産を依存にして`useMemo`で包む。
 */
export function paneCatalog(
  assets: Pick<KeydistAssets, 'userLayouts' | 'userRomajiRules'> &
    Partial<Pick<KeydistAssets, 'personalSpeed' | 'userShapes' | 'fingerAssignments' | 'comboSets' | 'keystrokeRecords'>>,
): PaneCatalog {
  const user = buildUserCatalog(assets.userLayouts, assets.userRomajiRules);
  return {
    setupCatalog: {
      layouts: new Map([...LAYOUT_BY_ID, ...currentKanjiDirectLayouts(), ...user.layouts]),
      // 自作の物理配列は組み込みの後ろに並べる（選択欄の「自作」の見出しの順と同じ。`shape-groups.ts`）
      shapes:
        assets.userShapes === undefined || assets.userShapes.length === 0
          ? BUILTIN_SHAPES
          : new Map([...BUILTIN_SHAPES, ...assets.userShapes.map((shape) => [shape.id, shape] as const)]),
      romajiRules: new Map(user.romajiRules.map((rule) => [rule.id, rule] as const)),
      ...(assets.fingerAssignments === undefined
        ? {}
        : { fingerAssignments: new Map(assets.fingerAssignments.map((assignment) => [assignment.id, assignment] as const)) }),
    },
    userLayouts: user.userLayouts,
    customRomajiRules: user.romajiRules,
    ...(assets.fingerAssignments === undefined
      ? {}
      : { customFingerAssignments: new Map(assets.fingerAssignments.map((assignment) => [assignment.id, assignment] as const)) }),
    ...(assets.comboSets === undefined ? {} : { comboSets: new Map(assets.comboSets.map((set) => [set.id, set] as const)) }),
    ...(assets.personalSpeed?.calibration === undefined ? {} : { personalSpeed: assets.personalSpeed.calibration }),
    ...(assets.keystrokeRecords === undefined || assets.keystrokeRecords.length === 0 ? {} : { keystrokeRecords: assets.keystrokeRecords }),
  };
}
