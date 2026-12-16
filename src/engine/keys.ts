import { stableStringify } from './cache-key.ts';
import { MODEL_VERSION } from './model-version.ts';
import type { SetAnalyzerDefinition, SingleAnalyzerDefinition, TraceRequestInput } from '#analyzers/contract.ts';
import type { Layout } from '#input/layouts/types.ts';
import { tableIdentityOf } from '#input/layouts/table-identity.ts';
import type { AnalysisTarget } from '#input/setup/index.ts';
import type { EngineSetMemberInput } from './request.ts';
import type { ResolvedInput } from './resolved-input.ts';
import { describeResolvedInputError } from './resolved-input-errors.ts';

/**
 * Traceを決める中身だけを持つキー。
 *
 * 含めるもの: テキスト・コンボを止める境・表記のまま打つ語の候補・Layout（romaji表を含む最終形）・Geometry（指の割り当てを含む）・
 * TracePolicy。Setupのid・ラベル・色、カスケードの出どころ・診断は含めない
 * （`ResolvedInput.cascade`はキーの計算に使わない）。
 * modelVersionも含める。Trace生成のロジックが変われば別キーになり、旧キャッシュへは
 * 当たらなくなる。
 *
 * LayoutとGeometryをまるごと含めるのは、自作配列・自作物理配列・自作ローマ字規則の編集を
 * キーへ自動で反映するため。idだけをキーにすると、同じidのまま中身を編集した時に
 * 古いTraceを返してしまう。Layoutは`canonicalInputs`やUI専用の`legends`等も持つが、
 * 「Trace生成に使うフィールドだけを選ぶ」よりも「解決済みの入力をまるごとキーにする」方が、
 * 生成側が参照するフィールドを増やした時にキーの更新を忘れる事故を防げる
 * （代わりに、数値に影響しないフィールドの編集でも再計算が走ることがある。
 * 大きくしなくてよい規模のキャッシュなので、この向きを採る）。
 * 表から作った組み込みの配列だけは、中身の代わりに識別子（配列のidと表の中身から決まる）を入れる。
 * 数十MBの配列を文字列にする時間を省くためで、派生させた配列は識別子を持たないので中身で区別する。
 *
 * 引数を`TraceRequestInput`（`TraceRequester`が差し替えられるフィールドの集合）に絞っている。
 * ここでキーに足すフィールドは`TraceRequestInput`にも足さないとコンパイルが通らないので、
 * 「キーには効くのに依頼側から差し替えられない」ずれが型で止まる。
 */
export function traceKeyOf(input: TraceRequestInput): string {
  const known = traceKeyByInput.get(input);
  if (known !== undefined) return known;
  const key = stableStringify({
    modelVersion: MODEL_VERSION,
    text: input.text,
    layout: layoutKeyOf(input.layout),
    geometry: input.geometry,
    tracePolicy: input.tracePolicy,
    comboBarriers: input.comboBarriers,
    notationWords: input.notationWords,
  });
  traceKeyByInput.set(input, key);
  return key;
}

/**
 * Traceのキーに入れる配列の値。表から作った配列は識別子だけを入れる（`input/layouts/table-identity.ts`）。
 * 識別子を持たない配列（派生した配列・自作の配列）は、中身をそのまま入れる。
 */
function layoutKeyOf(layout: Layout | undefined): unknown {
  const identity = layout === undefined ? undefined : tableIdentityOf(layout);
  return identity === undefined ? layout : { tableIdentity: identity };
}

/**
 * 同じ入力オブジェクトに対するキーの使い回し。1回の依頼でも、ペインの同期引き・Workerへの依頼・
 * 抽出のキーで同じ入力のキーを何度も求める。長いテキストでは文字列化が無視できないので、
 * 入力ごとに1回で済ませる。解決済み入力は作った後に書き換えない値なので、キーは変わらない。
 */
const traceKeyByInput = new WeakMap<object, string>();

