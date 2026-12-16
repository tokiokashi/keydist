import {
  canonicalInputAlternativeIdentity,
  compileFaceSemanticInputs,
  compilePrefixedSequenceInputAlternative,
  compileSequenceInputAlternative,
  faceAggregatesAsCombo,
  mapInputAlternativePhysicalKeys,
  validateBaseActionRealization,
  validateCanonicalInputMap,
  validateCanonicalInputMapSteps,
  runStepsToEnd,
  STEP_INTERVAL,
  type CanonicalInputMap,
  type InputAlternative,
  type InputClassification,
  type InputContextRequirement,
  type SemanticInput,
} from '../semantics/index.ts';
import { keyId, LEFT_COLUMN_KEYS, QWERTY_LEGEND, resolveKeyId, SHIFT_KEY, THUMB_KEY, type NonThumb } from '../shapes/geometry.ts';
import { validateFaceAuthoring } from './face-authoring-validation.ts';
import { faceCellsInAlternativeOrder, faceCells } from './face-geometry.ts';

/** 1ステップで同時に押すキーの集合。キーはQWERTY刻印で指す（`thumb-r` `thumb-l` は親指キー）。`space` も入力互換で受け付ける */
export type Step = string[];

/** 1文字を打つための打鍵ステップ列。順次打鍵はステップを並べる */
export type Sequence = Step[];

/**
 * 前置を持つ打鍵列（仕様 §4）。前置のキーを押す順に1打ずつ並べ（同じキーが続いてよい）、最後に`body`を押す。
 * 前置の押下はトリガー、`body`の押下は出力に数え、全打鍵を前置のキーの並びで決まる層に計上する。
 */
export interface PrefixedSequence {
  /** 前置のキー。1キー以上 */
  readonly prefix: readonly string[];
  /** 最後のステップで押すキー。2キー以上なら同時押し */
  readonly body: readonly string[];
}

/** 面の発火方式。triggerと入力キーを同時に押すか、前後に分けるかを表す。 */
export type FaceMode = 'prefix' | 'suffix' | 'simultaneous';

/** trigger と出力キーの順序制約。Stroke分割を意味せず、同時押し表現にも付与できる。 */
export type TriggerOrder = 'prefix' | 'suffix';

/** Face が担う入力意味。表示上のlayer分類とは独立したsemantic情報。 */
export type InputRole = 'layer' | 'modifier' | 'composition';

/** trigger を複数の対象入力へ保持して作用させられるかという capability。 */
export type TriggerPersistence = 'single' | 'hold-capable';

export type HoldPhase = 'start' | 'continue' | 'end';

/**
 * 面の1行。文字列なら1文字ずつ、配列ならセルごとの文字列として読む。
 * 配列形式は「きゃ」のような複数文字の見出しを1セルに置くために使う。
 */
export type FaceRow = string | readonly string[];

/** triggerで発火するキー面。rowsはQWERTY刻印の4行に対応する。 */
export type PresentationTriggerChord = readonly [string, ...string[]];
export type PresentationTriggerAlternatives = readonly [PresentationTriggerChord, ...PresentationTriggerChord[]];

export interface Face {
  trigger: readonly string[];
  mode: FaceMode;
  /**
   * 出力キーの後に打つ後置のtrigger。持つ面は「trigger（前置）→ 出力キー → 後置trigger」の3打になる。
   * mode='prefix'、triggerPersistence='single' の面だけが持てる（仕様 §4）。
   */
  suffixTrigger?: readonly string[];
  rows: readonly FaceRow[];
  /**
   * 格子の外のキー（左端の列の3つのキー）の出力。キーid → 出力。
   * `rows` の位置では指せないキーの出力だけを持つ（仕様 §4）。
   */
  extraCells?: Readonly<Record<string, string>>;
  /**
   * この面の中で、同じ出力を持つセルが複数ある時に、その出力の既定の経路にするセルのキーid。
   * 指定の無い出力は、行の順・行の中の左からの並びで先頭のセルが既定になる（仕様 §4）。
   * 同じ出力を持つ他のセルが面の中に無いキーは指せない。
   */
  defaultCells?: readonly string[];
  /** 同じ値を持つ単一キー面は1レイヤーへ畳む。省略時はその面が単独で1レイヤー */
  layer?: string;
  /** 面の表示分類。既存UI互換用。省略時はlayer。canonical semanticには使わない。 */
  role?: 'layer' | 'modifier';
  /** authoring時に明示する入力意味。fromFacesは値を推測しない。 */
  inputRole?: InputRole;
  /**
   * compositionの面の打鍵を層とコンボ枠のどちらへ計上するか（仕様 §11.10）。
   * compositionの面は必ず明示し、それ以外の面は持たない。triggerが2キー以上の面は'combo'に限る。
   * 'layer'の面は、triggerのキーごとに1つの層になる。
   */
  compositionAggregation?: LayerKind;
  /** triggerの持続能力。FaceModeとは独立し、triggerを持つcanonical Faceでは明示する。 */
  triggerPersistence?: TriggerPersistence;
  /**
   * modifier inputで各trigger keyが担うlogical semantic group。
   * keyはFace.trigger内のauthoring key。複数triggerが異なるgroupを同時に要求できる。
   */
  modifierGroups?: Readonly<Record<string, string>>;
  /**
   * 修飾の面ではない面（compositionの面など）が、各trigger keyの意味を引く組。
   * keyはFace.trigger内のauthoring key、値は `Layout.triggerMeanings` の組。
   * 修飾のroleは作らず、トリガーの文字の表示だけに使う。修飾の面は `modifierGroups` が同じ役を担う。
   */
  triggerMeaningGroups?: Readonly<Record<string, string>>;
  /**
   * trigger が出力キーより先/後である必要がある場合の順序制約。
   * mode='prefix' / 'suffix' は暗黙に同じ制約を持つ。simultaneousのまま
   * 「先押しして重ねる」入力を表す場合だけ明示する。
   */
  triggerOrder?: TriggerOrder;
  /**
   * semantic activationを追加せず、このFace上にも表示する既存入力のセル。
   * key -> output。compilerは同じphysical operation/outputのSemanticInputが
   * rows側に既に存在することを要求し、faceMembershipだけを追加する。
   */
  presentationCells?: Readonly<Record<string, string>>;
  /**
   * triggerのsemantic activationを変えず、presentation上の成立形だけを明示する。
   * 外側配列はOR alternative、内側配列は1つのchord。
   * 明示時は外側・内側ともnon-empty。省略時はFace.trigger全体を1 chordとして表示する。
   */
  presentationTriggerAlternatives?: PresentationTriggerAlternatives;
  /** trigger集合の表示文言。physical key集合から導出不能な表記だけ明示する。 */
  presentationTriggerText?: string;
  /** 入力方式・層のpresentation-only名称。semantic classificationには使わない。コンボ枠に計上するFaceでは指定不可。 */
  presentationLabel?: string;
}

export type LayerKind = 'layer' | 'combo';
export type LayerPresentationRole = 'layer' | 'modifier';

/** 打鍵の帰属先。面を持たない配列も単打という暗黙の層を持つ。 */
export interface LayerDefinition {
  id: string;
  kind: LayerKind;
  label: string;
  /** aggregation単位のpresentation-only区分。Face.roleはconstructorでここへcompileする。 */
  presentationRole?: LayerPresentationRole;
  /** aggregation titleに添えるpresentation-onlyの入力方式表示。 */
  presentationModeLabel?: string;
  /**
   * 名前を配列が付けていない層。`label` は仮の空文字で、表示・トレースに出す時は
   * `layerDefinitionsWithLabels` が配列の刻印から名前を作る。組み立ての途中では刻印が揃わないので、ここでは作らない。
   */
  labelIsDefault?: true;
  /**
   * 前置を持つ打鍵列が作った層の、前置のキーを押す順に並べたもの。
   * 面を持たない層なので、名前の無い層の名前をこのキーの並びから作る。
   */
  prefixKeys?: readonly string[];
}

