import { createFileRoute } from '@tanstack/react-router';
import { PhysicalShapeApp } from '#app/physical-shape/PhysicalShapeApp.tsx';
import { PHYSICAL_SHAPE_LABEL } from '#editors/physical-shape/label.ts';

export const Route = createFileRoute('/physical-shape')({
  head: () => ({
    meta: [
      { title: `${PHYSICAL_SHAPE_LABEL} | keydist` },
      {
        name: 'description',
        content:
          '組み込みか自作の物理配列を複製して、段ごとのずれ、列ごとのずれ、左右の分割、親指のキーの位置を変えられます。作った物理配列は条件とSetupから選べます。',
      },
    ],
  }),
  component: PhysicalShapeApp,
});
