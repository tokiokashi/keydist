/**
 * 自作の物理配列（`readonly PhysicalShape[]`）の保存先キー。
 *
 * codec（`USER_SHAPES_CODEC`）は`input/shapes/user-geometries.ts`にあり、`SettingsValueMap`等
 * engine固有の型を一切参照しない（`PhysicalShape`だけで完結する）ので、`platform`がcodecを直接
 * importしても依存規則に反しない（`user-finger-assignments-storage.ts`と同じ形）。
 * 実際に`createAssetTabSync`へキーとcodecを渡して組み立てるのは`app`の仕事で、ここはキーの定数だけを持つ。
 */
export const USER_SHAPES_STORAGE_KEY = 'keydist:user-shapes';