export interface CompactLayerViewPresentation {
  /** コンパクト表示で個別に残すpresentation layer ID。指定順が表示順になる。 */
  keepLayerIds: readonly string[];
  /** keepLayerIds以外のlayerを合算する先。keepLayerIds内に含める。 */
  mergeIntoLayerId: string;
  /** 合算先タイトルへ付ける表示用suffix。 */
  mergedTitleSuffix: string;
  /** 表示切替UIの見出し。 */
  controlLabel: string;
  /** compact側のボタン文言。 */
  compactLabel: string;
  /** detail側のボタン文言。 */
  detailLabel: string;
}

export interface LayerViewPresentation {
  /** 複数layerを明示した代表layerへ畳むpresentation-only policy。 */
  compact?: CompactLayerViewPresentation;
}

export const SINGLE_LAYER_ID = 'single';
export const COMBO_LAYER_ID = 'combo';

/** コンボを発火できる入力の条件。条件を省略したコンボは常に最長一致する。 */
export interface ComboCondition {
  /** 拗音のローマ字塊の内部だけで発火する */
  youonOnly?: boolean;
  /**
   * かなをローマ字へ展開した綴りの区間だけで使う（仕様 §4.3）。
   * 英文や英字の区間では配列に無いものとして扱い、単打配置だけで打つ。
   */
  romajiOnly?: boolean;
}

export interface ComboPresentation {
  /** UIでまとめる規則群。解析には使わない。 */
  group?: string;
  /**
   * 配列図で共通triggerとして畳む論理入力。
   * 残りがちょうど1キーの時だけ1面へ畳める。
   */
  foldTriggerInputs?: readonly string[];
}

/** コンボの出力、入力キー、発火条件、表示用属性。 */
export type ComboDefinition = [
  output: string,
  inputs: string[],
  condition?: ComboCondition | undefined,
  presentation?: ComboPresentation | undefined,
  classifications?: readonly InputClassification[] | undefined,
];

/** withCombosで解決済みのコンボ。表示・検証で元定義と物理キー集合を参照する。 */
export interface ResolvedComboDefinition {
  output: string;
  inputs: readonly string[];
  /** authoring defaultとして表示に使う先頭physical path。 */
  keys: readonly string[];
  /** 同じlogical comboを成立させる全physical path。presentation provenance用。 */
  keyVariants?: readonly (readonly string[])[];
  condition?: ComboCondition;
  group?: string;
  foldTriggerInputs?: readonly string[];
  foldTriggerKeys?: readonly string[];
  foldTargetKey?: string;
}

/**
 * 修飾のトリガーのキーが、ある修飾の組の中で持つ意味。
 * `char` は刻印ではなく押している意味の文字（や・え等）で、そのまま出す。
 * `modifierKey` は文字を持たない修飾のキー（濁音・半濁音等）で、押すキーが読めるよう物理キーの名前を添えて出す。
 */
export type TriggerMeaning = { readonly kind: 'char'; readonly text: string } | { readonly kind: 'modifierKey'; readonly text: string };

export const charMeaning = (text: string): TriggerMeaning => ({ kind: 'char', text });
export const modifierKeyMeaning = (text: string): TriggerMeaning => ({ kind: 'modifierKey', text });

/** 組（`Face.modifierGroups` と `Face.triggerMeaningGroups` の値）→ トリガーのキー → 意味。 */
export type TriggerMeanings = Readonly<Record<string, Readonly<Record<string, TriggerMeaning>>>>;

/**
 * 面のトリガーのキーが属する組の名前を、そのまま修飾のキーの意味にした表。
 * 位置で決まるキーが、層の名前と同じ修飾のキーとして働く配列が使う（組の名前に層の名前を書く）。
 */
export function groupNamedModifierKeyMeanings(faces: readonly Face[]): TriggerMeanings {
  const meanings: Record<string, Record<string, TriggerMeaning>> = {};
  for (const face of faces) {
    for (const [key, group] of Object.entries({ ...face.modifierGroups, ...face.triggerMeaningGroups })) {
      const bucket = meanings[group] ?? {};
      meanings[group] = bucket;
      bucket[key] = modifierKeyMeaning(group);
    }
  }
  return meanings;
}

export interface Layout {
  id: string;
  name: string;
  /** 文字 → 打鍵ステップ列 */
  map: Map<string, Sequence>;
  /**
   * logical output → 具体canonical input path群。
   * OR activationをSemanticInput内部へ入れず、合法な物理実現をalternativeとして保持する。
   */
  canonicalInputs: CanonicalInputMap;
  /** 面から作った配列だけが持つ、表示用の元面。自作配列などは省略する */
  faces?: readonly Face[];
  /** キーid → そのキーの刻印。表示用 */
  legends: Map<string, string>;
  /**
   * 修飾のトリガーを文字で出す時の、キーの意味。キーと修飾の組で決める。
   * 書いていないキーは、`legends` の刻印を出す。
   */
  triggerMeanings?: TriggerMeanings;
  /** authoring上の既定親指シフトキー。 */
  thumbShiftKey?: string;
  /** 同じshift semanticを成立させられる合法な親指キー集合。 */
  thumbShiftKeys?: readonly string[];
  /** 通常Shift semanticを成立させられる左右physical key集合。 */
  shiftKeys?: readonly string[];
  /**
   * 左右どちらの手でも同じシフトを成立させるキーのうち、前後の打鍵と同じ指になる時に押す手を替えるキー。
   * 既定の打ち方のトリガーがこの集合のキーで、そのキーの指が前後の打鍵と同じ指になる時だけ、集合の別のキーの打ち方を選ぶ。
   */
  sameFingerAvoidingShiftKeys?: readonly string[];
  /**
   * シフト系キーを押し続ける時、押しているシフトのキーで打てる入力を、押す手を替えてもそのキーで打つか。
   * 替える相手は、トリガーのキーだけが違い、他のキー・押す順・出力キーが同じ打ち方である。
   */
  keepsHeldShift?: boolean;
  /** この配列が前提とする非親指のホームキー。省略時は物理配列側の既定値を使う。 */
  homeKeys?: Partial<Record<NonThumb, string>>;
  /**
   * かなテキストをローマ字へ展開してから打つ配列はテーブルを持つ。
   * かな配列は持たない。同じかなテキストを両者に食わせて比較できる。
   */
  romajiTable?: Map<string, string>;
  /**
   * この配列が前提とするローマ字規則のid（自作配列の`UserLayout.romaji`）。
   * 組み込みの推奨（`recommendedRomajiRuleId`）と同じく、カスケードの配列の推奨として読む。
   */
  recommendedRomajiRuleId?: string;
  /**
   * この配列が前提とする指の割り当てのid。物理配列の規格（ANSI / JIS）ごとに持つ。
   * 組み込みの推奨（`recommendedRomajiRuleId`）と同じく、カスケードの配列の推奨として読む。
   */
  recommendedFingerAssignmentIds?: { readonly ansi: string; readonly jis: string };
  /**
   * JISの規格の物理配列を前提とする配列（配列が打鍵に使うキーを、ANSIの物理配列が持たない）。
   * 配列を対象にした時の物理配列は、Workspace・全体の値などで選ばれた物理配列と同じ形のJISの物理配列になる
   * （`input/shapes/jis-shape.ts`）。配列・Setupのレベルで明示した物理配列は、そのまま使う。
   */
  requiresJisShape?: true;
  /**
   * ローマ字を経る日本語の評価でだけ打てる出力。配列の出典が記号の置き場を定めているが、英文を打つ配列の物理キーには
   * 含めない記号を持つ（仕様 §4.6）。英文を打つ時は`withoutRomajiOnlyInputs`が、この出力と置き場の刻印を外す。
   */
  romajiOnlyOutputs?: readonly string[];
  /** withCombos由来のコンボ定義。物理キーまで解決済みで、配列図等の表示にも使う。 */
  resolvedComboDefinitions?: readonly ResolvedComboDefinition[];
  /** 層・コンボの表示順と種別。 */
  layerDefinitions?: readonly LayerDefinition[];
  /**
   * 対象の選択の絞り込みだけに効く読み・別名（ひらがなの読みと通称）。画面には出さない。
   * 名前と同じ定義に置くのは、配列の追加・改名で別の対応表が置き去りにならないようにするため。
   */
  aliases?: readonly string[];
  /** 面から展開した配列で、各面がどのpresentation layerへ属するかをUIが引くための表 */
  faceLayerIds?: ReadonlyMap<Face, string>;
  /** layer表示だけに使うLayout-level presentation metadata。semantic評価には使わない。 */
  layerViewPresentation?: LayerViewPresentation;
  /**
   * 表を取得する前の漢直の配列だけが持つ（`kanji-direct-tables.ts`）。名前・別名・使う物理キーは宣言どおりで、
   * 表から導く項目（`map`・`canonicalInputs`・`legends` など）は空なので、打鍵の計算・図の表示には使えない。
   * 使う物理キーは `physicalKeysUsedByLayout`、漢直かどうかは `isKanjiDirectLayout` が、表の代わりにこの宣言を読む。
   */
  pendingTable?: { readonly physicalKeys: readonly string[] };
}

