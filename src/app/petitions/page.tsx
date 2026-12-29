import { redirect } from "next/navigation";

/** The list of petitions lives on the dashboard. */
export default function PetitionsIndex() {
  redirect("/dashboard");
}
