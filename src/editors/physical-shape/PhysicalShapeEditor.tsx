import { useMemo, useState } from 'react';
import { PhysicalKeyboard, type PhysicalKeyboardKeyView } from '#ui/keyboard/physical-keyboard.tsx';
import { InfoButton } from '#ui/primitives/info-button.tsx';
import { CheckboxOptionField, NumberOptionField, OptionGroup, type OptionBinding } from '#ui/primitives/option-fields.tsx';
import { useHistoryShortcuts } from '#ui/primitives/use-history-shortcuts.ts';
import { buildGeometry, type FingerAssignment, type GeometrySplit, type Key, type PhysicalShape } from '#input/shapes/geometry.ts';
import { keyboardStandardForGeometryId, physicalKeyDisplayLabel } from '#input/shapes/key-labels.ts';
import {
  DEFAULT_SPLIT_AT,
  DEFAULT_SPLIT_GAP,
  setColumnStagger,
  setRowStagger,
  setSplit,
  setSplitAt,
  setSplitGap,
  setThumbPosition,
} from '#input/shapes/physical-shape-edit.ts';
import { columnStaggerValues, newShapeId, rowStaggerValues, shapeColumnCount, SHAPE_LIMITS } from '#input/shapes/user-geometries.ts';
import { PHYSICAL_SHAPE_LABEL } from './label.ts';
import './physical-shape.css';

/** ずれの入力の刻み [u]。実在のキーボードの段ずれが0.25uの倍数なので、それに合わせる。 */
const STAGGER_STEP = 0.25;

export interface PhysicalShapeEditorProps {
  /** 自作の物理配列。 */
  readonly shapes: readonly PhysicalShape[];
  /** 組み込みの物理配列。図で見られるが、編集はできない（複製して編集する）。 */
  readonly builtins: readonly PhysicalShape[];
  /** 保存の読み込みが済むまでは、物理配列が無いように見せない。 */
  readonly ready: boolean;
  /** 図の座標を出すための指の割り当て。物理配列の規格の既定を引く。 */
  readonly assignmentOf: (shapeId: string) => FingerAssignment;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onDuplicate: (source: PhysicalShape, id: string, name?: string) => void;
  readonly onRename: (id: string, name: string) => void;
  readonly onUpdate: (id: string, next: PhysicalShape) => void;
}

/** 選んだ物理配列の上に描くキーと、キーごとの見え方。格子のキー・格子の外のキー・親指のキーを全て描く。 */
function boardOf(
  shape: PhysicalShape,
  assignment: FingerAssignment,
):
  | { readonly keys: readonly Key[]; readonly views: ReadonlyMap<string, PhysicalKeyboardKeyView>; readonly split: GeometrySplit | undefined }
  | undefined {
  let geometry: ReturnType<typeof buildGeometry>;
  try {
    geometry = buildGeometry(shape, assignment);
  } catch {
    return undefined;
  }
  const extra = (shape.extraKeys ?? []).flatMap((spec) => geometry.keys.get(spec.id) ?? []);
  const thumbs = shape.thumbs.flatMap((spec) => geometry.keys.get(spec.id) ?? []);
  const keys = [...geometry.grid.flat(), ...extra, ...thumbs];
  const standard = keyboardStandardForGeometryId(shape.id);
  const views = new Map<string, PhysicalKeyboardKeyView>(
    keys.map((key) => [key.id, { legend: physicalKeyDisplayLabel(key.id, standard), home: false, selected: false }]),
  );
  return { keys, views, split: geometry.split };
}

/**
 * 戻す先のある項目の結び付け。
 * ずれは「ずれなし」、分割の位置と間隔は組み込みの分割する物理配列と同じ値へ戻せる。
 */
function resettable(value: number, defaultValue: number, resetTarget: string, onChange: (next: number) => void): OptionBinding<number> {
  return { value, defaultValue, resetTarget, onChange };
}

/**
 * 戻す先の無い項目の結び付け。複製元の物理配列を覚えないので、親指のキーの位置と分割するかには戻す操作を出さない
 * （`defaultValue`を今の値にすると`ResetButton`が出ない）。
 */
function plain<T>(value: T, onChange: (next: T) => void): OptionBinding<T> {
  return { value, defaultValue: value, onChange };
}

