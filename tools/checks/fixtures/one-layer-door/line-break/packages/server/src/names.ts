import { platformApi, type Pin } from '@erp/db';

export const layersFor = (pins: Pin[]) =>
  platformApi('admin')
    .layer_versions
    (pins);
export const newest = (key: string) => {
  const { latest_layer: ask } = platformApi();
  return ask(key);
};
