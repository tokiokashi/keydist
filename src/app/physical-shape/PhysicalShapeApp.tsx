import { useCallback, useMemo } from 'react';
import { duplicateShapeCommand, renameShapeCommand, setShapeContentCommand } from '#engine/commands.ts';
import { PhysicalShapeEditor } from '#editors/physical-shape/PhysicalShapeEditor.tsx';
import { PHYSICAL_SHAPES } from '#input/shapes/geometry.ts';
import { physicalShapeContent } from '#input/shapes/user-geometries.ts';
import { defaultFingerAssignmentOf } from '../finger-assignment/default-assignment.ts';
import { useKeydistAssets } from '../standalone/use-keydist-assets.ts';

const BUILTINS = Object.values(PHYSICAL_SHAPES);

/**
 * 物理配列の画面の組み立て。資産の読み書きと履歴は、個別画面と同じ仕組みに乗せる。
 * 新しいidは画面が発行してコマンドへ渡すので、複製した物理配列をそのまま選べる。
 */
export function PhysicalShapeApp() {
  const { assets, ready, dispatch, canUndo, canRedo, undo, redo } = useKeydistAssets();
  const shapes = assets.userShapes;
  // 図の座標は、自作の物理配列でもその規格の既定の指の割り当てで出す
  const allShapes = useMemo(() => [...BUILTINS, ...shapes], [shapes]);
  const assignmentOf = useCallback((shapeId: string) => defaultFingerAssignmentOf(shapeId, allShapes), [allShapes]);
  return (
    <PhysicalShapeEditor
      shapes={shapes}
      builtins={BUILTINS}
      ready={ready}
      assignmentOf={assignmentOf}
      canUndo={canUndo}
      canRedo={canRedo}
      onUndo={undo}
      onRedo={redo}
      onDuplicate={(source, id, name) => dispatch(duplicateShapeCommand(source, () => id, name))}
      onRename={(id, name) => dispatch(renameShapeCommand(id, name))}
      onUpdate={(id, next) => dispatch(setShapeContentCommand(id, physicalShapeContent(next)))}
    />
  );
}
