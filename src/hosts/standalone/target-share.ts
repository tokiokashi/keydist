import * as v from 'valibot';
import type { Layout } from '#input/layouts/types.ts';
import type { PhysicalShape } from '#input/shapes/geometry.ts';
import { decodeDroppingInvalid, type CodecDiagnostic } from '#input/codec/index.ts';
import { analysisTargetKey, effectiveLabel, type AnalysisTarget, type Setup } from '#input/setup/index.ts';
import { builtinTextById } from '#input/text/builtin.ts';
import type { TextRef, TextSelectionState } from '#input/text/selection.ts';

/**
 * 個別画面の共有リンクに載せる対象の読み書き。純粋な部分だけを持ち、URLやhistoryには触らない。
 *
 * 対象は次の形の参照文字列で運ぶ。
 * - `layout:<id>`: 組み込みの配列。idは組み込みの定義そのもので、どの端末でも同じ配列を指すので、そのまま開く
 * - `user-layout:<名前>` / `setup:<名前>`: 自作の配列・Setup。idは端末ごとの値で受け取った側には意味が無いので、
 *   名前だけを載せて、受け取った側で同じ名前のものを探す（無ければ「見つからない」と示す）
 *
 * パラメータは Single が `target`、Multi が `targets`（対象ごとに繰り返す。並び順ごと運ぶ。色の番号は運ばず、受け取った側で配る）と
 * `baseline`（比較表の基準）。Multiの対象を1つの値へカンマで詰めないのは、名前がカンマを含みうるため。
 *
 * 外から来る値なので、資産と同じcodecの境界（valibot + `decodeDroppingInvalid`）を通し、
 * 件数と1件の長さに上限を置く（共有リンクのサイズ上限）。
 */

export const SHARE_TARGET_PARAM = 'target';
export const SHARE_TARGETS_PARAM = 'targets';
export const SHARE_BASELINE_PARAM = 'baseline';
/**
 * 打鍵再生の画面を開く時の最初の文字位置（計算に使ったテキストの文字位置。先頭が0）。
 * 別の画面の図（Run Chart）で押した点から開く時に付く。開いた時の最初の位置にだけ使い、受け取ったらURLから消す。
 */
export const SHARE_POSITION_PARAM = 'position';

/** 組み込みのテキストのid（例: `builtin:ja.legacy`）。自作のテキストは運ばない。 */
export const SHARE_TEXT_PARAM = 'text';
/** テキストのidの長さの上限。組み込みのidはこれより十分短い。 */
export const SHARE_MAX_TEXT_ID_LENGTH = 100;

/** 1つのリンクが運ぶ対象の件数の上限。組み込みの配列を全部並べても収まる数にしてある。 */
export const SHARE_MAX_TARGETS = 40;
/** 参照1件の長さの上限（名前の長さを含む）。 */
export const SHARE_MAX_REF_LENGTH = 200;

export type TargetRef =
  | { readonly kind: 'layout'; readonly layoutId: string }
  | { readonly kind: 'user-layout'; readonly name: string }
  | { readonly kind: 'setup'; readonly name: string };

/** 参照を探す・作るのに要る手持ち。 */
export interface TargetShareSource {
  readonly layouts: ReadonlyMap<string, Layout>;
  /** `layouts`のうち自作の配列のid。 */
  readonly userLayoutIds: ReadonlySet<string>;
  readonly shapes: ReadonlyMap<string, PhysicalShape>;
  readonly setups: readonly Setup[];
}

/**
 * 受け取る側が読める参照の形。名前は先頭が空白でなく、改行を含まない（`.`は改行に一致しない）。
 * 送る側も同じ判定で載せるかを決めるので、受け取る側が読めない参照はリンクに載らない。
 */
const REF_PATTERN = /^(?:layout|user-layout|setup):\S.*$/;

const refSchema = v.pipe(v.string(), v.maxLength(SHARE_MAX_REF_LENGTH), v.regex(REF_PATTERN));

/** 参照が、受け取る側で読み取れる形か（長さの上限と名前の形）。 */
export function isReadableTargetRef(ref: string): boolean {
  return ref.length <= SHARE_MAX_REF_LENGTH && REF_PATTERN.test(ref);
}