/**
 * 表を別のファイルとして配り、選ばれた時に取得する漢直の配列の宣言。表を取得する前に画面に出す項目と、
 * 取得した表から配列を作る関数を持つ。`physicalKeys` は表から導いた使う物理キーと一致する（テストが確かめる）。
 */
export interface KanjiDirectDeclaration {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly string[];
  /** `tables/` の下の表のファイル名 */
  readonly tableFile: string;
  readonly physicalKeys: readonly string[];
  /** 取得して読み込んだ表（JSON）から配列を作る。形が違えば例外を投げる。 */
  readonly layoutFromTable: (table: unknown) => Layout;
  /**
   * `layoutFromTable`と同じ配列を、途中で`yield`する形で作る。持つ配列は、呼び出し側が`yield`のたびに画面のスレッドへ処理を返しながら作れる。
   * 最後まで進めた結果は`layoutFromTable`の結果と一致する。
   */
  readonly layoutStepsFromTable?: (table: unknown) => Generator<void, Layout>;
}

const QWERTY_KEYS = new Set([...QWERTY_LEGEND.join('')]);
const EXTRA_CELL_KEYS: ReadonlySet<string> = new Set(LEFT_COLUMN_KEYS);

/**
 * QWERTY刻印のキーidで面を作る。未知のキーは空欄にせず定義ミスとして弾く。
 * 格子の外の3つのキー（`backquote`・`tab`・`caps-lock`）のidは、`extraCells` の出力になる。
 */
export function faceFromEntries(trigger: readonly string[], mode: FaceMode, entries: Record<string, string>): Face {
  const invalidKeys = Object.keys(entries).filter((key) => !QWERTY_KEYS.has(key) && !EXTRA_CELL_KEYS.has(key));
  if (invalidKeys.length > 0) throw new Error(`面に未知のキーがある: ${invalidKeys.join(', ')}`);
  const extraCells = Object.fromEntries(Object.entries(entries).filter(([key]) => EXTRA_CELL_KEYS.has(key)));
  return {
    trigger,
    mode,
    rows: QWERTY_LEGEND.map((row) => [...row].map((key) => entries[key] ?? '')),
    ...(Object.keys(extraCells).length === 0 ? {} : { extraCells }),
  };
}

const appendCanonicalAlternative = (map: Map<string, InputAlternative[]>, output: string, alternative: InputAlternative): void => {
  const current = map.get(output);
  if (current) current.push(alternative);
  else map.set(output, [alternative]);
};

const cloneCanonicalInputs = (inputs: CanonicalInputMap): Map<string, InputAlternative[]> =>
  new Map([...inputs].map(([output, alternatives]) => [output, [...alternatives]]));

const mergeContextRequirements = (...groups: readonly (readonly InputContextRequirement[])[]): InputContextRequirement[] => {
  const byKind = new Map(groups.flat().map((requirement) => [requirement.kind, requirement] as const));
  return [...byKind.values()].sort((left, right) => (left.kind < right.kind ? -1 : left.kind > right.kind ? 1 : 0));
};

const sameCanonicalAlternative = (left: InputAlternative, right: InputAlternative): boolean =>
  canonicalInputAlternativeIdentity(left) === canonicalInputAlternativeIdentity(right);

/**
 * 4行 × N列のグリッドに文字を並べた配列。
 * 単打のみの配列（QWERTY・大西配列など）はこの形で書ける。
 */
export function fromRows(id: string, name: string, rows: string[], thumbs: { LT?: string; RT?: string } = { RT: ' ' }): Layout {
  const map = new Map<string, Sequence>();
  const canonicalInputs = new Map<string, InputAlternative[]>();
  const legends = new Map<string, string>();

  const addDirect = (output: string, key: string) => {
    const sequence: Sequence = [[key]];
    appendCanonicalAlternative(canonicalInputs, output, compileSequenceInputAlternative(output, sequence, SINGLE_LAYER_ID));
    if (map.has(output)) return;
    map.set(output, sequence);
  };

  rows.forEach((row, r) => {
    [...row].forEach((ch, col) => {
      if (ch === ' ') return;
      const key = keyId(r, col);
      addDirect(ch, key);
      legends.set(key, ch);
    });
  });

  legends.set(THUMB_KEY.LT, '親指');
  legends.set(THUMB_KEY.RT, '空白');
  if (thumbs.LT) addDirect(thumbs.LT, THUMB_KEY.LT);
  if (thumbs.RT) addDirect(thumbs.RT, THUMB_KEY.RT);

  validateCanonicalInputMap(canonicalInputs);
  return {
    id,
    name,
    map,
    canonicalInputs,
    legends,
    layerDefinitions: [{ id: SINGLE_LAYER_ID, kind: 'layer', label: '単打' }],
  };
}

function faceHasOutput(face: Face): boolean {
  return faceCells(face).size > 0;
}

