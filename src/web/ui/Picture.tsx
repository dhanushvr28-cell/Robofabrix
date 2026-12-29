import type { ModelKind } from "../../shared/constants.ts";
import { Gear } from "./Mark.tsx";
import { Model3D } from "./Model3D.tsx";

/** What goes in a product's image box: its 3D model, else its photo, else the gear symbol. */
export function Picture({ image_key, model, name, still, turn }: { image_key: string | null; model: ModelKind | ""; name: string; still?: boolean; turn?: boolean }) {
  const photo = image_key ? <img src={`/media/${image_key}`} alt={name} loading="lazy" className="photo" /> : <Gear still />;
  return model ? <Model3D source={model} name={name} still={still} turn={turn} fallback={photo} /> : photo;
}