/** 壊れていれば`undefined`（診断を積んで、その参照だけを捨てる）。 */
export function decodeTargetRef(raw: string, path: string, diagnostics: CodecDiagnostic[]): TargetRef | undefined {
  const checked = decodeDroppingInvalid(refSchema, raw, path, diagnostics);
  if (checked === undefined) return undefined;
  const colon = checked.indexOf(':');
  const prefix = checked.slice(0, colon);
  const rest = checked.slice(colon + 1);
  if (prefix === 'layout') return { kind: 'layout', layoutId: rest };
  return prefix === 'user-layout' ? { kind: 'user-layout', name: rest } : { kind: 'setup', name: rest };
}

/** Setupを名前で指す時の名前。ユーザーが付けたラベルがあればそれ、無ければ「配列名/物理配列名」。 */
function setupShareName(setup: Setup, source: TargetShareSource): string {
  return effectiveLabel(setup.label) ?? `${source.layouts.get(setup.layoutId)?.name ?? ''}/${source.shapes.get(setup.shapeId)?.name ?? ''}`;
}

/** 対象が参照として載るか。載らない理由を持つ。 */
export type TargetRefEncoding =
  | { readonly ok: true; readonly ref: string }
  /** 手持ちに無い対象（削除されたSetup・配列）。載せる名前が無い。 */
  | { readonly ok: false; readonly reason: 'missing' }
  /** 参照が長さの上限を超える。受け取った側が読めないので載せない。`name`は画面に出す名前。 */
  | { readonly ok: false; readonly reason: 'too-long'; readonly kind: 'user-layout' | 'setup'; readonly name: string }
  /** 名前が空・先頭が空白・改行を含むのいずれかで、受け取った側が読めない。 */
  | { readonly ok: false; readonly reason: 'unreadable-name'; readonly kind: 'user-layout' | 'setup'; readonly name: string };

/** 対象を参照へ。載せられない時は理由を返す。 */
export function encodeTargetRef(target: AnalysisTarget, source: TargetShareSource): TargetRefEncoding {
  let kind: 'layout' | 'user-layout' | 'setup';
  let ref: string;
  let name = '';
  if (target.kind === 'layout') {
    const layout = source.layouts.get(target.layoutId);
    if (layout === undefined) return { ok: false, reason: 'missing' };
    if (source.userLayoutIds.has(target.layoutId)) {
      kind = 'user-layout';
      name = layout.name;
      ref = `user-layout:${name}`;
    } else {
      kind = 'layout';
      ref = `layout:${target.layoutId}`;
    }
  } else {
    const setup = source.setups.find((s) => s.id === target.setupId);
    if (setup === undefined) return { ok: false, reason: 'missing' };
    kind = 'setup';
    name = setupShareName(setup, source);
    ref = `setup:${name}`;
  }
  if (kind !== 'layout' && !isReadableTargetRef(ref)) {
    return ref.length > SHARE_MAX_REF_LENGTH ? { ok: false, reason: 'too-long', kind, name } : { ok: false, reason: 'unreadable-name', kind, name };
  }
  return { ok: true, ref };
}

export type TargetRefResolution =
  | { readonly ok: true; readonly target: AnalysisTarget }
  /** `name`は画面に出せる名前。組み込みのidはこのバージョンに無いだけで名前を持たないので`undefined`。 */
  | { readonly ok: false; readonly kind: TargetRef['kind']; readonly name: string | undefined };

/** 参照を、この端末の手持ちの対象へ。同じ名前が複数あれば一覧の先頭のもの。 */
export function resolveTargetRef(ref: TargetRef, source: TargetShareSource): TargetRefResolution {
  if (ref.kind === 'layout') {
    const found = source.layouts.has(ref.layoutId) && !source.userLayoutIds.has(ref.layoutId);
    return found ? { ok: true, target: { kind: 'layout', layoutId: ref.layoutId } } : { ok: false, kind: 'layout', name: undefined };
  }
  if (ref.kind === 'user-layout') {
    for (const layout of source.layouts.values()) {
      if (source.userLayoutIds.has(layout.id) && layout.name === ref.name) {
        return { ok: true, target: { kind: 'layout', layoutId: layout.id } };
      }
    }
    return { ok: false, kind: 'user-layout', name: ref.name };
  }
  const setup = source.setups.find((s) => setupShareName(s, source) === ref.name);
  return setup === undefined ? { ok: false, kind: 'setup', name: ref.name } : { ok: true, target: { kind: 'setup', setupId: setup.id } };
}