/** 面の集合を、評価器が使うかな → 打鍵ステップ列へ展開する。 */
export function fromFaces(id: string, name: string, faces: readonly Face[], thumbs: { LT?: string; RT?: string } = {}): Layout {
  const semanticInputs = compileFaceSemanticInputs(faces);
  const semanticByMembership = new Map<string, SemanticInput>();
  for (const input of semanticInputs) {
    for (const membership of input.faceMemberships) {
      semanticByMembership.set(`${membership.faceIndex}\u0000${membership.cellKey}`, input);
    }
  }

  // 定義時にFace authoring invariantを検証し、consumerまで不正を遅延させない。
  validateFaceAuthoring(faces);
  const map = new Map<string, Sequence>();
  const legends = new Map<string, string>();
  const layerDefinitions: LayerDefinition[] = [];
  const faceLayerIds = new Map<Face, string>();
  const canonicalInputs = new Map<string, InputAlternative[]>();

  const explicitLayerLabels = new Map<string, string>();
  const addDefinition = (definition: LayerDefinition, explicitLabel?: string) => {
    const index = layerDefinitions.findIndex((entry) => entry.id === definition.id);
    if (index < 0) {
      layerDefinitions.push(definition);
      if (explicitLabel !== undefined) explicitLayerLabels.set(definition.id, explicitLabel);
      return;
    }

    const existing = layerDefinitions[index];
    if (existing.kind !== definition.kind) {
      throw new Error(`aggregation「${definition.id}」のkindが競合している`);
    }

    let merged = existing;
    if (
      existing.presentationRole !== undefined &&
      definition.presentationRole !== undefined &&
      existing.presentationRole !== definition.presentationRole
    ) {
      throw new Error(
        `aggregation「${definition.id}」のpresentation roleが競合している: ` + `${existing.presentationRole} / ${definition.presentationRole}`,
      );
    }
    if (existing.presentationRole === undefined && definition.presentationRole !== undefined) {
      merged = { ...merged, presentationRole: definition.presentationRole };
    }

    if (
      existing.presentationModeLabel !== undefined &&
      definition.presentationModeLabel !== undefined &&
      existing.presentationModeLabel !== definition.presentationModeLabel
    ) {
      throw new Error(
        `aggregation「${definition.id}」のpresentation modeが競合している: ` + `${existing.presentationModeLabel} / ${definition.presentationModeLabel}`,
      );
    }
    if (existing.presentationModeLabel === undefined && definition.presentationModeLabel !== undefined) {
      merged = { ...merged, presentationModeLabel: definition.presentationModeLabel };
    }

    const previousExplicit = explicitLayerLabels.get(definition.id);
    if (explicitLabel !== undefined) {
      if (previousExplicit !== undefined && previousExplicit !== explicitLabel) {
        throw new Error(`aggregation「${definition.id}」のpresentationLabelが競合している: ${previousExplicit} / ${explicitLabel}`);
      }
      if (previousExplicit === undefined) {
        explicitLayerLabels.set(definition.id, explicitLabel);
        merged = { ...merged, label: explicitLabel };
      }
    }

    layerDefinitions[index] = merged;
  };

  for (const [faceIndex, face] of faces.entries()) {
    const trigger = [...new Set(face.trigger)];
    const suffixTrigger = [...new Set(face.suffixTrigger ?? [])];
    const allTrigger = [...new Set([...trigger, ...suffixTrigger])];
    if (trigger.length > 0 && faceHasOutput(face) && face.triggerPersistence === undefined) {
      throw new Error(`triggerを持つFaceはtriggerPersistenceを明示する必要がある（face:${faceIndex}）`);
    }
    const isCombo = faceAggregatesAsCombo(face);
    if (isCombo && face.presentationLabel !== undefined) {
      throw new Error(`コンボ枠に計上するFaceにはpresentationLabelを指定できない（face:${faceIndex}）`);
    }
    const layerId = isCombo
      ? COMBO_LAYER_ID
      : trigger.length === 0
        ? SINGLE_LAYER_ID
        : face.layer === undefined
          ? `face:${faceIndex}`
          : `layer:${face.layer}`;
    faceLayerIds.set(face, layerId);
    const presentationRole: LayerPresentationRole | undefined = isCombo ? undefined : face.role === 'modifier' ? 'modifier' : 'layer';
    const presentationModeLabel =
      trigger.length === 0 || isCombo
        ? undefined
        : face.mode === 'simultaneous'
          ? '同時'
          : face.mode === 'prefix'
            ? suffixTrigger.length > 0
              ? '前置・後置'
              : '前置'
            : '後置';
    // 名前が無いトリガー付きの面は、名前を後で作る（labelIsDefault）
    const unnamedTriggerLayer = !isCombo && face.presentationLabel === undefined && face.layer === undefined && trigger.length > 0;
    addDefinition(
      {
        id: layerId,
        kind: isCombo ? 'combo' : 'layer',
        label: isCombo ? 'コンボ' : (face.presentationLabel ?? face.layer ?? (trigger.length === 0 ? '単打' : '')),
        ...(unnamedTriggerLayer ? { labelIsDefault: true as const } : {}),
        ...(presentationRole === undefined ? {} : { presentationRole }),
        ...(presentationModeLabel === undefined ? {} : { presentationModeLabel }),
      },
      isCombo ? undefined : face.presentationLabel,
    );
    faceCellsInAlternativeOrder(face).forEach(([key, output]) => {
      const semanticInput = semanticByMembership.get(`${faceIndex}\u0000${resolveKeyId(key)}`);
      if (!semanticInput) {
        throw new Error(`Face compilerのmembershipが見つからない（face:${faceIndex}, key:${key}）`);
      }
      const sequence = expandFace(trigger, face.mode, key, suffixTrigger);
      const participationView = {
        outputKeys: [resolveKeyId(key)],
        triggerKeys: allTrigger.map(resolveKeyId),
        ...(face.triggerPersistence === 'hold-capable' && trigger.length > 0 ? { holdKeys: allTrigger.map(resolveKeyId) } : {}),
      };

      const alternatives = canonicalInputs.get(output) ?? [];
      const sameSemanticIndex = alternatives.findIndex(
        (alternative) => alternative.semanticInputs.length === 1 && alternative.semanticInputs[0] === semanticInput,
      );

      if (sameSemanticIndex >= 0) {
        const existingAlternative = alternatives[sameSemanticIndex];
        const existing = existingAlternative.baseRealizations[0];
        if (!existing) {
          throw new Error(`面の出力「${output}」のBaseActionRealizationが見つからない`);
        }
        if (!sameActionGrouping(existing.actions, sequence)) {
          throw new Error(`同一SemanticInputのreciprocal Faceでaction groupingが一致しない: ${output}`);
        }
        const defaultView = {
          outputKeys: existing.defaultOutputKeys,
          triggerKeys: existing.defaultTriggerKeys ?? [],
          ...(existing.defaultHoldKeys !== undefined ? { holdKeys: existing.defaultHoldKeys } : {}),
        };
        const alternates = existing.alternateParticipations ?? [];
        if (!sameParticipationView(defaultView, participationView) && !alternates.some((view) => sameParticipationView(view, participationView))) {
          const updated = {
            ...existing,
            alternateParticipations: [...alternates, participationView],
          };
          validateBaseActionRealization(updated);
          const updatedAlternatives = [...alternatives];
          updatedAlternatives[sameSemanticIndex] = {
            ...existingAlternative,
            baseRealizations: [updated],
          };
          canonicalInputs.set(output, updatedAlternatives);
        }
        return;
      }

      const baseRealization = {
        input: semanticInput,
        actions: sequence.map((step) => step.map(resolveKeyId)),
        defaultOutputKeys: participationView.outputKeys,
        ...(participationView.triggerKeys.length > 0 ? { defaultTriggerKeys: participationView.triggerKeys } : {}),
        ...(participationView.holdKeys !== undefined ? { defaultHoldKeys: participationView.holdKeys } : {}),
      };
      validateBaseActionRealization(baseRealization);
      appendCanonicalAlternative(canonicalInputs, output, {
        semanticInputs: [semanticInput],
        baseRealizations: [baseRealization],
        contextRequirements: [],
        origin: 'face',
      });

      // `map`はauthoring上の先頭pathだけを保持する
      if (!map.has(output)) map.set(output, sequence);
      // 刻印は単打面の1文字だけを表示する。シフト面の出力で上書きしない。
      if (trigger.length === 0 && [...output].length === 1) legends.set(key, output);
    });
  }

  // 親指の刻印は、親指キーを文字入力へ追加しないかな配列でも表示する。
  legends.set(THUMB_KEY.LT, '親指');
  legends.set(THUMB_KEY.RT, '空白');
  const baseFace = faces.find((face) => face.trigger.length === 0);
  if (!baseFace && (thumbs.LT || thumbs.RT)) {
    addDefinition({ id: SINGLE_LAYER_ID, kind: 'layer', label: '単打' });
  }
  if (thumbs.LT) {
    const sequence: Sequence = [[THUMB_KEY.LT]];
    map.set(thumbs.LT, sequence);
    appendCanonicalAlternative(canonicalInputs, thumbs.LT, compileSequenceInputAlternative(thumbs.LT, sequence, SINGLE_LAYER_ID));
  }
  if (thumbs.RT) {
    const sequence: Sequence = [[THUMB_KEY.RT]];
    map.set(thumbs.RT, sequence);
    appendCanonicalAlternative(canonicalInputs, thumbs.RT, compileSequenceInputAlternative(thumbs.RT, sequence, SINGLE_LAYER_ID));
  }
  validateCanonicalInputMap(canonicalInputs);
  return {
    id,
    name,
    map,
    canonicalInputs,
    legends,
    faces: [...faces],
    layerDefinitions,
    faceLayerIds,
  };
}

