import { NewPlaceButton } from "@/components/locations/place-dialogs";
import { getT } from "@/i18n/server";
import { placeRefOf } from "@/lib/location-rules";
import { listDryers } from "@/server/equipment";
import { listLocations } from "@/server/locations";

/** The header button of the Locations page: a new place on the top level. Nothing while the tree is empty (the empty state has its own). */
export async function NewRootPlace() {
  const { t } = await getT();
  const places = listLocations().map(placeRefOf);
  if (places.length === 0) return null;
  return (
    <NewPlaceButton places={places} parent={null} dryers={listDryers()} label={t("locations.newRoot")} className="btn btn-primary" />
  );
}