/** 共有URLを作った時に、送る側へ伝えること。 */
export interface ShareEncodeNotice {
  /** 手持ちに無く、載せられなかった対象の件数。 */
  readonly missing: number;
  /** 名前が長すぎて載せられなかった自作の配列・Setupの名前。 */
  readonly tooLong: readonly { readonly kind: 'user-layout' | 'setup'; readonly name: string }[];
  /** 名前が空・先頭が空白・改行を含むため載せられなかった自作の配列・Setupの名前。 */
  readonly unreadableNames: readonly { readonly kind: 'user-layout' | 'setup'; readonly name: string }[];
  /** 件数の上限を超えて載せられなかった対象の件数。 */
  readonly overLimit: number;
  /** 名前だけを載せた自作の配列の名前。受け取った側に同じ名前の配列が無いと開けない。 */
  readonly nameOnlyLayouts: readonly string[];
}

export interface EncodedTargetShare {
  readonly params: URLSearchParams;
  readonly notice: ShareEncodeNotice;
}

interface EncodeNoticeBuilder {
  missing: number;
  tooLong: { kind: 'user-layout' | 'setup'; name: string }[];
  unreadableNames: { kind: 'user-layout' | 'setup'; name: string }[];
  overLimit: number;
  nameOnlyLayouts: string[];
}

function newEncodeNotice(): EncodeNoticeBuilder {
  return { missing: 0, tooLong: [], unreadableNames: [], overLimit: 0, nameOnlyLayouts: [] };
}

/** 参照を足す。載らない時は理由を`notice`へ積み、`undefined`を返す。 */
function encodeInto(target: AnalysisTarget, source: TargetShareSource, notice: EncodeNoticeBuilder): string | undefined {
  const encoded = encodeTargetRef(target, source);
  if (encoded.ok) {
    if (encoded.ref.startsWith('user-layout:')) notice.nameOnlyLayouts.push(encoded.ref.slice('user-layout:'.length));
    return encoded.ref;
  }
  if (encoded.reason === 'missing') notice.missing += 1;
  else if (encoded.reason === 'too-long') notice.tooLong.push({ kind: encoded.kind, name: encoded.name });
  else notice.unreadableNames.push({ kind: encoded.kind, name: encoded.name });
  return undefined;
}

/** Singleの対象をURLへ。載せられなければ何も足さず、理由を返す。 */
export function encodeSingleTargetToUrl(target: AnalysisTarget, source: TargetShareSource): EncodedTargetShare {
  const params = new URLSearchParams();
  const notice = newEncodeNotice();
  const ref = encodeInto(target, source, notice);
  if (ref !== undefined) params.set(SHARE_TARGET_PARAM, ref);
  return { params, notice };
}

/**
 * Multiの集合をURLへ。`targets`は加えた順（`MultiTargetSelection.targets`の順）で運ぶ。
 * `baseline`は効いている基準（集合に含まれるもの。`effectiveMultiBaseline`）を渡す。
 * 基準は、対象として載った時だけ運ぶ（受け取った側は集合に無い基準を捨てるため）。
 */
export function encodeMultiTargetsToUrl(
  targets: readonly AnalysisTarget[],
  baseline: AnalysisTarget | undefined,
  source: TargetShareSource,
): EncodedTargetShare {
  const params = new URLSearchParams();
  const notice = newEncodeNotice();
  const carried = new Set<string>();
  for (const target of targets.slice(0, SHARE_MAX_TARGETS)) {
    const ref = encodeInto(target, source, notice);
    if (ref === undefined) continue;
    params.append(SHARE_TARGETS_PARAM, ref);
    carried.add(analysisTargetKey(target));
  }
  notice.overLimit = Math.max(0, targets.length - SHARE_MAX_TARGETS);
  if (baseline !== undefined && carried.has(analysisTargetKey(baseline))) {
    const ref = encodeTargetRef(baseline, source);
    if (ref.ok) params.set(SHARE_BASELINE_PARAM, ref.ref);
  }
  return { params, notice };
}