const SHAPE_HELP =
  '物理配列は、組み込みか自作の物理配列を複製して作ります。キーの数とキーのidは複製元のまま変わらず、変えられるのは段ごとのずれ、列ごとのずれ、分割、親指のキーの位置です。値の単位は文字キー1個分の幅（u）で、段ごとのずれは段を右へ、列ごとのずれは列を下へずらす量です。作った物理配列は、条件の既定の物理配列とSetupの物理配列から選べます。';

/**
 * 自作の物理配列を見る・複製する・編集する画面。
 * 組み込みの物理配列は同じ図で見られるが編集できず、複製して自作として編集する。
 * 書き込みは親が渡すコールバックを通す。選んでいる物理配列はこの画面の中だけの値で、保存しない。
 */
export function PhysicalShapeEditor({
  shapes,
  builtins,
  ready,
  assignmentOf,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onDuplicate,
  onRename,
  onUpdate,
}: PhysicalShapeEditorProps) {
  useHistoryShortcuts({ canUndo, canRedo, undo: onUndo, redo: onRedo });
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [nameDraft, setNameDraft] = useState<string | undefined>(undefined);

  // 選んでいた物理配列が元に戻すなどで無くなった時は、先頭の自作（無ければ先頭の組み込み）に移る
  const shape =
    shapes.find((candidate) => candidate.id === selectedId) ?? builtins.find((candidate) => candidate.id === selectedId) ?? shapes[0] ?? builtins[0];
  const editable = shape !== undefined && shapes.some((candidate) => candidate.id === shape.id);

  const board = useMemo(() => (shape === undefined ? undefined : boardOf(shape, assignmentOf(shape.id))), [shape, assignmentOf]);

  const commit = (next: PhysicalShape) => {
    if (shape === undefined || !editable || next === shape) return;
    onUpdate(shape.id, next);
  };
  const duplicate = () => {
    if (shape === undefined) return;
    const id = newShapeId();
    onDuplicate(shape, id);
    setSelectedId(id);
    setNameDraft(undefined);
  };
  const commitName = () => {
    if (shape === undefined || !editable || nameDraft === undefined) return;
    const name = nameDraft.trim();
    setNameDraft(undefined);
    if (name !== '' && name !== shape.name) onRename(shape.id, name);
  };

  const columnCount = shape === undefined ? 0 : shapeColumnCount(shape);
  const rowStagger = shape === undefined ? [] : rowStaggerValues(shape);
  const columnStagger = shape === undefined ? [] : columnStaggerValues(shape);
  const standard = shape === undefined ? undefined : keyboardStandardForGeometryId(shape.id);

  return (
    <article className="physical-shape" data-physical-shape-editor>
      <div className="physical-shape-title">
        <h1>{PHYSICAL_SHAPE_LABEL}</h1>
        <InfoButton name="物理配列の作り方" description={SHAPE_HELP} />
      </div>
      <div className="physical-shape-toolbar">
        <button type="button" disabled={!canUndo} onClick={onUndo}>
          元に戻す
        </button>
        <button type="button" disabled={!canRedo} onClick={onRedo}>
          やり直す
        </button>
      </div>
      {!ready ? null : (
        <>
          <section className="physical-shape-section" aria-labelledby="physical-shape-pick">
            <h2 id="physical-shape-pick">物理配列</h2>
            <div className="physical-shape-actions">
              {shape === undefined ? null : (
                <label>
                  物理配列を選ぶ
                  <select
                    value={shape.id}
                    onChange={(event) => {
                      setSelectedId(event.currentTarget.value);
                      setNameDraft(undefined);
                    }}
                  >
                    {shapes.length === 0 ? null : (
                      <optgroup label="自作">
                        {shapes.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="組み込み">
                      {builtins.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>
              )}
              <button type="button" data-physical-shape-duplicate disabled={shape === undefined} onClick={duplicate}>
                複製
              </button>
            </div>
            {shape === undefined ? null : editable ? (
              <label className="physical-shape-name">
                名前
                <input
                  type="text"
                  value={nameDraft ?? shape.name}
                  onChange={(event) => setNameDraft(event.currentTarget.value)}
                  onBlur={commitName}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                  }}
                />
              </label>
            ) : (
              <p className="physical-shape-note" data-physical-shape-readonly>
                組み込みの物理配列のため、編集できません。
              </p>
            )}
            {shapes.length === 0 ? <p className="physical-shape-note">自作の物理配列はありません。</p> : null}
          </section>

          {shape === undefined ? null : (
            <section className="physical-shape-section" aria-labelledby="physical-shape-board">
              <h2 id="physical-shape-board">キーの位置</h2>
              {board === undefined ? (
                <p className="physical-shape-note" data-physical-shape-unbuildable>
                  この物理配列は図に描けません。
                </p>
              ) : (
                <PhysicalKeyboard
                  keys={board.keys}
                  keyViews={board.views}
                  geometryId={shape.id}
                  split={board.split}
                  ariaLabel={`${shape.name}のキーの位置`}
                  unit={44}
                />
              )}
              {!editable ? null : (
                <div className="physical-shape-fields">
                  <OptionGroup title="分割">
                    <CheckboxOptionField label="左右に分ける" binding={plain(shape.splitAt !== undefined, (next) => commit(setSplit(shape, next)))} />
                    {shape.splitAt === undefined ? null : (
                      <>
                        <NumberOptionField
                          label="右手が始まる列"
                          binding={resettable(shape.splitAt + 1, Math.min(DEFAULT_SPLIT_AT, columnCount) + 1, '既定値', (next) =>
                            commit(setSplitAt(shape, next - 1)),
                          )}
                          min={1}
                          max={columnCount + 1}
                          step={1}
                          integer
                          unit="列目"
                        />
                        <NumberOptionField
                          label="左右の間"
                          binding={resettable(shape.splitGap ?? 0, DEFAULT_SPLIT_GAP, '既定値', (next) => commit(setSplitGap(shape, next)))}
                          min={0}
                          max={SHAPE_LIMITS.splitGap}
                          step={STAGGER_STEP}
                          unit="u"
                        />
                      </>
                    )}
                  </OptionGroup>

                  <div className="physical-shape-stagger">
                    <OptionGroup title="段ごとのずれ">
                      {rowStagger.map((value, row) => (
                        <NumberOptionField
                          // biome-ignore lint/suspicious/noArrayIndexKey: 段の番号が識別で、段の並べ替えを持たない
                          key={`row-${row}`}
                          label={`${row + 1}段目`}
                          binding={resettable(value, 0, 'ずれなし', (next) => commit(setRowStagger(shape, row, next)))}
                          min={-SHAPE_LIMITS.stagger}
                          max={SHAPE_LIMITS.stagger}
                          step={STAGGER_STEP}
                          unit="u"
                        />
                      ))}
                    </OptionGroup>
                  </div>

                  <div className="physical-shape-stagger">
                    <OptionGroup title="列ごとのずれ">
                      {columnStagger.map((value, col) => (
                        <NumberOptionField
                          // biome-ignore lint/suspicious/noArrayIndexKey: 列の番号が識別で、列の並べ替えを持たない
                          key={`column-${col}`}
                          label={`${col + 1}列目`}
                          binding={resettable(value, 0, 'ずれなし', (next) => commit(setColumnStagger(shape, col, next)))}
                          min={-SHAPE_LIMITS.stagger}
                          max={SHAPE_LIMITS.stagger}
                          step={STAGGER_STEP}
                          unit="u"
                        />
                      ))}
                    </OptionGroup>
                  </div>

                  <OptionGroup title="親指のキー">
                    {shape.thumbs.map((thumb) => (
                      <div className="physical-shape-thumb" key={thumb.id}>
                        <NumberOptionField
                          label={`${physicalKeyDisplayLabel(thumb.id, standard)}の列`}
                          binding={plain(thumb.col + 1, (next) => commit(setThumbPosition(shape, thumb.id, { col: next - 1 })))}
                          min={-SHAPE_LIMITS.thumbCol + 1}
                          max={SHAPE_LIMITS.thumbCol + 1}
                          step={STAGGER_STEP}
                          unit="列目"
                        />
                        <NumberOptionField
                          label={`${physicalKeyDisplayLabel(thumb.id, standard)}の高さ`}
                          binding={plain(thumb.y, (next) => commit(setThumbPosition(shape, thumb.id, { y: next })))}
                          min={-SHAPE_LIMITS.thumbY}
                          max={SHAPE_LIMITS.thumbY}
                          step={STAGGER_STEP}
                          unit="u"
                        />
                      </div>
                    ))}
                  </OptionGroup>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </article>
  );
}