/**
 * 解釈のキー = Traceのキー + 解釈の値。
 * chain/arpeggio解釈は全体とWorkspaceのレベルに置けるが、さらにレベルが広がっても
 * このキーの形は変わらない。
 *
 * 打鍵再生の解析設定（時間モデルと速度平均の項目）と個人速度の保存値は含めない。
 * 解釈は構造 + 共通指標だけを扱い、これらで結果が変わらないため。抽出のキーにだけ入る（`singleExtractionKeyOf`）。
 */
export function interpretationKeyOf(input: ResolvedInput, traceKey: string): string {
  return stableStringify({
    traceKey,
    chainInterpretation: input.chainInterpretation,
    arpeggioInterpretation: input.arpeggioInterpretation,
    // テキストは前処理の後の値でTraceのキーに入る。同じ前処理後のテキストでも、記号と英数字の範囲の条件は数値の出どころとして運ぶ
    keepSymbols: input.keepSymbols,
    keepAlphanumerics: input.keepAlphanumerics,
    // 読みに直した後のテキストが同じでも、直した辞書の版や直せなかった事実は数値の出どころとして運ぶ
    reading: input.reading,
    // 重ねた配列が同じでも、組の名前と外したコンボの数は数値の出どころとして運ぶ
    comboSet: input.comboSet,
    // 読みが同じでも、読みに置き換えた語の表記の字数が違えば文字数Wが変わる（`今日` と `京`）
    notationExcess: input.notationExcess,
  });
}

/**
 * 抽出のキー = 解釈のキー + Analyzer id + 抽出に効くoptions + 抽出が読む資産（`AnalyzerDefinition.assetsKeyOf`）。
 *
 * 抽出が読む資産（個人速度の保存値など）は、Traceと解釈のキーに入れない。変えた時に作り直すのは抽出だけで、
 * Traceと構造解析は作り直さない。資産のうちキーに入れる分は、解析設定に照らして各Analyzerが決める
 * （個人速度を適用しない設定の時は、保存値が変わっても抽出を作り直さない）。
 *
 * 「抽出に効くoptions」の判定は`AnalyzerDefinition.extractKeyOf(options)`（`analyzers/contract.ts`）
 * がすでに行っている。見た目だけの項目はそこで返り値から外れているので、ここでは
 * その返り値をそのままキーへ畳み込むだけでよい（同じ判断を2箇所で持たない）。
 *
 * modelVersionを明示的には混ぜない: `interpretationKey`の中の`traceKey`がすでに
 * `MODEL_VERSION`を含む（`traceKeyOf`参照）ので、モデルの版が上がれば`interpretationKey`
 * ごと変わり、この抽出キーも自然に別物になる。
 */
export function analyzerExtractionKeyOf(
  interpretationKey: string,
  definitionId: string,
  extractionRelevantOptions: unknown,
  extractionAssetsKey: unknown,
): string {
  return stableStringify({
    interpretationKey,
    definitionId,
    options: extractionRelevantOptions,
    assets: extractionAssetsKey,
  });
}

/**
 * 集合対象の抽出キー = 各メンバーの解釈キー（または失敗の印）の**列** + Analyzer id +
 * 抽出に効くoptions。
 *
 * ## 順序を含める判断（PR「決めきれなかった点」ではなく、ここで決めて理由を残す）
 *
 * 集合対象のAnalyzer（比較表）は行の並び順をそのまま画面に出す（集合はページ
 * 自身が持つ「集合・並び順・基準」の一部）。同じ集合でも並び順が変われば表の見た目
 * （行の順序・基準行からの相対位置）が変わるので、**表示に意味がある**。ここでは
 * 「意味があるなら順序込み」という基準に従い、`members`を渡された順のまま
 * キーに畳み込む（ソートしない）。結果として、同じ集合でも並び替えるとキャッシュは
 * 当たらず再計算になるが、対象は多くても数十件の比較なので計算コストは小さい。
 *
 * 各メンバーは `{ target, memberKey }` の組で表す。`memberKey`は解決できたメンバーなら
 * そのメンバーの解釈キー、解決に失敗したメンバーなら失敗の種類（`kind`）を含む印
 * （`AnalyzerSetMemberFailure`の`kind`と`message`）にする。同じ枠・同じ`kind`でも、失敗の中身
 * （どの参照が切れたか、どのテキストに使えないか）で`message`が変わり、抽出はそれを結果に載せて返す。
 * `message`を含めないと、文言だけが違う失敗が前の文言の結果を引いてしまう。`target`（`AnalysisTarget`）を含めるのは、同じ中身の
 * 対象が集合の複数枠に並ぶ場合（同一Setupを重ねて基準比較する等）でも枠ごとに区別するため
 * （`traceKeyOf`がSetupのidをキーから意図的に除くのとは逆に、ここでは「集合の中の
 * どの枠か」を区別する必要がある）。
 */