export interface SharedTargetsNotice {
  /** 手持ちに無かった自作の配列・Setupの名前（画面に出す）。 */
  readonly notFound: readonly { readonly kind: 'user-layout' | 'setup'; readonly name: string }[];
  /** 参照の形が崩れていて読み取れなかった件数（長さの上限を超えた値を含む）。 */
  readonly unreadable: number;
  /** 組み込みの配列のidが、この版に無かった件数。 */
  readonly missingBuiltin: number;
  /** 件数の上限を超えて開かなかった対象の件数。 */
  readonly overLimit: number;
}

export type SharedTargetsKind = 'single' | 'multi';

/** この画面が読むパラメータ名（取り込んだ後にURLから消す）。 */
export function sharedTargetParamNames(kind: SharedTargetsKind): readonly string[] {
  return kind === 'single' ? [SHARE_TARGET_PARAM] : [SHARE_TARGETS_PARAM, SHARE_BASELINE_PARAM];
}

/** 共有リンクにこの画面の対象を運ぶパラメータがあるか。 */
export function hasSharedTargetParams(search: string, kind: SharedTargetsKind): boolean {
  const params = new URLSearchParams(search);
  return sharedTargetParamNames(kind).some((name) => params.has(name));
}

interface NoticeBuilder {
  readonly notFound: { kind: 'user-layout' | 'setup'; name: string }[];
  unreadable: number;
  missingBuiltin: number;
  overLimit: number;
}

function newNoticeBuilder(): NoticeBuilder {
  return { notFound: [], unreadable: 0, missingBuiltin: 0, overLimit: 0 };
}

function resolveAll(
  raws: readonly string[],
  path: string,
  source: TargetShareSource,
  diagnostics: CodecDiagnostic[],
  notice: NoticeBuilder,
): AnalysisTarget[] {
  const found: AnalysisTarget[] = [];
  raws.forEach((raw, index) => {
    const ref = decodeTargetRef(raw, `${path}[${index}]`, diagnostics);
    if (ref === undefined) {
      notice.unreadable += 1;
      return;
    }
    const resolution = resolveTargetRef(ref, source);
    if (resolution.ok) {
      found.push(resolution.target);
    } else if (resolution.kind === 'layout') {
      notice.missingBuiltin += 1;
    } else if (!notice.notFound.some((item) => item.kind === resolution.kind && item.name === resolution.name)) {
      notice.notFound.push({ kind: resolution.kind, name: resolution.name! });
    }
  });
  return found;
}

export interface DecodedSingleTarget {
  readonly present: boolean;
  readonly target: AnalysisTarget | undefined;
  readonly notice: SharedTargetsNotice;
}

export function decodeSingleTargetFromUrl(params: URLSearchParams, source: TargetShareSource, diagnostics: CodecDiagnostic[]): DecodedSingleTarget {
  const notice = newNoticeBuilder();
  const raw = params.get(SHARE_TARGET_PARAM);
  if (raw === null) return { present: false, target: undefined, notice };
  const [target] = resolveAll([raw], `url.${SHARE_TARGET_PARAM}`, source, diagnostics, notice);
  return { present: true, target, notice };
}

export interface DecodedMultiTargets {
  readonly present: boolean;
  /** 手持ちで解決できた対象。リンクの並びのまま、重複は先に出たものだけ。 */
  readonly targets: readonly AnalysisTarget[];
  /** 集合に含まれる時だけ持つ。 */
  readonly baseline: AnalysisTarget | undefined;
  readonly notice: SharedTargetsNotice;
}

