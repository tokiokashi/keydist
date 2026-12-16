import * as v from 'valibot';
import {
  decodeDroppingInvalid,
  defineAssetCodec,
  isRecord,
  UNSAFE_OBJECT_KEYS,
  type AssetCodec,
  type CodecDiagnostic,
  droppedDuplicateId,
  droppedNotArray,
  droppedReservedKey,
} from '#input/codec/index.ts';
import { ALL_FINGERS, FINGERS, LEFT_COLUMN_KEYS, type Finger, type FingerAssignment, type NonThumb } from './geometry.ts';

/**
 * 自作の指の割り当て。
 *
 * `FingerAssignment` はカスケードの項目（`fingerAssignmentId`。`engine/finger-assignment.ts`）
 * が指す実体で、組み込み（`default` / `jis-default`）と自作の両方がここに集まる。
 * 自作分のidは組み込みと衝突しない名前空間にする（`user-geometries.ts` の `shape-{識別子}` と
 * 同じ考え方）。
 *
 * 物理配列（`PhysicalShape`）との整合はここでは見ない。`FingerAssignment` は仕様上
 * 物理配列から独立した条件なので、キーが物理配列に合わない自作割り当ても値としては妥当
 * （`buildGeometry` が組み合わせ時に例外を投げ、`resolveEngineInput` がそれを
 * `{ kind: 'geometry' }` の値へ変換する。既存fixtureのJISケースと同じ経路）。
 */
export const USER_FINGER_ASSIGNMENT_ID_PREFIX = 'finger-';