export function setAnalyzerExtractionKeyOf(
  members: readonly { readonly target: AnalysisTarget; readonly memberKey: unknown; readonly assetsKey?: unknown }[],
  definitionId: string,
  extractionRelevantOptions: unknown,
): string {
  return stableStringify({
    members,
    definitionId,
    options: extractionRelevantOptions,
  });
}

/**
 * 単一対象の抽出キーを解決済み入力から一気に作る。キャッシュ本体（`cache.ts`）と、Workerの結果を
 * メインスレッドに写して同期に引く側（`worker-client.ts`）が同じキーで引くための共通の入口。
 * 2か所で組み立てを書き分けると、片方だけ直してキーがずれ、当たるはずの結果を外す。
 */
export function singleExtractionKeyOf<Options>(
  input: ResolvedInput,
  definition: Pick<SingleAnalyzerDefinition<Options>, 'id' | 'extractKeyOf' | 'assetsKeyOf'>,
  options: Options,
): string {
  return analyzerExtractionKeyOf(
    interpretationKeyOf(input, traceKeyOf(input)),
    definition.id,
    definition.extractKeyOf(options),
    definition.assetsKeyOf(options, input.extractionAssets),
  );
}

/**
 * Traceと構造解析の入力が同じなら同じ値、違えば別の値になる識別子（`SingleAnalyzerExtractContext.basisId`）。
 * 解釈のキーを53bitのハッシュにして短くする。抽出の結果を作り直した時に、結果を受け取る側が
 * 入力の同一性を比べるだけの用途なので、キャッシュのキーと違って衝突を許容する（確率は約2^-53）。
 */
export function basisIdOf(input: ResolvedInput): string {
  const text = interpretationKeyOf(input, traceKeyOf(input));
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** 集合のメンバー1枠のキー。解決できた枠は解釈キー、失敗した枠は失敗の種類と文言の印（`setAnalyzerExtractionKeyOf`参照）。 */
export function setMemberKeyOf(member: EngineSetMemberInput): unknown {
  return member.resolution.ok
    ? interpretationKeyOf(member.resolution.input, traceKeyOf(member.resolution.input))
    : { failed: member.resolution.error.kind, message: describeResolvedInputError(member.resolution.error) };
}

/** 集合対象の抽出キーを、メンバー（表示順）から一気に作る。`singleExtractionKeyOf`と同じ理由で共通の入口にする。 */
export function setExtractionKeyOf<Options>(
  members: readonly EngineSetMemberInput[],
  definition: Pick<SetAnalyzerDefinition<Options>, 'id' | 'extractKeyOf' | 'assetsKeyOf'>,
  options: Options,
): string {
  return setAnalyzerExtractionKeyOf(
    members.map((member) => setKeyMemberOf(member, definition, options)),
    definition.id,
    definition.extractKeyOf(options),
  );
}

/** 集合のメンバー1枠の、抽出のキーの要素。資産の値が`null`の枠は`assetsKey`を持たない（資産を読まない抽出のキーを変えない）。 */
export function setKeyMemberOf<Options>(
  member: EngineSetMemberInput,
  definition: Pick<SetAnalyzerDefinition<Options>, 'assetsKeyOf'>,
  options: Options,
): { readonly target: AnalysisTarget; readonly memberKey: unknown; readonly assetsKey?: unknown } {
  const memberKey = setMemberKeyOf(member);
  const assetsKey = member.resolution.ok ? definition.assetsKeyOf(options, member.resolution.input.extractionAssets) : null;
  return assetsKey === null ? { target: member.target, memberKey } : { target: member.target, memberKey, assetsKey };
}