export function decodeMultiTargetsFromUrl(params: URLSearchParams, source: TargetShareSource, diagnostics: CodecDiagnostic[]): DecodedMultiTargets {
  const notice = newNoticeBuilder();
  const rawTargets = params.getAll(SHARE_TARGETS_PARAM);
  const rawBaseline = params.get(SHARE_BASELINE_PARAM);
  if (rawTargets.length === 0 && rawBaseline === null) return { present: false, targets: [], baseline: undefined, notice };

  if (rawTargets.length > SHARE_MAX_TARGETS) {
    diagnostics.push({ path: `url.${SHARE_TARGETS_PARAM}`, message: `対象は${SHARE_MAX_TARGETS}件までのため超過分を捨てました` });
    notice.overLimit += rawTargets.length - SHARE_MAX_TARGETS;
  }
  const resolved = resolveAll(rawTargets.slice(0, SHARE_MAX_TARGETS), `url.${SHARE_TARGETS_PARAM}`, source, diagnostics, notice);
  const seen = new Set<string>();
  const targets = resolved.filter((target) => {
    const key = analysisTargetKey(target);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // 集合に含まれない基準は効かないので捨てる（集合の外の対象を基準にしない。`withMultiBaseline`と同じ規則）。
  let baseline: AnalysisTarget | undefined;
  if (rawBaseline !== null) {
    const [resolvedBaseline] = resolveAll([rawBaseline], `url.${SHARE_BASELINE_PARAM}`, source, diagnostics, notice);
    if (resolvedBaseline !== undefined && seen.has(analysisTargetKey(resolvedBaseline))) baseline = resolvedBaseline;
  }
  return { present: true, targets, baseline, notice };
}

const MAX_NAMES_SHOWN = 3;

/**
 * 取り込めなかった対象を伝える文（画面に出す）。何も無ければ空。
 * 名前は先頭の数件だけ出し、残りは件数にする。
 */
export function describeSharedTargetsNotice(notice: SharedTargetsNotice): readonly string[] {
  const lines: string[] = [];
  if (notice.notFound.length > 0) {
    const names = notice.notFound
      .slice(0, MAX_NAMES_SHOWN)
      .map((item) => (item.kind === 'setup' ? `Setup「${item.name}」` : `自作の配列「${item.name}」`));
    const rest = notice.notFound.length - names.length;
    lines.push(`共有された${names.join('・')}${rest > 0 ? `ほか${rest}件` : ''}は、この端末に見つかりませんでした`);
  }
  if (notice.unreadable > 0) {
    lines.push(`共有リンクの一部（${notice.unreadable}件）を読み取れませんでした。リンクが途中で切れている可能性があります`);
  }
  if (notice.missingBuiltin > 0) {
    lines.push(`共有された配列のうち${notice.missingBuiltin}件は、このバージョンにありません`);
  }
  if (notice.overLimit > 0) {
    lines.push(`共有リンクの対象は${SHARE_MAX_TARGETS}件までのため、超えた分（${notice.overLimit}件）は開きませんでした`);
  }
  return lines;
}

/** 名前の表示の長さ。長すぎて載らなかった名前をそのまま出すと画面を埋めるので切る。 */
const MAX_NAME_CHARS = 20;

function quoteName(item: { readonly kind: 'user-layout' | 'setup'; readonly name: string }): string {
  const flat = item.name.replace(/\s+/g, ' ');
  const name = flat.length > MAX_NAME_CHARS ? `${flat.slice(0, MAX_NAME_CHARS)}…` : flat;
  return item.kind === 'setup' ? `Setup「${name}」` : `自作の配列「${name}」`;
}

/**
 * 共有URLを作った送る側へ、リンクで起きることを伝える文（画面に出す）。何も無ければ空。
 * 載らなかった対象と、名前だけが載った自作の配列（受け取った側に同じ名前が無いと開けない）を分けて書く。
 */
export function describeShareEncodeNotice(notice: ShareEncodeNotice): readonly string[] {
  const lines: string[] = [];
  if (notice.missing > 0) {
    lines.push(`削除済みの対象（${notice.missing}件）はリンクに載りませんでした`);
  }
  if (notice.tooLong.length > 0) {
    const names = notice.tooLong.slice(0, MAX_NAMES_SHOWN).map(quoteName);
    const rest = notice.tooLong.length - names.length;
    lines.push(`名前が長すぎる${names.join('・')}${rest > 0 ? `ほか${rest}件` : ''}はリンクに載りませんでした`);
  }
  if (notice.unreadableNames.length > 0) {
    const names = notice.unreadableNames.slice(0, MAX_NAMES_SHOWN).map(quoteName);
    const rest = notice.unreadableNames.length - names.length;
    lines.push(`リンクで運べない名前（空・先頭が空白・改行を含む）の${names.join('・')}${rest > 0 ? `ほか${rest}件` : ''}はリンクに載りませんでした`);
  }
  if (notice.overLimit > 0) {
    lines.push(`対象は${SHARE_MAX_TARGETS}件までのため、超えた分（${notice.overLimit}件）はリンクに載りませんでした`);
  }
  if (notice.nameOnlyLayouts.length > 0) {
    const names = notice.nameOnlyLayouts.slice(0, MAX_NAMES_SHOWN).map((name) => quoteName({ kind: 'user-layout', name }));
    const rest = notice.nameOnlyLayouts.length - names.length;
    lines.push(`${names.join('・')}${rest > 0 ? `ほか${rest}件` : ''}は名前だけがリンクに載ります。受け取った側に同じ名前の配列が無いと開けません`);
  }
  return lines;
}

/** 最初の文字位置のパラメータを読む。無い・整数でない・負の値は`undefined`。 */
export function decodePlaybackPositionFromUrl(params: URLSearchParams): number | undefined {
  const raw = params.get(SHARE_POSITION_PARAM);
  if (raw === null || !/^\d{1,9}$/.test(raw)) return undefined;
  return Number(raw);
}

/** 図で押した点から打鍵再生の画面を開くための、対象と最初の文字位置のパラメータ。対象を参照として運べない時は`undefined`。 */
export function encodePlaybackOpenParams(target: AnalysisTarget, charPosition: number, source: TargetShareSource): URLSearchParams | undefined {
  const { params } = encodeSingleTargetToUrl(target, source);
  if (!params.has(SHARE_TARGET_PARAM)) return undefined;
  params.set(SHARE_POSITION_PARAM, String(Math.max(0, Math.floor(charPosition))));
  return params;
}

const textIdSchema = v.pipe(v.string(), v.maxLength(SHARE_MAX_TEXT_ID_LENGTH));

/**
 * 選んでいるテキストをURLへ。組み込みのテキストだけ`text`に載せる。
 * 自作のテキストの名前と本文は受け取った側の手持ちに無く、本文は長いので載せない（`userText`で送る側へ示す）。
 */
export function encodeTextToUrl(selection: TextSelectionState): { readonly params: URLSearchParams; readonly userText: boolean } {
  const params = new URLSearchParams();
  if (selection.ref.kind === 'builtin') params.set(SHARE_TEXT_PARAM, selection.ref.id);
  return { params, userText: selection.ref.kind === 'user' };
}

/** 自作のテキストを選んでいてリンクに載らなかった時に、送る側へ示す文。 */
export function describeTextShareNotice(userText: boolean): readonly string[] {
  return userText ? ['自作のテキストはリンクに載りません。開いた側では、その人が選んでいるテキストのままです'] : [];
}

/**
 * 既定と違う条件がある対象を共有する時に、送る側へ示す文。条件はリンクに載らず、開いた側では開いた人の条件で計算する。
 * `labels`は既定と違う項目の名前。先頭の数件だけ出し、残りは件数にする。
 */
export function describeConditionShareNotice(labels: readonly string[]): readonly string[] {
  if (labels.length === 0) return [];
  const shown = labels.slice(0, MAX_NAMES_SHOWN);
  const rest = labels.length - shown.length;
  return [`${shown.join('・')}${rest > 0 ? `ほか${rest}件` : ''}の変更はリンクに載りません。開いた人の画面では、その人の条件で計算します`];
}

export interface DecodedSharedText {
  readonly present: boolean;
  /** この版にある組み込みのテキストを指せた時だけ持つ。 */
  readonly ref: TextRef | undefined;
}

/** `text`を読む。長さの上限を超える値・このバージョンに無いidは`ref`が`undefined`になり、診断を積む。 */
export function decodeTextFromUrl(params: URLSearchParams, diagnostics: CodecDiagnostic[]): DecodedSharedText {
  const raw = params.get(SHARE_TEXT_PARAM);
  if (raw === null) return { present: false, ref: undefined };
  const path = `url.${SHARE_TEXT_PARAM}`;
  const id = decodeDroppingInvalid(textIdSchema, raw, path, diagnostics);
  if (id === undefined) return { present: true, ref: undefined };
  if (builtinTextById(id) === undefined) {
    diagnostics.push({ path, message: 'このバージョンに無いテキストのため取り込みませんでした' });
    return { present: true, ref: undefined };
  }
  return { present: true, ref: { kind: 'builtin', id } };
}

/** 取り込めなかったテキストを伝える文（画面に出す）。 */
export const SHARED_TEXT_UNREADABLE_NOTICE = '共有リンクのテキストは読み取れないため、取り込みませんでした';