export const newId = (): string => `${USER_FINGER_ASSIGNMENT_ID_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const nonThumbFingerSchema = v.picklist(FINGERS);

/** 物理キーid → 基本の指（親指を除く）。列単位の割り当てとキー単位の上書きの両方をこの1つのrecordで表す。 */
const baseFingerSchema = v.record(v.string(), nonThumbFingerSchema);

/** 指ごとの担当キー。親指を含む10本ぶん全部揃っている必要がある。 */
const fingerKeysSchema = v.strictObject(
  Object.fromEntries(ALL_FINGERS.map((finger) => [finger, v.array(v.string())])) as Record<Finger, v.ArraySchema<v.StringSchema<undefined>, undefined>>,
);

const homeKeyFieldSchema = v.pipe(v.string(), v.minLength(1));

/** ホーム位置。8指ぶん全部揃っている必要がある（`assignmentWithHomeKeys`が部分上書きを別に扱うため、資産そのものは完全形で持つ）。 */
const homeKeySchema = v.strictObject(
  Object.fromEntries(FINGERS.map((finger) => [finger, homeKeyFieldSchema])) as Record<NonThumb, typeof homeKeyFieldSchema>,
);

/**
 * 基本の指と担当キーの整合（仕様 §3.2）。基本の指は、その指が担当するキーの中にあり、
 * 親指以外の指が担当するキーは基本の指を持つ。整合しない時は、直すべき点を返す。
 * ホームキーがその指の担当でない割り当ては、編集の途中の状態として保存でき（エディタが警告を出す）、
 * 物理配列を構築する時に拒否される。
 */
export function fingerAssignmentConsistencyProblem(assignment: Pick<FingerAssignment, 'baseFinger' | 'fingerKeys'>): string | undefined {
  for (const [key, finger] of Object.entries(assignment.baseFinger)) {
    if (!assignment.fingerKeys[finger].includes(key)) return `キー「${key}」の基本の指が、そのキーを担当していません`;
  }
  for (const finger of ALL_FINGERS) {
    for (const key of assignment.fingerKeys[finger]) {
      if (assignment.baseFinger[key] === undefined) return `キー「${key}」に基本の指がありません`;
    }
  }
  return undefined;
}

const userFingerAssignmentSchema = v.pipe(
  v.strictObject({
    id: v.pipe(v.string(), v.minLength(1), v.startsWith(USER_FINGER_ASSIGNMENT_ID_PREFIX)),
    name: v.pipe(v.string(), v.minLength(1)),
    baseFinger: baseFingerSchema,
    fingerKeys: fingerKeysSchema,
    homeKey: homeKeySchema,
  }),
  v.check((value) => fingerAssignmentConsistencyProblem(value) === undefined, '指の割り当ての担当と基本の指が合っていません'),
) satisfies v.BaseSchema<unknown, FingerAssignment, v.BaseIssue<unknown>>;

/**
 * `raw`から自作の指の割り当ての配列を読み取る。壊れた要素・id重複は捨てて診断を積む
 * （`input/setup/codec.ts`の`decodeSetups`と同じ「壊れた要素だけ捨てて残りを読む」方針）。
 */
export function decodeUserFingerAssignments(raw: unknown, path: string, diagnostics: CodecDiagnostic[]): FingerAssignment[] {
  if (!Array.isArray(raw)) {
    // 値があって配列でない時は、全件が消えることを診断で示す（無い時は空の手持ちで正しい）
    if (raw !== undefined) diagnostics.push({ path, message: droppedNotArray('指の割り当て') });
    return [];
  }
  const seen = new Set<string>();
  const assignments: FingerAssignment[] = [];
  raw.forEach((candidate, index) => {
    // valibotの`record`は予約名のkeyを黙って落とす。落ちた事実を診断に残す
    // （`input/settings/codec.ts`の上書き読み取りと同じ扱い）。
    if (isRecord(candidate) && isRecord(candidate.baseFinger)) {
      for (const key of Object.keys(candidate.baseFinger)) {
        if (UNSAFE_OBJECT_KEYS.has(key)) {
          diagnostics.push({ path: `${path}[${index}].baseFinger.${key}`, message: droppedReservedKey(key) });
        }
      }
    }
    const decoded = decodeDroppingInvalid(userFingerAssignmentSchema, candidate, `${path}[${index}]`, diagnostics);
    if (decoded === undefined) return;
    if (seen.has(decoded.id)) {
      diagnostics.push({ path: `${path}[${index}]`, message: droppedDuplicateId(decoded.id) });
      return;
    }
    seen.add(decoded.id);
    assignments.push(decoded);
  });
  return assignments;
}

/**
 * 左端の列の3つのキー（`LEFT_COLUMN_KEYS`）を持たない割り当てに、持たないキーだけを左の小指で補う（仕様 §3）。
 * 組み込みの物理配列は3つのキーを持ち、物理配列の全キーを指の割り当てが持つ必要があるため、
 * 3つのキーが無い割り当てを選ぶと物理配列を構築できない。持っているキーの指は変えない。
 * 補うものが無ければ同じ配列参照を返す。
 */
export function completeLeftColumnKeys(assignments: readonly FingerAssignment[]): readonly FingerAssignment[] {
  let changed = false;
  const completed = assignments.map((assignment) => {
    const missing = LEFT_COLUMN_KEYS.filter(
      (key) => assignment.baseFinger[key] === undefined && !ALL_FINGERS.some((finger) => assignment.fingerKeys[finger].includes(key)),
    );
    if (missing.length === 0) return assignment;
    changed = true;
    return {
      ...assignment,
      baseFinger: { ...assignment.baseFinger, ...Object.fromEntries(missing.map((key) => [key, 'LP' as const])) },
      fingerKeys: { ...assignment.fingerKeys, LP: [...assignment.fingerKeys.LP, ...missing] },
    };
  });
  return changed ? completed : assignments;
}

/**
 * 自作の指の割り当ての手持ちのcodec（版1）。`SetupLibrary`と違い、`SettingsValueMap`等の
 * engine固有の型を一切参照しない（内容は`FingerAssignment`だけの配列）ので、`platform`から
 * 直接importしてよい（`user-shapes-storage.ts`と同じ構図。`setup-library-storage.ts`の
 * ようにキー定数だけを別出しする必要が無い）。
 */
export const USER_FINGER_ASSIGNMENTS_CODEC: AssetCodec<readonly FingerAssignment[]> = defineAssetCodec({
  currentVersion: 1,
  decodePayload: (payload, diagnostics) => {
    if (!isRecord(payload)) return undefined;
    // `assignments`が配列でなくても資産全体は失敗にせず空扱いにする（捨てた旨の診断は積む）。
    return decodeUserFingerAssignments(payload.assignments, 'assignments', diagnostics);
  },
  encodePayload: (value) => ({ assignments: value.map((assignment) => structuredClone(assignment)) }),
});

/**
 * 自作の指の割り当ての手持ちを操作する純関数。
 * `input/setup/collection.ts`（Setupの作成・複製・削除・改名）と同じ規約に揃える:
 * **変化が無ければ同一の配列参照を返す**。コマンド層（`engine/commands.ts`）はこの参照の
 * 一致でno-opを判定するため、`filter`/`map`が対象が無くても新しい配列を作ってしまう問題を
 * ここで吸収する。
 */

/** 新規作成。`base`（既定は`DEFAULT_FINGER_ASSIGNMENT`）の中身を引き継ぎ、idだけ発行し直す。 */
export function createUserFingerAssignment(
  assignments: readonly FingerAssignment[],
  generateId: () => string,
  base: FingerAssignment,
  name?: string,
): readonly FingerAssignment[] {
  const created: FingerAssignment = {
    ...structuredClone(base),
    id: generateId(),
    name: name ?? `${base.name}のコピー`,
  };
  return [...assignments, created];
}

/** 複製。複製元が存在しないidなら何もしない（`duplicateSetup`と同じ「値として無視する」方針）。 */
export function duplicateUserFingerAssignment(
  assignments: readonly FingerAssignment[],
  sourceId: string,
  generateId: () => string,
  name?: string,
): readonly FingerAssignment[] {
  const source = assignments.find((assignment) => assignment.id === sourceId);
  if (source === undefined) return assignments;
  const duplicated: FingerAssignment = {
    ...structuredClone(source),
    id: generateId(),
    name: name ?? `${source.name}のコピー`,
  };
  return [...assignments, duplicated];
}

/**
 * 削除。対象が存在しない場合は`assignments`をそのまま返す。
 *
 * **このidを指すカスケードの上書き（`fingerAssignmentId`）はここでは触らない。**
 * Setupの削除（`input/setup/collection.ts`の`deleteSetup`）がカスケードの`setup`レベルを
 * 一緒に消すのとは事情が違う: Setupのidはカスケードの**レベルそのもの**
 * （`overrides.setup[id]`）を指すため、Setup本体を消すと対応するレベルが永久に参照不能な
 * ゴミとして残る。一方、指の割り当てのidはカスケードの**項目の値**（`global`/`shape`/…
 * どのレベルの`fingerAssignmentId`にも入りうる文字列）でしかなく、削除後にそれを指す上書きが
 * あっても`resolveFingerAssignment`が解決のたびに検査し、見つからなければ診断付きで
 * 既定へfallbackする（`engine/finger-assignment.ts`）。つまり「参照が壊れている」という
 * 状態自体が、解決の毎回で自己修復的に検出・表示される。ここで能動的にoverridesを
 * 走査して消す（Setupと同じ orphan-cleanup）と, 診断を出す経路をコマンド層にも複製する
 * ことになり、しかも「その項目がどの資産由来のidを持つか」をcommands.tsがcodec無しに
 * 知る必要が生じる（`fingerAssignmentId`は`romajiRuleId`と同じ「緩い文字列」schemaで、
 * 値だけからは資産由来か組み込みかコマンド層からは区別できない）。値を残し、解決側の
 * fallbackに一本化する方が経路が1つで済む。
 */
export function deleteUserFingerAssignment(assignments: readonly FingerAssignment[], id: string): readonly FingerAssignment[] {
  if (!assignments.some((assignment) => assignment.id === id)) return assignments;
  return assignments.filter((assignment) => assignment.id !== id);
}

/** 改名。対象が存在しない、または既に同じ名前なら`assignments`をそのまま返す。 */
export function renameUserFingerAssignment(assignments: readonly FingerAssignment[], id: string, name: string): readonly FingerAssignment[] {
  const target = assignments.find((assignment) => assignment.id === id);
  if (target === undefined || target.name === name) return assignments;
  return assignments.map((assignment) => (assignment.id === id ? { ...assignment, name } : assignment));
}

/**
 * 中身（基本の指・指ごとの担当キー・ホームキー）の書き換え。対象が存在しない、または中身が変わらないなら
 * `assignments`をそのまま返す。idと名前は変えない（名前は`renameUserFingerAssignment`）。
 */
export function updateUserFingerAssignment(
  assignments: readonly FingerAssignment[],
  id: string,
  content: Pick<FingerAssignment, 'baseFinger' | 'fingerKeys' | 'homeKey'>,
): readonly FingerAssignment[] {
  const target = assignments.find((assignment) => assignment.id === id);
  if (target === undefined || sameContent(target, content)) return assignments;
  const cloned = structuredClone(content);
  return assignments.map((assignment) =>
    assignment.id === id ? { ...assignment, baseFinger: cloned.baseFinger, fingerKeys: cloned.fingerKeys, homeKey: cloned.homeKey } : assignment,
  );
}

function sameContent(
  a: Pick<FingerAssignment, 'baseFinger' | 'fingerKeys' | 'homeKey'>,
  b: Pick<FingerAssignment, 'baseFinger' | 'fingerKeys' | 'homeKey'>,
): boolean {
  const aKeys = Object.keys(a.baseFinger);
  if (aKeys.length !== Object.keys(b.baseFinger).length) return false;
  if (aKeys.some((key) => a.baseFinger[key] !== b.baseFinger[key])) return false;
  for (const finger of ALL_FINGERS) {
    const left = [...a.fingerKeys[finger]].sort();
    const right = [...b.fingerKeys[finger]].sort();
    if (left.length !== right.length || left.some((key, index) => key !== right[index])) return false;
  }
  return FINGERS.every((finger) => a.homeKey[finger] === b.homeKey[finger]);
}

export type { FingerAssignment } from './geometry.ts';