function sameActionGrouping(left: readonly (readonly string[])[], right: readonly (readonly string[])[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((step, index) => {
    const l = [...new Set(step.map(resolveKeyId))].sort();
    const r = [...new Set(right[index].map(resolveKeyId))].sort();
    return l.length === r.length && l.every((key, keyIndex) => key === r[keyIndex]);
  });
}

function sameParticipationView(
  left: { outputKeys: readonly string[]; triggerKeys: readonly string[]; holdKeys?: readonly string[] },
  right: { outputKeys: readonly string[]; triggerKeys: readonly string[]; holdKeys?: readonly string[] },
): boolean {
  const same = (a: readonly string[] | undefined, b: readonly string[] | undefined) => {
    const aa = [...new Set((a ?? []).map(resolveKeyId))].sort();
    const bb = [...new Set((b ?? []).map(resolveKeyId))].sort();
    return aa.length === bb.length && aa.every((key, index) => key === bb[index]);
  };
  return same(left.outputKeys, right.outputKeys) && same(left.triggerKeys, right.triggerKeys) && same(left.holdKeys, right.holdKeys);
}

function expandFace(trigger: string[], mode: FaceMode, key: string, suffixTrigger: string[] = []): Sequence {
  if (trigger.length === 0) return [[key]];
  if (suffixTrigger.length > 0) return [[...trigger], [key], [...suffixTrigger]];
  if (mode === 'simultaneous') return [[...new Set([...trigger, key])]];
  if (mode === 'prefix') return [[...trigger], [key]];
  return [[key], [...trigger]];
}

/** かな → 打鍵ステップ列を直接書いた配列（薙刀式など） */
export type KanaDefinition = Record<string, string[][]> | readonly (readonly [string, string[][]])[];

export function fromKana(id: string, name: string, def: KanaDefinition): Layout {
  const entries: readonly (readonly [string, string[][]])[] = Array.isArray(def) ? def : Object.entries(def);
  const map = new Map<string, Sequence>();
  const canonicalInputs = new Map<string, InputAlternative[]>();

  for (const [output, sequence] of entries) {
    appendCanonicalAlternative(canonicalInputs, output, compileSequenceInputAlternative(output, sequence, SINGLE_LAYER_ID));
    if (map.has(output)) continue;
    map.set(output, sequence);
  }

  const legends = new Map<string, string>();
  for (const [kana, sequence] of map) {
    if (sequence.length !== 1 || sequence[0].length !== 1) continue;
    const key = sequence[0][0];
    if (!legends.has(key)) legends.set(key, kana);
  }
  legends.set(THUMB_KEY.RT, '空白');
  legends.set(THUMB_KEY.LT, '親指');

  validateCanonicalInputMap(canonicalInputs);
  return {
    id,
    name,
    map,
    canonicalInputs,
    legends,
    layerDefinitions: [{ id: SINGLE_LAYER_ID, kind: 'layer', label: '単打' }],
  };
}

/**
 * 面から作った配列に、打鍵ステップ列を直接書いた字を足す。足した字は単打の層に属し、トリガーを持たない。
 * 同じ出力がすでにある時は、足した列が後の経路になる（既定の経路は先にあった方）。
 */
export function withSequenceInputs(layout: Layout, entries: readonly (readonly [string, Sequence])[]): Layout {
  return runStepsToEnd(withSequenceInputsSteps(layout, entries));
}

/**
 * `withSequenceInputs`と同じ配列を、一定の項目数ごとに`yield`する形で作る。
 * 数万の字を持つ配列（漢直）を、呼び出し側が途中で画面のスレッドへ処理を返しながら作るために使う。
 */
export function* withSequenceInputsSteps(layout: Layout, entries: readonly (readonly [string, Sequence])[]): Generator<void, Layout> {
  const canonicalInputs = cloneCanonicalInputs(layout.canonicalInputs);
  const map = new Map(layout.map);
  let count = 0;
  for (const [output, sequence] of entries) {
    appendCanonicalAlternative(canonicalInputs, output, compileSequenceInputAlternative(output, sequence, SINGLE_LAYER_ID));
    if (!map.has(output)) map.set(output, sequence);
    if (++count % STEP_INTERVAL === 0) yield;
  }
  yield* validateCanonicalInputMapSteps(canonicalInputs);
  const layerDefinitions = layout.layerDefinitions ?? [];
  return {
    ...layout,
    map,
    canonicalInputs,
    layerDefinitions: layerDefinitions.some((definition) => definition.id === SINGLE_LAYER_ID)
      ? layerDefinitions
      : [{ id: SINGLE_LAYER_ID, kind: 'layer', label: '単打' }, ...layerDefinitions],
  };
}

/**
 * 面から作った配列に、前置を持つ打鍵列の字を足す（仕様 §4）。
 * 前置のキーの並びが、前置で後置を持たない1キーのtriggerの面のtriggerと同じなら、その面の層に入れる。
 * 違う並びは、並びごとに新しい層を作って入れる。同じ出力がすでにある時は、足した列が後の経路になる。
 */
export function withPrefixedSequenceInputs(layout: Layout, entries: readonly (readonly [string, PrefixedSequence])[]): Layout {
  const canonicalInputs = cloneCanonicalInputs(layout.canonicalInputs);
  const map = new Map(layout.map);
  const layerDefinitions = [...(layout.layerDefinitions ?? [])];
  const kindOf = (id: string | undefined) => layerDefinitions.find((definition) => definition.id === id)?.kind;
  const faceLayerIdByTrigger = new Map<string, string>();
  for (const face of layout.faces ?? []) {
    const layerId = layout.faceLayerIds?.get(face);
    if (face.mode !== 'prefix' || face.suffixTrigger !== undefined || face.trigger.length !== 1 || kindOf(layerId) !== 'layer') continue;
    const key = resolveKeyId(face.trigger[0]!);
    if (!faceLayerIdByTrigger.has(key)) faceLayerIdByTrigger.set(key, layerId!);
  }

  const layerIdOf = (prefix: readonly string[]): string => {
    const keys = prefix.map(resolveKeyId);
    const faceLayerId = keys.length === 1 ? faceLayerIdByTrigger.get(keys[0]!) : undefined;
    if (faceLayerId !== undefined) return faceLayerId;
    const id = `prefix:${keys.join(' ')}`;
    if (kindOf(id) === undefined) {
      layerDefinitions.push({
        id,
        kind: 'layer',
        label: '',
        labelIsDefault: true,
        presentationRole: 'layer',
        presentationModeLabel: '前置',
        prefixKeys: keys,
      });
    }
    return id;
  };

  for (const [output, sequence] of entries) {
    appendCanonicalAlternative(canonicalInputs, output, compilePrefixedSequenceInputAlternative(output, sequence, layerIdOf(sequence.prefix)));
    if (!map.has(output)) map.set(output, [...sequence.prefix.map((key) => [key]), [...sequence.body]]);
  }
  validateCanonicalInputMap(canonicalInputs);
  return { ...layout, map, canonicalInputs, layerDefinitions };
}

/**
 * 既存のauthoring default thumb shift pathから、同じsemanticを成立させる合法な
 * physical thumb alternativeをcanonical pathとして派生する。
 */
export function withThumbShiftAlternatives(layout: Layout, defaultKey: string, legalKeys: readonly string[]): Layout {
  const source = resolveKeyId(defaultKey);
  const legal = [...new Set(legalKeys.map(resolveKeyId))];
  if (!legal.includes(source)) {
    throw new Error('thumb shift alternativesにはdefault keyを含める必要がある');
  }

  const canonicalInputs = cloneCanonicalInputs(layout.canonicalInputs);
  for (const [output, alternatives] of canonicalInputs) {
    const next = [...alternatives];
    for (const alternative of alternatives) {
      const usesSourceAsTrigger = alternative.baseRealizations.some(
        (realization) =>
          (realization.defaultTriggerKeys ?? []).map(resolveKeyId).includes(source) ||
          (realization.alternateParticipations ?? []).some((view) => view.triggerKeys.map(resolveKeyId).includes(source)),
      );
      if (!usesSourceAsTrigger) continue;

      for (const target of legal) {
        if (target === source) continue;
        const mapped = mapInputAlternativePhysicalKeys(alternative, (key) => (resolveKeyId(key) === source ? target : resolveKeyId(key)));
        if (!next.some((candidate) => sameCanonicalAlternative(candidate, mapped))) {
          next.push(mapped);
        }
      }
    }
    canonicalInputs.set(output, next);
  }

  validateCanonicalInputMap(canonicalInputs);
  return {
    ...layout,
    canonicalInputs,
    thumbShiftKey: source,
    thumbShiftKeys: legal,
  };
}

/**
 * 既存outputと合成記号の入力列を連結し、新しいlogical outputを追加する。
 * canonical側は既存SemanticInput列を再利用し、Requirement等を再推測しない。
 */
export function withComposedOutputs(layout: Layout, entries: Readonly<Record<string, string>>, mark: string, context = '合成出力'): Layout {
  const markAlternatives = layout.canonicalInputs.get(mark);
  if (!markAlternatives) {
    throw new Error(`${context}の合成記号「${mark}」が未定義`);
  }
  const markSequence = layout.map.get(mark);

  const map = new Map(layout.map);
  const canonicalInputs = cloneCanonicalInputs(layout.canonicalInputs);

  for (const [source, output] of Object.entries(entries)) {
    const sourceAlternatives = layout.canonicalInputs.get(source);
    if (!sourceAlternatives) {
      throw new Error(`${context}の元出力「${source}」が未定義`);
    }
    const sourceSequence = layout.map.get(source);

    const generated = sourceAlternatives.flatMap((sourceAlternative) =>
      markAlternatives.map((markAlternative) => ({
        semanticInputs: [...sourceAlternative.semanticInputs, ...markAlternative.semanticInputs],
        baseRealizations: [...sourceAlternative.baseRealizations, ...markAlternative.baseRealizations],
        contextRequirements: mergeContextRequirements(sourceAlternative.contextRequirements, markAlternative.contextRequirements),
        origin: 'composed' as const,
      })),
    );
    for (const alternative of generated) {
      appendCanonicalAlternative(canonicalInputs, output, alternative);
    }

    // `map`は両componentにdefault sequenceがある場合だけ補完する
    // canonical composition自体の成立条件には使わない。
    if (map.has(output) || !sourceSequence || !markSequence) continue;

    const sequence: Sequence = [...sourceSequence.map((step) => [...step]), ...markSequence.map((step) => [...step])];
    map.set(output, sequence);
  }

  validateCanonicalInputMap(canonicalInputs);
  return {
    ...layout,
    map,
    canonicalInputs,
  };
}

const SHIFT_LAYER_ID = 'layer:Shift';
const SHIFT_MODIFIER_GROUP_ID = 'Shift';
const SHIFTED_ASCII: Readonly<Record<string, string>> = {
  '1': '!',
  '2': '@',
  '3': '#',
  '4': '$',
  '5': '%',
  '6': '^',
  '7': '&',
  '8': '*',
  '9': '(',
  '0': ')',
  '-': '_',
  '=': '+',
  '[': '{',
  ']': '}',
  ';': ':',
  "'": '"',
  ',': '<',
  '.': '>',
  '/': '?',
};

const shiftedOutputFor = (output: string, table: Readonly<Record<string, string>>): string | undefined => {
  if (/^[a-z]$/.test(output)) return output.toUpperCase();
  return Object.hasOwn(table, output) ? table[output] : undefined;
};

/**
 * 作者の記号のShiftの組をUS配列の組へ重ねた表を作る。
 * 作者の組は、同じキーのUS配列の組を置き換える。表の中で同じ文字を出すキーが2つ残ると、
 * その文字を打つ経路が一意に決まらないので、作る時に弾く。
 */
function shiftedTable(overrides: Readonly<Record<string, string>> | undefined): Readonly<Record<string, string>> {
  if (overrides === undefined) return SHIFTED_ASCII;
  for (const [base, shifted] of Object.entries(overrides)) {
    if ([...base].length !== 1 || [...shifted].length !== 1) {
      throw new Error(`Shiftの組は1文字どうしで指定する: ${base} -> ${shifted}`);
    }
  }
  const table = { ...SHIFTED_ASCII, ...overrides };
  const seen = new Map<string, string>();
  for (const [base, shifted] of Object.entries(table)) {
    const other = seen.get(shifted);
    if (other !== undefined) throw new Error(`Shiftで ${shifted} を出すキーが重複している: ${other} と ${base}`);
    seen.set(shifted, base);
  }
  return table;
}

/**
 * 単打alpha layoutへ通常Shift面をcanonical semanticとして追加する。
 *
 * 左右Shiftは別physical alternativeとして保持し、どちらを使うかはruntime/evaluatorが
 * geometryを見て選べるようauthoring段階では潰さない。
 * 配列が既に単打などで置いている文字（大文字・記号）には、Shift経路を足さない。
 *
 * 記号のShiftの組は既定でUS配列のもの。作者が組を定めている配列は `shiftedOverrides`
 * （単打で出る文字 -> Shiftを足して出る文字）で渡す。渡した文字は、そのキーのUS配列の組を置き換える。
 * 数字段の文字も対象にできる。
 */
export function withShiftedOutputs(
  layout: Layout,
  shiftKeys: readonly string[] = [SHIFT_KEY.L, SHIFT_KEY.R],
  shiftedOverrides?: Readonly<Record<string, string>>,
): Layout {
  return withShiftTable(layout, shiftKeys, shiftedTable(shiftedOverrides));
}

/**
 * 定義がShiftの面に置いた記号を作者の組として、通常Shiftの組に重ねる。
 * `authored` は、単打で出る文字 -> 定義がShiftの面に置いた記号。作者の組は出力ごとに1つで、その文字を出すキーすべてのUS配列の組を置き換える
 * （Shiftの面が置いていないキーでも、同じ文字を出すなら置き換わる）。
 * `authored` に無い文字を出すキーはUS配列の組のまま。ただし、定義が既に置いた記号を出すUS配列の組は、置かれた定義を優先するので足されない。
 * 定義が同じ記号を2つのキーに置くことがあるので、組の中の重複は弾かない。
 */
export function withAuthoredShiftedSymbols(
  layout: Layout,
  authored: Readonly<Record<string, string>>,
  shiftKeys: readonly string[] = [SHIFT_KEY.L, SHIFT_KEY.R],
): Layout {
  const table = Object.fromEntries(Object.entries(SHIFTED_ASCII).filter(([base]) => !Object.hasOwn(authored, base)));
  return withShiftTable(layout, shiftKeys, { ...table, ...authored });
}

function withShiftTable(layout: Layout, shiftKeys: readonly string[], table: Readonly<Record<string, string>>): Layout {
  const canonicalShiftKeys = [...new Set(shiftKeys.map(resolveKeyId))];
  if (canonicalShiftKeys.length === 0) {
    throw new Error('shiftKeysは1キー以上必要');
  }

  const map = new Map(layout.map);
  const canonicalInputs = cloneCanonicalInputs(layout.canonicalInputs);
  const layerDefinitions = [...(layout.layerDefinitions ?? [])];

  for (const [baseOutput, alternatives] of layout.canonicalInputs) {
    const shiftedOutput = shiftedOutputFor(baseOutput, table);
    if (shiftedOutput === undefined) continue;
    // 配列がその文字を既に置いている時は、置かれた定義を優先してShift経路を足さない。
    if (layout.canonicalInputs.has(shiftedOutput)) continue;

    for (const alternative of alternatives) {
      if (alternative.semanticInputs.length !== 1 || alternative.baseRealizations.length !== 1) continue;

      const sourceInput = alternative.semanticInputs[0];
      const sourceRealization = alternative.baseRealizations[0];
      if (
        sourceInput.physicalKeys.length !== 1 ||
        sourceRealization.actions.length !== 1 ||
        sourceRealization.actions[0].length !== 1 ||
        sourceRealization.defaultOutputKeys.length !== 1 ||
        (sourceRealization.defaultTriggerKeys?.length ?? 0) > 0
      )
        continue;

      const outputKey = resolveKeyId(sourceRealization.defaultOutputKeys[0]);

      for (const shiftKey of canonicalShiftKeys) {
        const physicalKeys = [outputKey, shiftKey].sort();
        const input: SemanticInput = {
          output: shiftedOutput,
          physicalKeys,
          // かな配列のShiftの面（triggerOrder=prefix）と同じ要件。Shiftは出力のキーより先に押す
          requirements: [
            { kind: 'overlap', keys: physicalKeys },
            { kind: 'order', before: [shiftKey], after: [outputKey] },
          ],
          capabilities: [{ kind: 'while-held', keys: [shiftKey] }],
          aggregationGroupId: SHIFT_LAYER_ID,
          classifications: [],
          roles: [
            {
              key: shiftKey,
              role: 'modifier',
              modifierGroupId: SHIFT_MODIFIER_GROUP_ID,
            },
          ],
          faceMemberships: [],
        };
        const shiftedAlternative: InputAlternative = {
          semanticInputs: [input],
          baseRealizations: [
            {
              input,
              actions: [[shiftKey, outputKey]],
              defaultOutputKeys: [outputKey],
              defaultTriggerKeys: [shiftKey],
              defaultHoldKeys: [shiftKey],
            },
          ],
          contextRequirements: [...alternative.contextRequirements],
          origin: 'sequence',
        };

        const current = canonicalInputs.get(shiftedOutput) ?? [];
        if (!current.some((candidate) => sameCanonicalAlternative(candidate, shiftedAlternative))) {
          canonicalInputs.set(shiftedOutput, [...current, shiftedAlternative]);
        }
      }

      if (!map.has(shiftedOutput)) {
        map.set(shiftedOutput, [[canonicalShiftKeys[0], outputKey]]);
      }
    }
  }

  if (!layerDefinitions.some((definition) => definition.id === SHIFT_LAYER_ID)) {
    layerDefinitions.push({
      id: SHIFT_LAYER_ID,
      kind: 'layer',
      label: 'Shift',
      presentationRole: 'modifier',
      presentationModeLabel: '同時',
    });
  }

  validateCanonicalInputMap(canonicalInputs);
  const legends = new Map(layout.legends);
  for (const shiftKey of canonicalShiftKeys) legends.set(shiftKey, 'Shift');

  return {
    ...layout,
    map,
    canonicalInputs,
    legends,
    layerDefinitions,
    shiftKeys: canonicalShiftKeys,
  };
}

/** 絞り込み用の読み・別名を足す（`Layout.aliases`）。 */
export function withAliases(layout: Layout, aliases: readonly string[]): Layout {
  return { ...layout, aliases: [...(layout.aliases ?? []), ...aliases] };
}

/** ローマ字テーブルを付ける。評価時にかなテキストがローマ字へ展開される */
export function withRomaji(layout: Layout, table: Map<string, string>): Layout {
  return { ...layout, romajiTable: table };
}

/**
 * 文字を1キー1アクションで出す経路ごとの、そのキーと経路の文脈条件。経路が無ければ空。
 * コンボの入力の文字を物理キーへ解決する規則で、`withCombos`と利用者が定義したコンボの重ね方（`input/combo-set/`）が共有する。
 */
export function singleActionKeyChoicesOf(
  layout: Pick<Layout, 'canonicalInputs'>,
  input: string,
): readonly { readonly key: string; readonly contextRequirements: readonly InputContextRequirement[] }[] {
  return (layout.canonicalInputs.get(input) ?? []).flatMap((alternative) => {
    if (alternative.baseRealizations.length !== 1) return [];
    const realization = alternative.baseRealizations[0];
    if (realization.actions.length !== 1 || realization.actions[0].length !== 1) return [];
    return [
      {
        key: resolveKeyId(realization.actions[0][0]),
        contextRequirements: alternative.contextRequirements,
      },
    ];
  });
}

/**
 * コンボを追加。入力は「その文字を出すキー」で指定する。
 * 物理位置ではなく文字で指すので、同じ定義を別の英字配列にも適用できる。
 */
export function withCombos(id: string, name: string, layout: Layout, combos: ComboDefinition[]): Layout {
  const map = new Map(layout.map);
  const canonicalInputs = cloneCanonicalInputs(layout.canonicalInputs);
  const layerDefinitions = [...(layout.layerDefinitions ?? [])];
  const resolvedComboDefinitions: ResolvedComboDefinition[] = [...(layout.resolvedComboDefinitions ?? [])];
  let hasCombo = layerDefinitions.some((definition) => definition.id === COMBO_LAYER_ID);
  const singleActionKeyChoices = (input: string) => singleActionKeyChoicesOf(layout, input);
  for (const [output, inputs, condition, presentation, classifications = []] of combos) {
    const keyChoices = inputs.map(singleActionKeyChoices);
    if (keyChoices.some((choices) => choices.length === 0)) continue;

    const combinations = keyChoices.reduce<{ keys: string[]; contextRequirements: InputContextRequirement[] }[]>(
      (acc, choices) =>
        acc.flatMap((prefix) =>
          choices.map((choice) => ({
            keys: [...prefix.keys, choice.key],
            contextRequirements: mergeContextRequirements(prefix.contextRequirements, choice.contextRequirements),
          })),
        ),
      [{ keys: [], contextRequirements: [] }],
    );
    const uniqueCombinations = [
      ...new Map(
        combinations.map(
          (combination) =>
            [
              [combination.keys.join('\u0000'), combination.contextRequirements.map((requirement) => requirement.kind).join('\u0001')].join('\u0002'),
              combination,
            ] as const,
        ),
      ).values(),
    ];
    const keys = uniqueCombinations[0].keys;
    const resolvedKeys = keys.map(resolveKeyId);
    const resolvedKeyVariants = uniqueCombinations.map((combination) => combination.keys.map(resolveKeyId));
    const foldTriggerInputs = presentation?.foldTriggerInputs;
    const foldTriggerKeys = foldTriggerInputs?.map((input) => singleActionKeyChoices(input)[0]?.key).filter((key): key is string => key !== undefined);
    const foldTriggerSet = new Set(foldTriggerKeys ?? []);
    const foldTargets =
      foldTriggerKeys !== undefined && foldTriggerInputs !== undefined && foldTriggerKeys.length === foldTriggerInputs.length
        ? resolvedKeys.filter((key) => !foldTriggerSet.has(key))
        : [];
    resolvedComboDefinitions.push({
      output,
      inputs: [...inputs],
      keys: resolvedKeys,
      ...(resolvedKeyVariants.length <= 1 ? {} : { keyVariants: resolvedKeyVariants }),
      ...(condition === undefined ? {} : { condition }),
      ...(presentation?.group === undefined ? {} : { group: presentation.group }),
      ...(foldTriggerInputs === undefined ? {} : { foldTriggerInputs: [...foldTriggerInputs] }),
      ...(foldTriggerKeys === undefined ? {} : { foldTriggerKeys }),
      ...(foldTargets.length === 1 ? { foldTargetKey: foldTargets[0] } : {}),
    });
    const comboContextRequirements: readonly InputContextRequirement[] = [
      ...(condition?.youonOnly ? [{ kind: 'youon-only' as const }] : []),
      ...(condition?.romajiOnly ? [{ kind: 'romaji-input' as const }] : []),
    ];
    const generatedAlternatives = uniqueCombinations.map((combination) =>
      compileSequenceInputAlternative(
        output,
        [combination.keys],
        COMBO_LAYER_ID,
        ['composition', ...classifications],
        mergeContextRequirements(combination.contextRequirements, comboContextRequirements),
        'combo',
      ),
    );
    for (const alternative of generatedAlternatives) {
      appendCanonicalAlternative(canonicalInputs, output, alternative);
    }

    // `map`などのpresentation metadataは、既にあるdefaultを上書きしない
    if (!map.has(output)) {
      const sequence: Sequence = [keys];
      map.set(output, sequence);
    }
    if (!hasCombo) {
      layerDefinitions.push({ id: COMBO_LAYER_ID, kind: 'combo', label: 'コンボ' });
      hasCombo = true;
    }
  }
  validateCanonicalInputMap(canonicalInputs);
  return {
    ...layout,
    id,
    name,
    map,
    canonicalInputs,
    resolvedComboDefinitions,
    layerDefinitions,
  };
}

/** ローマ字だけで成立するコンボ（`romajiOnly`）を持つ配列か。 */
export function hasRomajiOnlyCombos(layout: Layout): boolean {
  return (layout.resolvedComboDefinitions ?? []).some((combo) => combo.condition?.romajiOnly === true);
}

/**
 * 出力を、ローマ字を経る日本語の評価でだけ打てるものとして印を付ける。
 * 出力に対応する置き場の刻印（`legends`）も、英文では外す対象になる。
 */
export function withRomajiOnlyOutputs(layout: Layout, outputs: readonly string[]): Layout {
  return { ...layout, romajiOnlyOutputs: [...new Set([...(layout.romajiOnlyOutputs ?? []), ...outputs])] };
}

/**
 * ローマ字を経ない打ち方（英文の直接入力）で見える配列にする。
 * `romajiOnly`のコンボ（仕様 §4.3）を定義ごと外し、`romajiOnlyOutputs`の出力と置き場の刻印を外して、単打配置だけを残す。
 *
 * 配列は言語によらず1つだが、英文ではそのコンボ・出力は「配列に無い」扱いなので、
 * 評価（見出し探索・定義数B）だけでなく配列図・逆引き等の表示にも出さない。
 * 外す対象は条件付きalternativeだけで、同じ見出しに別のpathがあればそれは残る。
 */
export function withoutRomajiOnlyInputs(layout: Layout): Layout {
  const scoped = (layout.resolvedComboDefinitions ?? []).filter((combo) => combo.condition?.romajiOnly === true);
  const onlyOutputs = new Set(layout.romajiOnlyOutputs ?? []);
  if (scoped.length === 0 && onlyOutputs.size === 0) return layout;

  const canonicalInputs = new Map<string, InputAlternative[]>();
  for (const [output, alternatives] of layout.canonicalInputs) {
    if (onlyOutputs.has(output)) continue;
    const kept = alternatives.filter((alternative) => !alternative.contextRequirements.some((requirement) => requirement.kind === 'romaji-input'));
    if (kept.length > 0) canonicalInputs.set(output, kept);
  }
  // `map`はwithCombosが見出しを足しただけなので、canonicalから消えた見出しだけを落とす。
  const map = new Map(layout.map);
  for (const combo of scoped) {
    if (!canonicalInputs.has(combo.output)) map.delete(combo.output);
  }
  for (const output of onlyOutputs) map.delete(output);
  const legends = new Map([...layout.legends].filter(([, legend]) => !onlyOutputs.has(legend)));
  const resolvedComboDefinitions = (layout.resolvedComboDefinitions ?? []).filter((combo) => combo.condition?.romajiOnly !== true);
  // コンボ枠は、残るコンボ定義も面由来のコンボpathも無ければ層一覧から外す。
  // 残すと英文の層別集計にだけ空のコンボ枠が現れ、単打配置と数値の形が変わる。
  const comboLayerUsed =
    resolvedComboDefinitions.length > 0 ||
    [...canonicalInputs.values()].some((alternatives) =>
      alternatives.some((alternative) => alternative.semanticInputs.some((input) => input.aggregationGroupId === COMBO_LAYER_ID)),
    );
  const layerDefinitions = layout.layerDefinitions?.filter((definition) => comboLayerUsed || definition.id !== COMBO_LAYER_ID);

  const { resolvedComboDefinitions: _dropped, layerDefinitions: _layers, romajiOnlyOutputs: _outputs, ...rest } = layout;
  validateCanonicalInputMap(canonicalInputs);
  return {
    ...rest,
    map,
    canonicalInputs,
    legends,
    ...(resolvedComboDefinitions.length === 0 ? {} : { resolvedComboDefinitions }),
    ...(layerDefinitions === undefined ? {} : { layerDefinitions }),
  };
}
